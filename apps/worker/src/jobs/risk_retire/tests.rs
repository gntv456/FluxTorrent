//! `risk_retire` 的测试（从主文件按域拆出，守行数门 300）。
//! 无库单测直接跑；真库实测 `#[ignore]` 门控（CI 无数据库）：
//! `cargo test --bin flux-worker risk_retire -- --ignored --test-threads=1`

use super::{retire_excluded, EXCLUDED, SCORING_FILTER};
use anyhow::Context;
use sqlx::PgPool;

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

// ---- 真库实测（`#[ignore]` 门控：CI 无库）----
//
// `retire_excluded` 是全表 UPDATE，本地库可能已有真实风险行：本测试只造
// 带标签的用户、只对自己造的行断言，不对库里原有行做任何期望。

const TAG: &str = "__risk_retire_t";

async fn pool() -> PgPool {
    let url = std::env::var("DATABASE_URL").unwrap_or_else(|_| {
        "postgres://flux:flux@127.0.0.1:5432/fluxtorrent".into()
    });
    sqlx::postgres::PgPoolOptions::new()
        .max_connections(2)
        .connect(&url)
        .await
        .expect("连本地库（DATABASE_URL 或默认 127.0.0.1:5432）")
}

/// 清掉本测试造的用户；风险行随 users 外键级联，影子行无外键需显式删。
async fn cleanup(db: &PgPool) {
    sqlx::query(
        "DELETE FROM cheat_shadow_scores WHERE user_id IN \
         (SELECT id FROM users WHERE username LIKE $1)",
    )
    .bind(format!("{TAG}%"))
    .execute(db)
    .await
    .expect("清影子行");
    sqlx::query("DELETE FROM users WHERE username LIKE $1")
        .bind(format!("{TAG}%"))
        .execute(db)
        .await
        .expect("清测试用户");
}

/// 造一个用户：class 决定是否在评分集合内（≥ 90 为职员，退出评分）。
async fn mk_user(db: &PgPool, seq: u32, class: i16) -> i64 {
    let name = format!(
        "{TAG}{}_{}_{seq}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis()
    );
    sqlx::query_scalar(
        "INSERT INTO users (username, email, pass_hash, passkey, \
                           class_id, status) \
         VALUES ($1, $1 || '@dbt.invalid', 'x', \
                 gen_random_uuid()::text::char(32), $2, 0) RETURNING id",
    )
    .bind(&name)
    .bind(class)
    .fetch_one(db)
    .await
    .expect("建测试用户")
}

/// 一条 live 风险行：(score, band, notified_band, shadow_breakdown, updated_at)。
type LiveRow = (
    i32,
    String,
    String,
    Option<String>,
    chrono::DateTime<chrono::Utc>,
);

async fn live_row(db: &PgPool, uid: i64) -> LiveRow {
    sqlx::query_as(
        "SELECT score, band, notified_band, shadow_breakdown::text, \
                updated_at FROM user_risk_scores WHERE user_id = $1",
    )
    .bind(uid)
    .fetch_one(db)
    .await
    .expect("风险行存在")
}

/// 退出评分集合的行归零：分数、档位、通知闩三样都要清；归零备注必须
/// 写进 `shadow_breakdown`——**包括该列原本是 NULL 的行**（`NULL || jsonb`
/// 仍是 NULL，修前这类行的备注整条丢失）。有既有 breakdown 的行只叠加
/// 不清空。评分集合内的行一行都不许被碰。
#[tokio::test]
#[ignore = "DB 级测试：CI 无库；本地 cargo test ... -- --ignored 实连跑"]
async fn retires_excluded_rows_and_keeps_note_on_null_breakdown() {
    let db = pool().await;
    cleanup(&db).await;
    // 断言失败以 Err 返回而不是 panic：无论成败都先清理，不在库里留测试用户。
    let r = retire_case(&db).await;
    cleanup(&db).await;
    if let Err(e) = r {
        panic!("{e:#}");
    }
}

async fn retire_case(db: &PgPool) -> anyhow::Result<()> {
    // 两个职员行（NULL breakdown / 有 breakdown）+ 一个普通用户对照行。
    let null_bk = mk_user(db, 1, 94).await;
    let with_bk = mk_user(db, 2, 99).await;
    let control = mk_user(db, 3, 5).await;
    // jsonb 列按 jsonb 绑定（绑 &str 会被 PG 拒：text ≠ jsonb）。
    // 旧 families 故意非空：要靠它验证归零后旧家族构成被清掉。
    let ghost = serde_json::json!({ "hits": 9 });
    let prior =
        serde_json::json!({ "norm": 8, "families": { "ghost": ghost } });
    for uid in [null_bk, with_bk, control] {
        // 只有 with_bk 这一行带既有 breakdown，其余两行为 NULL
        let bk = (uid == with_bk).then_some(prior.clone());
        sqlx::query(
            "INSERT INTO user_risk_scores \
               (user_id, score, band, notified_band, shadow_breakdown) \
             VALUES ($1, 94, 'critical', 'critical', $2)",
        )
        .bind(uid)
        .bind(bk)
        .execute(db)
        .await?;
    }
    let before = live_row(db, control).await;

    let n = retire_excluded(db).await?;

    // 本测试的两行必须各算一次（库里原有的退出集合行也可能计入，故 >=）
    anyhow::ensure!(n >= 2, "两条职员行应被归零，实际改写 {n} 行");
    let (s, b, nb, bk, _) = live_row(db, null_bk).await;
    ensure_eq((s, b.as_str(), nb.as_str()), (0, "none", "none"))?;
    // 这一行修前整条是 NULL（`NULL || jsonb` 仍是 NULL）：备注必须写进去
    let bk_null: serde_json::Value = serde_json::from_str(
        bk.as_deref()
            .context("NULL breakdown 行归零后备注丢失（仍是 NULL）")?,
    )?;
    ensure_eq(
        bk_null["note"].as_str(),
        Some("retired from scoring: score zeroed, not frozen"),
    )
    .context("NULL breakdown 行的归零备注缺失")?;
    anyhow::ensure!(
        bk_null.get("families") == Some(&serde_json::json!({})),
        "归零备注应带空 families：{bk_null}"
    );
    let (s, b, nb, bk, _) = live_row(db, with_bk).await;
    ensure_eq((s, b.as_str(), nb.as_str()), (0, "none", "none"))?;
    // jsonb 的文本形态是规范化的（`"norm": 8` 带空格），按字段取值比对，
    // 不做字符串包含。
    let bk_with: serde_json::Value = serde_json::from_str(
        bk.as_deref()
            .context("有 breakdown 的行归零后不应变成 NULL")?,
    )?;
    ensure_eq(bk_with["norm"].as_i64(), Some(8))
        .context("既有 breakdown 不应被清空")?;
    ensure_eq(
        bk_with["note"].as_str(),
        Some("retired from scoring: score zeroed, not frozen"),
    )
    .context("既有 breakdown 行也要叠加备注")?;
    anyhow::ensure!(
        bk_with.get("families") == Some(&serde_json::json!({})),
        "归零后不应残留旧家族构成：{bk_with}"
    );
    // 对照行：仍在评分集合内，连 updated_at 都不许动
    let after = live_row(db, control).await;
    ensure_eq(
        (after.0, after.1.as_str(), after.2.as_str()),
        (94, "critical", "critical"),
    )
    .context("评分集合内的行不得被归零")?;
    ensure_eq(after.4, before.4).context("评分集合内的行不得被改写")?;

    // 幂等：再跑一次，已归零的行不再匹配谓词，一行都不该被改写。
    // 只对自己造的行断言：返回值是全表改写数，本地库里原有的退出集合行
    // （或并行写入）会影响它，不能拿来当期望。
    let u0 = live_row(db, null_bk).await.4;
    let w0 = live_row(db, with_bk).await.4;
    retire_excluded(db).await?;
    ensure_eq(live_row(db, null_bk).await.4, u0)
        .context("幂等：已归零的行不应再被改写")?;
    ensure_eq(live_row(db, with_bk).await.4, w0)
        .context("幂等：已归零的行不应再被改写")?;
    Ok(())
}

/// `ensure!` 的相等版：不等时把左右两值都带进错误里。
fn ensure_eq<T: PartialEq + std::fmt::Debug>(
    left: T,
    right: T,
) -> anyhow::Result<()> {
    anyhow::ensure!(left == right, "不相等：left={left:?} right={right:?}");
    Ok(())
}
