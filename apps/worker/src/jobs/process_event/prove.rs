//! 判据证据取数（判据本体在 [`super::seeding_gate`]，这里只管查库）。
//! 从 process_event.rs 按域拆出（行数棘轮）；2026-11-09 辅种通路批把
//! 佐证查询与本批新增的 uploaded_total / has_demand 两个证据位收拢到这里。

/// 一次 announce 的站点侧证据（均为已入账口径，不接受客户端自报累计）。
pub(super) struct Proof {
    /// 被 corr_room 约束过的佐证总量（xreport 管道；线上尚无客户端接入，恒 None）
    pub(super) corroborated: Option<i64>,
    /// 该用户在本种的终身已入账上传（snatches.uploaded，速率钳后记账）
    pub(super) uploaded_total: i64,
    /// 本种当前是否存在**活需求**（近 7 天有在场下载者或刚完成的下载；
    /// 发布者本人声明做种不构成需求——他从未下载是常态不是作弊）。
    pub(super) has_demand: bool,
}

pub(super) async fn gather(
    exec: &mut sqlx::PgConnection,
    user: i64,
    torrent_id: i64,
) -> anyhow::Result<Proof> {
    let corroborated: Option<i64> = sqlx::query_scalar(
        "SELECT bytes FROM upload_corroborated \
         WHERE uploader_id = $1 AND torrent_id = $2",
    )
    .bind(user)
    .bind(torrent_id)
    .fetch_optional(&mut *exec)
    .await?;
    let uploaded_total: i64 = sqlx::query_scalar(
        "SELECT COALESCE((SELECT uploaded FROM snatches \
          WHERE user_id = $1 AND torrent_id = $2), 0)",
    )
    .bind(user)
    .bind(torrent_id)
    .fetch_one(&mut *exec)
    .await?;
    // 需求门槛走 idx_snatches_torrent 单次探测。**活需求口径**
    // （2026-12-02 误报治理）：终身 `downloaded>0` 会把迁移导入的历史
    // snatch 行当需求——线上 104 行未结 ghost 里 98 行的种 leeching 全空、
    // 最近完成都在 8~32 天前（辅种者每 30 分钟 announce 刷一次 hits，
    // lyc309 一人刷到 356）。需求必须是「现在或最近 7 天真的有人在下」：
    //   · leeching=true 且近 7 天有 announce（在场的下载者）
    //   · completed_at 在近 7 天（刚下完转种的窗口，覆盖率与过期闸同源）
    // 发布者豁免：owner 本种做种从 t=0 就是合法态（发布者从未下载是
    // 常态），不构成「声称数据完整却零喂出」的画像。
    let has_demand: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM torrents t \
          WHERE t.id = $1 \
            AND ( EXISTS (SELECT 1 FROM snatches o \
                  WHERE o.torrent_id = t.id AND o.leeching \
                    AND o.last_seen_at > now() - interval '7 days') \
               OR EXISTS (SELECT 1 FROM snatches o \
                  WHERE o.torrent_id = t.id \
                    AND o.completed_at > now() - interval '7 days') ) \
            AND t.owner_id <> $2)",
    )
    .bind(torrent_id)
    .bind(user)
    .fetch_one(&mut *exec)
    .await?;
    Ok(Proof {
        corroborated,
        uploaded_total,
        has_demand,
    })
}
