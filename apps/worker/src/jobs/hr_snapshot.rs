//! H&R 快照建表（自 hr.rs 抽出，守 300 行门禁）。
//!
//! 0380 seedbox 豁免也在这条 SQL 里：盒子用户经人工审核拿到 `hnr_exempt`
//! 后不再建快照——他们的流量来自上传而非做种，H&R 记不到这份功。
//! 语义边界见 `domain/seedbox` 模块头：只豁免「因不可探测被误判」那一类，
//! 幽灵做种、流量虚报仍照常检测。

use sqlx::PgPool;

use super::hr::SiteDefaults;

pub(super) async fn build_snapshots(
    db: &PgPool,
    d: &SiteDefaults,
) -> anyhow::Result<u64> {
    // 0423 新手保护期：注册 N 天内完成的下载不建快照（真豁免而非延期——
    // 延期只是把违规挪到第二周，环境性误伤照样落）。0=关（出厂）；
    // 从严模板应用时置 7。边界语义：保护期内「完成」的下载终身免建快照，
    // 保护期最后一天下载的大种第 8 天完成则正常计入——锚点在完成时刻。
    let grace_days: i64 = sqlx::query_scalar(
        "SELECT COALESCE(NULLIF((SELECT value FROM site_settings \
         WHERE name = 'newbie_grace_days'), '')::bigint, 0)",
    )
    .fetch_one(db)
    .await
    .unwrap_or(0)
    .clamp(0, 365);
    // 1) 为新完成的下载建快照（幂等）；免费窗口内完成的不建快照（豁免）
    //
    // 2026-12-06 性能（主站实测）：原写法让优化器选了「全表扫 torrents →
    // 对每个种子探一次 snatches」——2.37 万次索引探测、49.9 万缓冲页 /
    // 1.5s，每 5 分钟一轮；而近 48h 完成的下载只有 70 个，99.7% 的探测空手
    // 而归。把候选集先在 MATERIALIZED CTE 里物化，逼它从 snatches 的
    // completed_at 出发：2.97 万页 / 195ms（-94%）。WHERE 逐字未动。
    // 等价性（生产只读）：48h 窗口新旧各 4 行、720h 窗口各 243 行，
    // 两个方向对称差均为 0，required_seconds/deadline 逐行一致。
    let n = sqlx::query(
        r#"
        WITH cand AS MATERIALIZED (
            SELECT s.user_id, s.torrent_id, s.completed_at, s.downloaded
            FROM snatches s
            WHERE s.completed_at
                > now() - make_interval(hours => $1::int)
        )
        INSERT INTO hr_snapshots
            (user_id, torrent_id, required_seconds, deadline)
        SELECT c.user_id, c.torrent_id,
               hr_reduced_seed_hours(
                   COALESCE((t.hr_policy->>'seed_hours')::int, $2::int),
                   u.class_id,
                   -- 0385 函数第三参是 int4；sum(bigint) 传 int8 会按
                   -- hr_reduced_seed_hours(int,int,bigint) 找不到函数
                   usr.seed_hours::int
               )::bigint * 3600,
               c.completed_at + make_interval(
                   days => hr_reduced_days(
                       COALESCE((t.hr_policy->>'days')::int, $3::int),
                       u.class_id))
        FROM cand c
        JOIN torrents t ON t.id = c.torrent_id
        JOIN users u ON u.id = c.user_id
        JOIN LATERAL (
            SELECT COALESCE(sum(seeded_seconds), 0)::bigint / 3600
                   AS seed_hours
            FROM snatches sx
            WHERE sx.user_id = c.user_id
              AND sx.completed_at >= c.completed_at
        ) usr ON TRUE
        WHERE
          -- 0286：只对「当前对外可见」的种子建义务。此前无此判定，
          -- 待审/被拒/回收站里的种子同样给会员记 H&R 责任（且删种会连带
          -- 级联掉证据，等于一边误判一边免单）。
          t.approval_status = 1
          AND NOT EXISTS (SELECT 1 FROM hr_snapshots h
                           WHERE h.user_id = c.user_id
                             AND h.torrent_id = c.torrent_id)
          -- 0424 发布者种子级开关（同类站对标 A1）：publisher_enabled
          -- 只能「从缺省里捞出来追责」，不能反向关掉站点缺省义务——
          -- 单向 opt-in，防发布者拿它给自发种免单刷分享率。
          AND COALESCE(
                (t.hr_policy->>'enabled') IN ('true', '1'),
                (t.hr_policy->>'on') IN ('true', '1'),
                (t.hr_policy->>'publisher_enabled') IN ('true', '1'),
                TRUE)
          -- 0072 buffer 豁免（U3D hitrun.buffer 口径）：下载量不足种子 10% 视为误触/秒删，不计 H&R
          -- 与券核销同阈值（≈10.4%）：10%~10.4% 区间不再误判
      AND c.downloaded > t.size * 104 / 1000
          AND NOT EXISTS (
              SELECT 1 FROM promotions p
              WHERE (p.torrent_id = c.torrent_id
                     OR (p.torrent_id IS NULL AND (
                         p.scope = 'global'
                         OR (p.scope = 'official' AND t.official_tag)
                         OR (p.scope = 'non_official' AND NOT t.official_tag)
                         OR (p.scope = 'category'
                             AND t.category_id = p.category_id))))
                AND p.starts_at <= c.completed_at AND p.ends_at > c.completed_at
                AND p.kind IN ('free', 'x2free')
          )
          -- 保种员 / VIP 持 hr.exempt 权限 → 免除 H&R，不建快照
          AND NOT user_can(c.user_id, 'hr.exempt')
          -- 0380 seedbox：经人工审核拿到 hnr_exempt 的盒子用户同样免建快照
          --（他们的流量来自上传而非做种，H&R 记不到这份功）。
          -- 语义边界见 domain/seedbox 模块头：只豁免「因不可探测被误判」，
          -- 幽灵做种、流量虚报仍照常检测。
          AND NOT EXISTS (
              SELECT 1 FROM seedbox_effective sp
              WHERE sp.user_id = c.user_id AND sp.hnr_exempt
          )
          -- 0423 新手保护期：注册 N 天内完成的下载免建快照（$4=0 时
          -- 条件恒真 ⇒ 照常建快照，保护期不生效；锚 completed_at 与
          -- 免费窗口豁免同口径）
          AND c.completed_at > u.created_at
              + make_interval(days => $4::int)
        ON CONFLICT DO NOTHING
        "#,
    )
    .bind(d.lookback_h as i32)
    .bind(d.seed_hours as i32)
    .bind(d.days as i32)
    .bind(grace_days as i32)
    .execute(db)
    .await?
    .rows_affected();
    Ok(n)
}

#[cfg(test)]
mod tests;
