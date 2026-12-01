//! G31-B 抽取闭环（方案 §5）：POST /gacha/draw——行锁扣券 → 服务端逐次 roll
//! （seed 落库可复核）→ 写 gacha_draws → 碎片聚合入账 → upsert 持有（lit_at
//! 只首写）→ 返回结果序列与两本余额。
//!
//! 守卫纪律：**运行时**先算含保底综合返还率，>100% 直接 409（PoolGuard）——
//! 后台保存拦截不够，站长直连改库也要被拦。幂等纪律：同 key 重复提交返回
//! 同一批（(idempotency_key, seq) 唯一键兜底 + 事务内先查）；并发走
//! `FOR UPDATE` 行锁，超发/双扣由 CHECK(balance>=0) + 连续 balance_after 兜底。

use actix_web::{post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::gacha_math;
use crate::games_http::helpers::check_minclass;
use crate::http::require_auth;
use crate::repo::gacha_draw as draw_repo;
use crate::state::AppState;

use super::{pool, roll};

type Db = web::Data<std::sync::Arc<AppState>>;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DrawReq {
    banner_id: i64,
    count: i32,
    idempotency_key: String,
}

#[post("/gacha/draw")]
pub(super) async fn gacha_draw(
    state: Db,
    req: HttpRequest,
    body: web::Json<DrawReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    // 等级门槛（0490）：抽卡与娱乐屋同一把尺（键 games_minclass_gacha）
    check_minclass(&state, "gacha", auth.class_id).await?;
    let user_id = auth.id;
    let count = body.count;
    if !(1..=10).contains(&count) {
        return Err(DomainError::Validation("count 需在 1~10".into()));
    }
    // 幂等键来源（体字段必填，头兜底）：体的 8..=120 校验对头来源同样适用
    // ——头兜底值不满足长度视同未提供（缺键 400 由下方 ok_or 兜住）。
    let body_key: Option<String> = {
        let k = body.idempotency_key.trim().to_string();
        if (8..=120).contains(&k.len()) {
            Some(k)
        } else {
            None
        }
    };
    let idem = crate::http::idempotency::body_or_header(&body_key)
        .filter(|k| (8..=120).contains(&k.len()))
        .ok_or(DomainError::Validation(
            "idempotency_key 需 8~120 字符".into(),
        ))?;
    let bundle = pool::load_pool(&state.repo.db, body.banner_id).await?;
    // 运行时经济守卫：含保底综合返还率 >100% 直接 409（直改库也拦）
    let ec = gacha_math::economics(&bundle.cfg, bundle.meta.ticket_cost as f64);
    if ec.ratio_worst > 1.0 {
        tracing::error!(
            banner = body.banner_id,
            ratio = ec.ratio_worst,
            sv = ec.sv,
            "gacha pool fails economy guard; draws blocked"
        );
        return Err(DomainError::PoolGuard(format!(
            "综合返还率 {:.1}%",
            ec.ratio_worst * 100.0
        )));
    }
    let cost = bundle.meta.ticket_cost;
    let total = cost * count;
    let ticket_idem = format!("gacha:draw:{idem}");
    let shard_idem = format!("gacha:shard:{idem}");

    let mut tx = state
        .repo
        .db
        .begin()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    sqlx::query(
        "INSERT INTO gacha_ticket_balance (user_id, balance) \
         VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING",
    )
    .bind(user_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let bal: i32 = sqlx::query_scalar(
        "SELECT balance FROM gacha_ticket_balance \
         WHERE user_id = $1 FOR UPDATE",
    )
    .bind(user_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    // 幂等重放：同 key 已扣过券 → 返回同批结果，不再扣（P2 审计同 tx 口径）
    let replay: Option<i64> = sqlx::query_scalar(
        "SELECT ref_id FROM gacha_ticket_ledger WHERE idempotency_key = $1",
    )
    .bind(&ticket_idem)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    if let Some(seen_banner) = replay {
        let (prior, shard_balance) =
            pool::prior_draw_rows(&mut tx, user_id, seen_banner, &idem).await?;
        tx.commit()
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
        return Ok(ok(serde_json::json!({
            "replayed": true, "bannerId": seen_banner,
            "rows": prior, "ticketBalance": bal,
            "shardBalance": shard_balance,
        })));
    }
    if bal < total {
        // 新手首抽体验（2026-10 链路测试修复）：从未抽过卡的用户第一发
        // 单抽按 1 券体验价（票面 25 券对新用户遥不可及，签到一天才 1 券）。
        // 只覆盖 count=1 的首抽；十连与第二发起恢复票面价。
        let never_drawn: bool = sqlx::query_scalar(
            "SELECT NOT EXISTS(SELECT 1 FROM gacha_draws WHERE user_id = $1)",
        )
        .bind(user_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e: sqlx::Error| DomainError::Internal(e.into()))?;
        if !(never_drawn && count == 1 && bal >= 1) {
            // 0418（B2）：获取路径一并给出——签到每日送 1 券，商店有
            // 单张/十连 SKU。报错断头会让用户以为功能坏了。
            return Err(DomainError::Validation(format!(
                "抽卡券不足：需要 {total}，持有 {bal}。每日签到送 1 券，\
                 也可在商店购买抽卡券"
            )));
        }
    }
    // pity 状态：最后一批的最后一抽——金档已重置，非金档续计数
    let last: Option<(i32, Option<String>)> = sqlx::query_as(
        "SELECT d.pity_at, d.rarity FROM gacha_draws d \
         WHERE d.user_id = $1 AND d.banner_id = $2 \
         ORDER BY d.id DESC LIMIT 1",
    )
    .bind(user_id)
    .bind(body.banner_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let mut since = match last {
        Some((p, r)) => match r {
            Some(x) if gacha_math::is_gold(&x) => 0,
            _ => p,
        },
        None => 0,
    };
    let hard = bundle.meta.pity_hard.max(1);
    let seed = roll::batch_seed(user_id);
    // 十连保底（规则卡承诺「每次十连至少 1 张 SR 以上」）在 roll 批内
    // 兑现：全 <SR 时末位替换成 SR 档行（roll::roll_batch_with_ten_sr）。
    let picks = roll::roll_batch_with_ten_sr(&bundle.cfg, since, seed, count);
    let mut results: Vec<serde_json::Value> =
        Vec::with_capacity(count as usize);
    let mut shard_total: i32 = 0;
    for (off, &pick) in picks.iter().enumerate() {
        let seq = off as i32 + 1;
        since += 1;
        let row = &bundle.cfg.rates[pick];
        let gold_row = gacha_math::is_gold(&row.r);
        let was_pity = since >= hard;
        let pity_at = roll::pity_at(since, gold_row);
        if gold_row {
            since = 0;
        }
        // 与预 roll 同源：行种子 = 批种子 ⊕ 序号（落库可复核口径不变）
        let row_seed = (seed as i64).wrapping_add(seq as i64) as i64;
        let mut card_id_out: Option<i64> = None;
        let mut is_new = false;
        let mut dupe_gain: i32 = 0;
        if row.kind == "shard" {
            shard_total += row.shards as i32;
        } else if row.kind == "card" {
            let card_id = bundle.card_ids[pick].unwrap_or(0);
            if card_id > 0 {
                // 重复卡自动分解（概率页承诺口径）：lit_at 与 dupe_shards
                // 一查两得——已点亮卡再抽到即发碎片（首抽 0），行上
                // shards 字段同步留痕（记录页可查）。SQL 在 repo 层。
                let (lit, dupe_shards) =
                    draw_repo::card_hit_tx(&mut tx, user_id, card_id).await?;
                is_new = lit.is_none();
                dupe_gain = if is_new { 0 } else { dupe_shards };
                shard_total += dupe_gain;
                draw_repo::upsert_user_card(
                    &mut tx,
                    user_id,
                    card_id,
                    &format!("draw:{idem}"),
                )
                .await?;
                card_id_out = Some(card_id);
            }
        }
        // 响应行（前端演出消费）：seq/type/r 基础三键 + shards 含 dupe 结算
        let mut item = serde_json::json!({
            "seq": seq, "type": row.kind, "r": row.r,
            "shards": row.shards as i32 + dupe_gain,
            "pityAt": pity_at, "wasPity": was_pity,
            "dupeShards": dupe_gain,
            "isNew": is_new,
        });
        if let Some(cid) = card_id_out {
            item["cardId"] = serde_json::json!(cid);
        }
        draw_repo::insert_draw_row(
            &mut *tx,
            user_id,
            body.banner_id,
            seq,
            &row.kind,
            if row.kind == "card" {
                Some(&row.r)
            } else {
                None
            },
            card_id_out,
            row.shards as i32 + dupe_gain,
            pity_at,
            was_pity,
            is_new,
            row_seed,
            &idem,
        )
        .await?;
        results.push(item);
    }
    // 券流水（扣减一行，balance_after 连续可核）+ 余额更新。
    // 实际扣费 = 体验价分支生效时只扣 1（total 可能仍是票面 25——首抽
    // 放行不等于首抽免费，账上扣多少以这里为准）
    let never_drawn2: bool = sqlx::query_scalar(
        "SELECT NOT EXISTS(SELECT 1 FROM gacha_draws \
          WHERE user_id = $1 AND idempotency_key IS DISTINCT FROM $2)",
    )
    .bind(user_id)
    .bind(&idem)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e: sqlx::Error| DomainError::Internal(e.into()))?;
    let charged = if never_drawn2 && count == 1 && bal >= 1 && bal < total {
        1
    } else {
        total
    };
    let after = bal - charged;
    sqlx::query(
        "INSERT INTO gacha_ticket_ledger (user_id, delta, kind, ref_type, \
         ref_id, idempotency_key, balance_after) \
         VALUES ($1, $2, 'draw', 'banner', $3, $4, $5)",
    )
    .bind(user_id)
    .bind(-charged)
    .bind(body.banner_id)
    .bind(&ticket_idem)
    .bind(after)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    sqlx::query(
        "UPDATE gacha_ticket_balance SET balance = $2 WHERE user_id = $1",
    )
    .bind(user_id)
    .bind(after)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    // 碎片聚合入账（一批一行）；快照行自愈按流水净额播种（P-353，
    // 形状见 gacha_http/shards.rs）
    let sbal = super::shards::lock_shard_balance(&mut tx, user_id).await?;
    let s_after = sbal + shard_total;
    sqlx::query(
        "INSERT INTO gacha_shard_ledger (user_id, delta, kind, ref_type, \
         ref_id, idempotency_key, balance_after) \
         VALUES ($1, $2, 'draw', 'banner', $3, $4, $5)",
    )
    .bind(user_id)
    .bind(shard_total)
    .bind(body.banner_id)
    .bind(&shard_idem)
    .bind(s_after)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    sqlx::query(
        "UPDATE gacha_shard_balance SET balance = $2 WHERE user_id = $1",
    )
    .bind(user_id)
    .bind(s_after)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    tx.commit()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(ok(serde_json::json!({
        "replayed": false, "bannerId": body.banner_id,
        "rows": results, "ticketBalance": after, "shardBalance": s_after,
    })))
}
