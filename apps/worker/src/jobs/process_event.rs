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

    // BEP3：up/down 是累计总量，先取上次上报值换算增量（P0 修复）
    let mut tx = db.begin().await?;

    // 恰好入账一次（P0-1／0285 幂等键）：PEL 回收/重投直接跳过。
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

    // P0-2 交叉上报上限：上传量只认 leecher 佐证过的量（无 xreport 兼容
    // 原自报口径；证据取数收拢在 prove，2026-11-09 辅种通路批）。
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

    // 佐证不足扣量留痕（corr: 前缀）
    if corr_held > 0 {
        audit_hold::note_corr(&mut *tx, ev, torrent_id, corr_held).await;
    }
    // 超上限留痕（speed: 前缀）；0380 盒子 speed_relax 只放宽告警不关检测。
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

    // P0-2 幽灵/完成判定：判据在 seeding_gate::verdict（纯函数+单测，
    // 佐证豁免史见 2026-10-08 五轮与 git blame）。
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
    // 幽灵留痕（判据在 verdict，2026-11-09 加需求门槛）。
    if ghost_note {
        audit_hold::note_ghost(&mut *tx, ev, g.raw_down, g.raw_up).await;
    }
    // stopped = 客户端退出；0542 边界补：无既有行时跳过（删种后最后一条
    // stopped 无可结算量，首插占位会撞 FK——百灵 DLQ 实证）。
    let stopped = ev.event == "stopped";
    if stopped {
        let existing: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM snatches \
             WHERE user_id = $1 AND torrent_id = $2",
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
    // FK 兜底见下方 snatches_res 分支：种子排队期间被删 = 确定性终态不重试。
    let snatches_res = sqlx::query(
        r#"
        INSERT INTO snatches (user_id, torrent_id, uploaded, downloaded, last_up, last_down, leeching, seeding, completed_at, last_seen_at, connectable, agent, progress, last_port, total_announces, near_cap_announces)
        VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $11 THEN FALSE ELSE $7 END, CASE WHEN $11 THEN FALSE ELSE $8 END, CASE WHEN $9 THEN now() ELSE NULL END, now(), COALESCE($12, 1), $13, $14, $15, $16, $17)
        ON CONFLICT (user_id, torrent_id) DO UPDATE SET
          uploaded = snatches.uploaded + EXCLUDED.uploaded,
          downloaded = snatches.downloaded + EXCLUDED.downloaded,
          -- P0-1 基线单向 + 近零重置认可（$18/$19，2026-10-07 起四轮收口，
          -- 全史见 git blame；认可=锚点允许下调，否则 GREATEST 钉回旧高位）。
          last_up = CASE WHEN $18::boolean THEN EXCLUDED.last_up
                         ELSE GREATEST(snatches.last_up, EXCLUDED.last_up) END,
          last_down = CASE WHEN $19::boolean THEN EXCLUDED.last_down
                           ELSE GREATEST(snatches.last_down, EXCLUDED.last_down) END,
          -- P0-1 频次窗游标：认可重置才置 now（堵重置吃增量循环铸币）。
          reset_last_at = CASE WHEN $20::boolean THEN now() ELSE snatches.reset_last_at END,
          reset_count = snatches.reset_count + (CASE WHEN $20::boolean THEN 1 ELSE 0 END),
          leeching = CASE WHEN $11 THEN FALSE ELSE EXCLUDED.leeching END,
          seeding = CASE WHEN $11 THEN FALSE ELSE EXCLUDED.seeding OR snatches.seeding END,
          completed_at = COALESCE(snatches.completed_at, EXCLUDED.completed_at),
          -- 保种时长（0043）：做种 announce 且间隔未超容忍窗记真实时间差。
          seeded_seconds = snatches.seeded_seconds + (
              CASE WHEN EXCLUDED.seeding
                        AND snatches.last_seen_at > now() - ($10::bigint * interval '1 second')
                   THEN LEAST(GREATEST(EXTRACT(EPOCH FROM (now() - snatches.last_seen_at))::bigint, 0), $10::bigint)
                   ELSE 0 END
          ),
          -- 贴边汇报计数（0304）：间隔 >0.85×seed_cap 的汇报计入画像。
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
    // P0-1：锚点用守卫后的值（与 GREATEST 双保险）；0471 修状态记客户端
    // 事实（left）；$10/$11 绑定顺序曾被绑反致计费瘫痪（审计 P0 真根因）。
    .bind(anchor_up)
    .bind(anchor_down)
    .bind(ev.left > 0)
    .bind(ev.left == 0)
    .bind(completed)
    .bind(seed_cap)
    .bind(stopped)
    .bind(ev.conn)
    // 0098 UA+万分比进度；ZT81 字符边界截断（字节切片会 panic）
    .bind(truncate_chars(&ev.agent, 200))
    .bind(if torrent_size > 0 {
        (((torrent_size - ev.left.max(0)) as f64 / torrent_size as f64) * 10000.0).clamp(0.0, 10000.0) as i32
    } else {
        0
    })
    // P0-2：上报端口（幽灵做种判定基础；i32 与迁移 0298 列型一致）
    .bind(ev.port as i32)
    // 0304 贴边计数首行初值：首报无间隔概念，total=1/near=0 起步
    .bind(1)
    .bind(0)
    // $18/$19：本侧是否认可了一次近零重置（锚点允许下调，见上方 CASE）
    .bind(g.reset_up)
    .bind(g.reset_down)
    // $20：频次窗游标（六轮 P0-1）：认可重置 ⇒ reset_last_at=now / reset_count+1
    .bind(g.reset_accepted)
    .execute(&mut *tx)
    .await;
    // 0542 FK 终态兜底：排队期间种子被删 = 确定性失败，重试只会进 DLQ
    // （百灵实证）——提交幂等行后 ACK 跳过。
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

    // 0073 券核销（同事务）：下载量过 4% 即消耗，杜绝「下完 5% 券还在」。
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
