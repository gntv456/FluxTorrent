//! 退出评分归零（2026-12-24）：不评分的人，分数必须是 0，不能是冻结的旧值。
//!
//! `risk_score.rs` 的重算只覆盖 [`SCORING_FILTER`] 之内的账号——职员 / 停权号 /
//! 墓碑号不评分，这是对的。但那个筛选是「JOIN users 之后整体过滤」：账号一旦
//! 退出可评分集合，就从结果里消失，**既不算分，也不走归零路径**。于是「被打出
//! 高分 → 之后升为管理组」的人，分数行永久冻结在升职前那一刻。
//!
//! 线上实例：2026-11 ghost 误报洪水期 11 个当时的普通用户被打出 25~94 分，
//! 之后陆续升为管理组，分数行在观察名单上挂了一个多月（含 94 分 critical、
//! 62 分 high），存活证据其实是 0。归零路径对这批人永远跑不到。
//!
//! 本件在每轮评分前先把这类行清零：
//! - 不发档位广播：这是纠正陈旧数据，不是档位事件；
//! - `cheat_shadow_scores` 的镜像行一并归零并清 `would_open`，否则影子对比页
//!   会继续显示「应开案」；
//! - 幂等：没有符合条件的行时是空操作。两张表各用自己的谓词，互不依赖对方
//!   的执行结果（否则先改一张，第二张的筛选就匹配不到了）。

use sqlx::PgPool;

/// 可评分集合的筛选（SQL 片段，别名 `u` = users）：职员 / 停权 / 墓碑不评分。
/// `risk_score.rs` 的重算用它；本件用它的反面。**唯一真值源**——两处各自
/// 硬编码时曾漏出「既不算分也不归零」的缝，所以定义在这里、两边都引用。
pub(super) const SCORING_FILTER: &str = "u.class_id < 90 AND u.status < 2";

/// [`SCORING_FILTER`] 的反面（德摩根）。SQL 没有「字符串取反」，只能手写；
/// 下面的单测机械地比对两者，口径改了一边没跟上会当场红。
const EXCLUDED: &str = "(u.class_id >= 90 OR u.status >= 2)";

/// 本轮归零的行数：两张表各自实际改写的行数之和。
pub(crate) async fn retire_excluded(db: &PgPool) -> anyhow::Result<u64> {
    // live 分数行：有分、或不是 none 档，都算「还没归零」
    let live = sqlx::query(&format!(
        "UPDATE user_risk_scores s SET score = 0, band = 'none', \
           shadow_breakdown = shadow_breakdown || jsonb_build_object( \
             'families', '{{}}'::jsonb, \
             'note', 'retired from scoring: score zeroed, not frozen'), \
           updated_at = now() \
         FROM users u WHERE u.id = s.user_id AND {EXCLUDED} \
           AND (s.score > 0 OR s.band <> 'none')"
    ))
    .execute(db)
    .await?
    .rows_affected();

    // 影子镜像行：同样归零，并清掉「应开案」
    let shadow = sqlx::query(&format!(
        "UPDATE cheat_shadow_scores s SET score = 0, band = 'none', \
           would_open = false, \
           breakdown = breakdown || jsonb_build_object( \
             'families', '{{}}'::jsonb, \
             'note', 'retired from scoring: score zeroed, not frozen'), \
           updated_at = now() \
         FROM users u WHERE u.id = s.user_id AND {EXCLUDED} \
           AND (s.score > 0 OR s.band <> 'none' OR s.would_open)"
    ))
    .execute(db)
    .await?
    .rows_affected();

    let n = live + shadow;
    if n > 0 {
        tracing::warn!(live, shadow, "risk_retire: 退出评分账号的残留分归零");
    }
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::{EXCLUDED, SCORING_FILTER};

    /// 把 `a < N AND b < M` 这种「AND 连接的列比较」逐项取反、换成 OR。
    /// 解析不了就返回 None——口径要是改成别的形状，测试应当红而不是假绿。
    fn negate_conjunction(filter: &str) -> Option<String> {
        let mut parts = Vec::new();
        for term in filter.split(" AND ") {
            let mut it = term.splitn(3, ' ');
            let col = it.next()?;
            let cmp = it.next()?;
            let val = it.next()?.trim();
            let flipped = match cmp {
                "<" => format!("{col} >= {val}"),
                ">=" => format!("{col} < {val}"),
                _ => return None,
            };
            parts.push(flipped);
        }
        Some(format!("({})", parts.join(" OR ")))
    }

    /// EXCLUDED 必须正好是 SCORING_FILTER 的反面。可评分集合与「退出评分」
    /// 集合必须无缝互补——任何一边改口径而另一边没跟上，这里当场红。
    #[test]
    fn excluded_is_exactly_the_negation_of_the_scoring_filter() {
        let want = negate_conjunction(SCORING_FILTER).unwrap_or_else(|| {
            panic!("SCORING_FILTER 形状变了，本测试需同步: {SCORING_FILTER}")
        });
        assert_eq!(EXCLUDED, want);
    }

    /// 两个谓词对任意 (class, status) 恰好一个成立：没有账号「既不算分也不归零」，
    /// 也没有账号被两边同时处理。
    #[test]
    fn scoring_and_excluded_partition_all_accounts() {
        for class in [0, 1, 50, 89, 90, 91, 98, 127, 255] {
            for status in [0, 1, 2, 3, 127] {
                let scoring = class < 90 && status < 2;
                let excluded = class >= 90 || status >= 2;
                assert_ne!(scoring, excluded, "class={class} status={status}");
            }
        }
    }
}
