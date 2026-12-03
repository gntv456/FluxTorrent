//! announce 事件计费处理（从 jobs.rs 按域拆出）。

use super::announce_main::AnnounceEvent;
use super::billing_mults::resolve_billing_mults;
use super::ledger_guard::ledger_guard;
use sqlx::PgPool;

mod audit_hold;
mod prove;
pub(crate) mod seeding_gate;

/// ZT81：按字符边界截断（`&s[..200]` 字节切片在 UTF-8 边界会 panic）。
fn truncate_chars(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

/// 单事件计费（促销裁决 + snatch upsert + 流水 + 保种时长累计）。
/// 返回 torrent_id（不存在/重复事件返回 None）。
/// seed_cap：累计容忍窗 = 2×interval；event_id：幂等键（0285）。
#[allow(clippy::too_many_arguments)]
pub(crate) async fn process_event(
    db: &PgPool,
    ev: &AnnounceEvent,
    seed_cap: i64,
    event_id: &str,
) -> anyhow::Result<Option<i64>> {
    // 种子查询失败必须报错重试（不静默丢计费）；P1：announce 哈希是原始
    // 字节口径 vs 库内规范化口径 → UNION 双口径等值（0477b）。
    // ⚠️ 0477 事故（2026-11-09 P0）：旧写法在缓存命中处 `return`，把
    // 幂等键/snatches/流水/做种时长整条计费链路一起短路——TTL 1h 内
    // 同 hash 只有第一条事件入账。缓存只允许省这次 SELECT。
    let torrent = match super::torrent_cache::get(&ev.hash) {
        Some(cached) => cached,
        None => {
            let t = sqlx::query_as(
                "SELECT id, size FROM ( \
                   (SELECT id, COALESCE(size, 0) AS size FROM torrents \
                     WHERE info_hash = $1 LIMIT 1) \
                   UNION ALL \
                   (SELECT id, COALESCE(size, 0) AS size FROM torrents \
                     WHERE raw_info_hash = $1 \
                       AND NOT (info_hash = $1) LIMIT 1) \
                 ) u LIMIT 1",
            )
            .bind(&ev.hash)
            .fetch_optional(db)
            .await?;
            super::torrent_cache::put(&ev.hash, t);
            t
        }
    };
    let Some((torrent_id, torrent_size)) = torrent else {
        return Ok(None); // 不存在：跳过
    };

    let (up_mult, down_mult, kind, global) =
        resolve_billing_mults(db, ev, torrent_id).await?;
    // 回连可达性档位（60s 节流读站点设定）：hard 才拿 conn=0 否决在种
    seeding_gate::refresh_conn_gate(db).await;

    // BEP3：ev.up/down 是客户端累计总量 —— 先取出上次上报值换算增量（P0 修复）
    let mut tx = db.begin().await?;

    // 恰好入账一次（P0-1／0285）：同一事件被 PEL 回收或重投时直接跳过。
    // 旧实现无幂等键，reclaim_stale(360s) 与 with_lock(900s) 超时窗重叠即双计。
    let fresh = sqlx::query(
        "INSERT INTO announce_seen (event_id, user_id) VALUES ($1, $2) \
         ON CONFLICT (event_id) DO NOTHING",
    )
    .bind(event_id)
    .bind(ev.user)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if fresh == 0 {
        tracing::debug!(user = ev.user, torrent = torrent_id, "重复事件跳过");
        tx.commit().await?;
        return Ok(None);
    }
    let g =
        ledger_guard(&mut tx, ev, torrent_id, torrent_size, seed_cap).await?;
    let (anchor_up, anchor_down) = (g.anchor_up, g.anchor_down);
    let (had_baseline, held_up, held_down) =
        (g.had_baseline, g.held_up, g.held_down);
    let mut credit_up = g.credit_up;
    let credit_down = g.credit_down;

    // P0-2 交叉上报上限（2026-10-07 治本）：uploader 的上传量只认「被 leecher
    // 佐证过」的量。snatches.uploaded 是本账户在该种上已入账的终身上传，
    // upload_corroborated.bytes 是被独立 leecher 确认过的可信总量；
    // 本笔可再入账 = corroborated - 已入账。封顶后无法凭自报做高 ratio。
    // 兼容：客户端未发 xreport（表里无该用户行）时维持原自报口径，
    // 避免全站瞬间零计费——待客户端接入交叉上报后自动收紧。
    // 2026-11-09 辅种通路批：证据取数收拢到 prove（佐证 + 喂出量 + 需求位）。
    let pf = prove::gather(&mut *tx, ev.user, torrent_id).await?;
    let corroborated = pf.corroborated;
    let mut corr_held = 0i64;
    if let Some(corr_total) = corroborated {
        let room = (corr_total - pf.uploaded_total).max(0);
        if credit_up > room {
            corr_held = credit_up - room;
            credit_up = room;
        }
    }
    let delta_up = (credit_up as f64 * up_mult) as i64;
    let delta_down = (credit_down as f64 * down_mult) as i64;

    // 交叉佐证不足的扣量留痕：与 speed: 超速率同类，agent 用 corr: 前缀区分
    if corr_held > 0 {
        audit_hold::note_corr(&mut *tx, ev, torrent_id, corr_held).await;
    }
    // 超上限留痕：agent 沿用 cheat_audit 的 torrent:{id} 约定、speed: 前缀区分来源
    // 0380 盒子 speed_relax：经人工审核的盒子在加密/CGNAT 环境下速度波动
    // 本就大，走速规则误判率高。这里的口径是**放宽阈值，不是关闭检测**——
    // 扣量照扣（traffic 口径不变），只是不再把这次超速记成作弊线索。
    // 换句话说：放宽的是「要不要告警」，不是「要不要计费」。
    // 幽灵做种与流量虚报完全不受此标志影响（那是另一类问题）。
    let speed_relax: bool = sqlx::query_scalar(
        "SELECT COALESCE((SELECT speed_relax FROM seedbox_effective \
         WHERE user_id = $1), false)",
    )
    .bind(ev.user)
    .fetch_optional(&mut *tx)
    .await?
    .unwrap_or(false);
    if had_baseline && (held_up > 0 || held_down > 0) && !speed_relax {
        audit_hold::note_speed(&mut *tx, ev, torrent_id, held_up, held_down)
            .await;
    }

    // P0-2 幽灵做种 / 完成数判定：判据本体在 seeding_gate::verdict（纯函数 + 单测）。
    //   left=0 AND port>0 AND conn≠实测不可达 AND（物理下载量达 size×10.4%
    //   **或**达到可信规模的佐证）。辅种人群的数据来自外站、phys_down 恒 0，
    //   佐证就是他们的物理量——但佐证本身也是 leecher 自报的，所以豁免门槛
    //   与 phys_down 同一把尺子（2026-10-08 五轮：旧判据「corroborated>0 即
    //   豁免」= 另一账号一条 xreport=<peer>:1 就把两条不变量一起作废）。
    //   completed 另加「此前已有 peer 行」（UNIT3D 首报即自称完成不算）。
    let v = seeding_gate::verdict(
        &seeding_gate::Evidence {
            left: ev.left,
            port: ev.port,
            conn: ev.conn,
            phys_down: g.phys_down,
            corroborated,
            had_baseline,
            conn_hard: seeding_gate::conn_gate_hard(),
            completed_event: ev.event == "completed",
            uploaded_total: pf.uploaded_total,
            has_demand: pf.has_demand,
            mature: g.announce_count >= seeding_gate::GHOST_MATURITY_ANNOUNCES,
        },
        torrent_size,
    );
    let (seeding, completed, ghost_note) =
        (v.seeding, v.completed, v.ghost_note);
    // 幽灵留痕（2026-11-09 加需求门槛）：零下载/零佐证/零喂出且有种上
    // 需求才记（判据在 verdict）；辅种者喂出达 10.4% 直接判在种。
    if ghost_note {
        audit_hold::note_ghost(&mut *tx, ev, g.raw_down, g.raw_up).await;
    }
    // stopped = 客户端退出：与 tracker 侧 remove(peer) 对齐，DB 也不应继续标记在做种/下载。
    // 0542 边界补：stopped 且 snatches 无既有行时**跳过写入**——客户端删种后
    // 的最后一条 stopped 没有任何可结算的量（增量锚点都无从谈起），首插一行
    // 纯占位还会在「种子排队期间被删」时撞 snatches_torrent_id_fkey（百灵
    // DLQ 两条实证：qBittorrent stopped 事件无限重试 6 次进死信）。
    let stopped = ev.event == "stopped";
    if stopped {
        let existing: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM snatches WHERE user_id = $1 AND torrent_id = $2",
        )
        .bind(ev.user)
        .bind(torrent_id)
        .fetch_one(&mut *tx)
        .await?;
        if existing == 0 {
            tracing::debug!(
                user = ev.user,
                torrent = torrent_id,
                "stopped 无既有行：跳过计费与占位写入"
            );
            tx.commit().await?; // announce_seen 幂等行照记（防 PEL 重放）
            return Ok(None);
        }
    }
    // 0542 FK 兜底：种子在事件排队期间被删（回收 job/站长删种）是确定性
    // 终态，重试不可能成功——转 None 让调用方 ACK 跳过，不进 DLQ。
    let snatches_res = sqlx::query(
        r#"
        INSERT INTO snatches (user_id, torrent_id, uploaded, downloaded, last_up, last_down, leeching, seeding, completed_at, last_seen_at, connectable, agent, progress, last_port, total_announces, near_cap_announces)
        VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $11 THEN FALSE ELSE $7 END, CASE WHEN $11 THEN FALSE ELSE $8 END, CASE WHEN $9 THEN now() ELSE NULL END, now(), COALESCE($12, 1), $13, $14, $15, $16, $17)
        ON CONFLICT (user_id, torrent_id) DO UPDATE SET
          uploaded = snatches.uploaded + EXCLUDED.uploaded,
          downloaded = snatches.downloaded + EXCLUDED.downloaded,
          -- P0-1 基线单向（2026-10-07 审计）：last_up/last_down 是增量换算的锚点，
          -- 必须只进不退——EXCLUDED 已是 Rust 侧守卫后的锚点（大幅回退沿用旧值），
          -- GREATEST 再兜一层，防止任何路径把锚点拉低后重吃增量。
          -- 例外（2026-10-08 五轮）：$18/$19 = 本侧刚**认可**了一次近零重置
          -- （客户端真重启/换机，读数回到近零）。这时锚点必须允许下调，
          -- 否则 GREATEST 把它钉回旧高位，下一次 announce 的读数仍远小于旧锚点
          -- ⇒ 被判「回退且非近零」→ 记 counter_reset 作弊 + 增量恒 0，
          -- 真实用户从此流量冻结（探针场景：NAS 重启后第二天就中招）。
          -- 六轮收口：认可条件已收紧为「两侧同时 ≤16MiB 且 24h 窗内首次」
          -- （判在 Rust 侧 anchor_for + 频次窗，SQL 只消费结论）。
          last_up = CASE WHEN $18::boolean THEN EXCLUDED.last_up
                         ELSE GREATEST(snatches.last_up, EXCLUDED.last_up) END,
          last_down = CASE WHEN $19::boolean THEN EXCLUDED.last_down
                           ELSE GREATEST(snatches.last_down, EXCLUDED.last_down) END,
          -- P0-1 频次窗游标（六轮）：认可了重置才置 now，配合 worker 侧
          -- 「24h 内二次重置 → 锚点钉死」堵「重置 → 吃增量」循环铸币。
          reset_last_at = CASE WHEN $20::boolean THEN now() ELSE snatches.reset_last_at END,
          reset_count = snatches.reset_count + (CASE WHEN $20::boolean THEN 1 ELSE 0 END),
          leeching = CASE WHEN $11 THEN FALSE ELSE EXCLUDED.leeching END,
          seeding = CASE WHEN $11 THEN FALSE ELSE EXCLUDED.seeding OR snatches.seeding END,
          completed_at = COALESCE(snatches.completed_at, EXCLUDED.completed_at),
          -- 保种时长（0043）：本次为做种 announce（left=0）且与上次 announce 间隔未超容忍窗时，
          -- 记入真实时间差；离线过久不记（防挂机伪造），停止 announce 自然停止累计，
          -- 也不受 seeding 粘性 OR 影响（以本次事件的 left 为准）
          seeded_seconds = snatches.seeded_seconds + (
              CASE WHEN EXCLUDED.seeding
                        AND snatches.last_seen_at > now() - ($10::bigint * interval '1 second')
                   THEN LEAST(GREATEST(EXTRACT(EPOCH FROM (now() - snatches.last_seen_at))::bigint, 0), $10::bigint)
                   ELSE 0 END
          ),
          -- 贴边汇报计数（0304，与时长累计同一 CASE 口径）：网盘临时挂载型
          -- 假做种的节奏指纹——间隔 > 0.85×seed_cap 才计入时长的汇报，
          -- 正常客户端按 interval（=cap/2）汇报，持续贴边即画像命中。
          total_announces = snatches.total_announces + (
              CASE WHEN EXCLUDED.seeding
                        AND snatches.last_seen_at > now() - ($10::bigint * interval '1 second')
                   THEN 1 ELSE 0 END
          ),
          near_cap_announces = snatches.near_cap_announces + (
              CASE WHEN EXCLUDED.seeding
                        AND snatches.last_seen_at > now() - ($10::bigint * interval '1 second')
                        AND snatches.last_seen_at <= now() - ($10::bigint * interval '1 second' * 0.85)
                   THEN 1 ELSE 0 END
          ),
          -- connectable（0071）：tracker 回连抽样结果覆盖（NULL=本次未测，保持原值）
          connectable = COALESCE($12, snatches.connectable),
          agent = COALESCE(NULLIF(EXCLUDED.agent, ''), snatches.agent),
          progress = EXCLUDED.progress,
          last_port = CASE WHEN EXCLUDED.last_port > 0 THEN EXCLUDED.last_port
                           ELSE snatches.last_port END, -- 端口单调回填，0 不回写
          last_seen_at = now()
        "#,
    )
    .bind(ev.user)
    .bind(torrent_id)
    .bind(credit_up)
    .bind(credit_down)
    // P0-1：写库锚点用守卫后的 anchor（大幅回退时沿用旧基线），与
    // upsert 侧的 GREATEST 双保险——EXCLUDED.last_up 永远是「合法单调」的。
    .bind(anchor_up)
    .bind(anchor_down)
    // 0471 修：状态记「客户端事实」（left），与 verdict.seeding（含 phys_down
    // 佐证门槛的收益资格）解耦——迁移用户 phys_down=0 → 资格 false →
    // leeching 误写 true 与粘性 seeding 并存。资格链不变，展示归事实。
    .bind(ev.left > 0)
    .bind(ev.left == 0)
    .bind(completed)
    // 审计修复（P0 真根因）：$10 在 SQL 中是 bigint（时长容忍窗）、$11 是 boolean（stopped），
    // 旧代码把两者绑反（stopped 在第 10 位、seed_cap 在第 11 位），
    // Describe 类型与实际 bind 值错位 → "bind message supplies 0 parameters" 持久报错，
    // announce 计费链路自 07-11 起整体瘫痪。
    .bind(seed_cap)
    .bind(stopped)
    .bind(ev.conn)
    // 0098：UA + 万分比进度（(size-left)/size；做种恒 10000；size 未知为 0）
    // ZT81：改按字符边界截断（原字节切片在多字节 UTF-8 边界会 panic）
    .bind(truncate_chars(&ev.agent, 200))
    .bind(if torrent_size > 0 {
        (((torrent_size - ev.left.max(0)) as f64 / torrent_size as f64) * 10000.0).clamp(0.0, 10000.0) as i32
    } else {
        0
    })
    // P0-2：上报端口（幽灵做种判定基础；i32 与迁移 0298 列型一致）
    .bind(ev.port as i32)
    // 0304 贴边计数：INSERT 首行（无既有行）的初值——首报无间隔概念，
    // total=1/near=0 起步（upsert 分支按间隔 CASE 累加）
    .bind(1)
    .bind(0)
    // $18/$19：本侧是否认可了一次近零重置（锚点允许下调，见上方 CASE）
    .bind(g.reset_up)
    .bind(g.reset_down)
    // $20：频次窗游标（六轮 P0-1）：认可重置 ⇒ reset_last_at=now / reset_count+1
    .bind(g.reset_accepted)
    .execute(&mut *tx)
    .await;
    // 0542 FK 终态兜底：种子在事件排队期间被删（回收 job/站长删种）后
    // INSERT snatches 撞 snatches_torrent_id_fkey——确定性失败，重试 6 次
    // 只会把事件送进 DLQ（百灵 DLQ 两条 stopped 实证）。转为 ACK 跳过：
    // 提交已写入的 announce_seen 幂等行（防 PEL 重放再炸一次），返回 None。
    if let Err(e) = snatches_res {
        let fk_dead = e
            .as_database_error()
            .and_then(|d| d.constraint())
            .is_some_and(|c| c.contains("snatches_torrent_id_fkey"));
        if !fk_dead {
            return Err(e.into());
        }
        tracing::warn!(
            user = ev.user,
            torrent = torrent_id,
            "事件排队期间种子已删：ACK 跳过计费（FK 终态）"
        );
        tx.commit().await?;
        return Ok(None);
    }

    // 0073 券核销（Gazelle slop 口径）：绑定券的下载量一旦超过种子大小 4% 即消耗该券。
    // 放在事务内——核销与流量同落，杜绝"下完 5% 券还在"的窗口。
    sqlx::query(
        r#"
        UPDATE user_vouchers v SET used_at = COALESCE(v.used_at, now())
        FROM snatches s, torrents t
        WHERE v.user_id = s.user_id AND v.used_torrent_id = s.torrent_id
          AND s.torrent_id = t.id AND s.user_id = $1 AND s.torrent_id = $2
          AND v.used_at IS NULL
          AND s.downloaded > t.size * 104 / 1000   -- ≈10.4% buffer，与 hr.rs 建快照同阈值口径
        "#,
    )
    .bind(ev.user)
    .bind(torrent_id)
    .execute(&mut *tx)
    .await?;

    // 零增量不落流水；0286：promotion_kind 是 0001 起无人写的死列 ⇒ 倍率无法追溯
    if delta_up > 0 || delta_down > 0 {
        // 促销码按**裁决后的实际倍率**反查（P-120：free+x2 合成 2×/0 要记
        // x2free，不能记「最强的一条」x2——作弊差距判据按 1/3 豁免免费档）
        let (promo_code, promo_note) = super::promo_audit::promo_audit(
            kind.as_deref(),
            global.as_deref(),
            (up_mult, down_mult),
        );
        sqlx::query(
            "INSERT INTO traffic_ledger (id, user_id, torrent_id, delta_up, \
             delta_down, window_start, event_id, promotion_kind, reason) \
             VALUES (nextval('traffic_ledger_id_seq'), \
                     $1, $2, $3, $4, now(), $5, $6, $7)",
        )
        .bind(ev.user)
        .bind(torrent_id)
        .bind(delta_up)
        .bind(delta_down)
        .bind(event_id)
        .bind(promo_code)
        .bind(promo_note)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(Some(torrent_id))
}
