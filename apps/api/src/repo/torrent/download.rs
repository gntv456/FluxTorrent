//! `.torrent` 构建链的数据访问（`publish_http/download.rs` 的 SQL 唯一居所）。
//! 2026-11-24 与 `detail` 归组进 `repo/torrent/`（见同目录 mod.rs）。
//! 2026-10-15 下沉：FRAME §2「H 不 import sqlx」。
//!
//! 五处查询 + 两处设置读，逐字搬运：
//!   ① 种名（P-299 存盘名 Content-Disposition）
//!   ② torrent_files 原文（仅通过态）
//!   ③ 种行是否存在（区分「真 404」与「原文丢失」两种报错文案）
//!   ④ tracker_urls 附加 tier（enabled + priority 排序）
//! announce 基址的读站点设定走共用的 `repo::settings`（此前这里是第
//! 三份逐字相同的局部 `setting()` 拷贝）。

use crate::repo::Repo;

/// ① 种名（None = 行不在或读失败，落盘名退回 "torrent"）。
pub async fn torrent_name(repo: &Repo, id: i64) -> Option<String> {
    sqlx::query_scalar("SELECT name FROM torrents WHERE id = $1")
        .bind(id)
        .fetch_optional(&repo.db)
        .await
        .unwrap_or(None)
}

/// ② 原始 .torrent 字节；None = 种不在 / 非通过态 / 原文缺失（三合一，
/// 调用方靠 ③ 区分后两种）。
pub async fn raw_torrent_file(
    repo: &Repo,
    id: i64,
) -> Result<Option<Vec<u8>>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT f.raw FROM torrent_files f \
         JOIN torrents t ON t.id = f.torrent_id \
         WHERE f.torrent_id = $1 AND t.approval_status = 1",
    )
    .bind(id)
    .fetch_optional(&repo.db)
    .await
}

/// ③ 种行是否存在（读失败按「不存在」——宁可报 404 也不谎称原文丢失）。
pub async fn torrent_exists(repo: &Repo, id: i64) -> bool {
    sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM torrents WHERE id = $1)")
        .bind(id)
        .fetch_one(&repo.db)
        .await
        .unwrap_or(false)
}

/// ⑤ 发种人取回自己「审核中」种子的原文（tracker 白名单口对 status IN (0,1)
/// 放行——审核者要先把种挂上做种验证；网页下载口此前只认 1，发种人点
/// 「下载种子」直接 404「资源不存在」（论坛11 #169）。仅限本人 + 待审，
/// 他人 / 被拒 / 下架一律不放。
pub async fn own_pending_raw(
    repo: &Repo,
    id: i64,
    user_id: i64,
) -> Result<Option<Vec<u8>>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT f.raw FROM torrent_files f \
         JOIN torrents t ON t.id = f.torrent_id \
         WHERE f.torrent_id = $1 AND t.approval_status = 0 \
           AND t.owner_id = $2",
    )
    .bind(id)
    .bind(user_id)
    .fetch_optional(&repo.db)
    .await
}

/// ⑥ 下载占位：记一笔「此人下过这颗种的 .torrent」（幂等）。
///
/// 2026-12-09 各等级链路实测：网页点了「下载种子」、文件也到手，但详情页
/// 「下载记录」与「我的 → 已下载」都是空的——`snatches` 只由 worker 处理
/// tracker announce 时写入，客户端连上来之前这一环是断的。这里补一行幂等
/// 占位；announce 到达后 `process_event` 的 ON CONFLICT DO UPDATE 会覆盖同一
/// 行的全部字段。
///
/// - `last_seen_at` 显式置 1970（「从未汇报」）：列默认是 now()，若不覆盖，
///   一个只下了 .torrent、客户端从没连上来的种子会被拯救区「死种」判定
///   （DEAD_TORRENT_CLAUSE 只看近 30 天 last_seen_at、不看 seeding）误判为
///   活种 30 天。
/// - 其余列走默认：`completed_at` 为空、`seeding`/`leeching` 为 false ⇒
///   不进 H&R、做种收益、ghost、绩效任何考核。
/// - `ON CONFLICT DO NOTHING`：重复下载不产生第二行。
///
/// 返回 `Err` 仅表示「记录没写成」——调用方不应因此拒绝发放种子文件。
pub async fn record_download_placeholder(
    repo: &Repo,
    user_id: i64,
    torrent_id: i64,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO snatches (user_id, torrent_id, last_seen_at) \
         VALUES ($1, $2, '1970-01-01 00:00:00+00') \
         ON CONFLICT (user_id, torrent_id) DO NOTHING",
    )
    .bind(user_id)
    .bind(torrent_id)
    .execute(&repo.db)
    .await
    .map(|_| ())
}

/// 一次取回整批实际需要支付的项目，不给已购、本人或缺档种子计价。
pub async fn batch_prices(
    repo: &Repo,
    uid: i64,
    ids: &[i64],
) -> Result<std::collections::HashMap<i64, i64>, sqlx::Error> {
    let rows: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT t.id, t.price FROM torrents t \
         JOIN torrent_files f ON f.torrent_id = t.id \
         WHERE t.id = ANY($1) AND t.approval_status = 1 \
           AND t.price > 0 AND t.owner_id IS DISTINCT FROM $2 \
           AND NOT EXISTS (SELECT 1 FROM torrent_purchases p \
                           WHERE p.user_id = $2 AND p.torrent_id = t.id)",
    )
    .bind(ids)
    .bind(uid)
    .fetch_all(&repo.db)
    .await?;
    Ok(rows.into_iter().collect())
}

/// ④ 附加 tracker：`(url, with_passkey)`，enabled 且按 priority, id 排序。
/// 读失败给空列表（少几个 tier 不该让整个下载 500）。
pub async fn extra_trackers(repo: &Repo) -> Vec<(String, bool)> {
    sqlx::query_as(
        "SELECT url, with_passkey FROM tracker_urls WHERE enabled \
         ORDER BY priority, id",
    )
    .fetch_all(&repo.db)
    .await
    .unwrap_or_default()
}
