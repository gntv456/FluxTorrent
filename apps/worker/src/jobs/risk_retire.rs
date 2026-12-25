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
    // shadow_breakdown 可空、无默认：`NULL || jsonb` 仍是 NULL，备注会整条
    // 丢失（只在从未被评分轮写过的行上出现）——先兜成空对象再拼接。
    let live = sqlx::query(&format!(
        "UPDATE user_risk_scores s SET score = 0, band = 'none', \
           notified_band = 'none', \
           shadow_breakdown = COALESCE(shadow_breakdown, '{{}}'::jsonb) \
           || jsonb_build_object( \
             'families', '{{}}'::jsonb, \
             'note', 'retired from scoring: score zeroed, not frozen'), \
           updated_at = now() \
         FROM users u WHERE u.id = s.user_id AND {EXCLUDED} \
           AND (s.score > 0 OR s.band <> 'none' \
                OR s.notified_band <> 'none')"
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
mod tests;
