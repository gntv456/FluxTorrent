//! G31-A 只读公示端点：稀有度 token / 卡定义 / 卡池列表 / 单池概率双列。
//! 全部匿名可读、只读、无经济行为；概率与经济口径出自 `crate::gacha_math`
//! 单源；池重建走 `super::pool::load_pool`（与 draw 同一份，不许各写一份）。

use actix_web::{get, web, HttpResponse};
use serde::Serialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::gacha_math;
use crate::state::AppState;

use super::pool;

type Db = web::Data<std::sync::Arc<AppState>>;

#[derive(Serialize)]
struct RateOut {
    r: String,
    #[serde(rename = "type")]
    kind: String,
    base: f64,
    comp: f64,
    value: f64,
    shards: i32,
    dupe: f64,
    synth: f64,
    /** 该档代表卡 id（当期池行内该档第一张；卡池「本期收录」展示用） */
    #[serde(rename = "cardId")]
    card_id: Option<i64>,
    lv_max: f64,
    lv_step: f64,
    lv_gain: f64,
}

#[get("/gacha/rarities")]
pub(super) async fn gacha_rarities(state: Db) -> DomainResult<HttpResponse> {
    let rows: Vec<(
        String,
        String,
        i32,
        i16,
        i16,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        f64,
        String,
    )> = sqlx::query_as(
        "SELECT key, label, sort, stars, gold_rank, frame, frame_hi, \
         glow, bg1, bg2, ink, foil::float8, foil_mask \
         FROM gacha_rarities WHERE enabled ORDER BY sort",
    )
    .fetch_all(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let body = serde_json::json!(rows
        .iter()
        .map(
            |(
                key,
                label,
                sort,
                stars,
                gold,
                frame,
                hi,
                glow,
                bg1,
                bg2,
                ink,
                foil,
                mask,
            )| {
                serde_json::json!({
                    "key": key, "label": label, "sort": sort,
                    "stars": stars, "goldRank": gold, "frame": frame,
                    "frameHi": hi, "glow": glow, "bg1": bg1, "bg2": bg2,
                    "ink": ink, "foil": foil, "foilMask": mask,
                })
            },
        )
        .collect::<Vec<_>>());
    Ok(ok(body))
}

#[get("/gacha/cards")]
pub(super) async fn gacha_cards(state: Db) -> DomainResult<HttpResponse> {
    let rows: Vec<(
        i64,
        String,
        String,
        String,
        Option<String>,
        Option<i64>,
        Option<String>,
        Option<String>,
        i32,
        i32,
        i16,
        i32,
        f64,
        Option<String>,
    )> = sqlx::query_as(
        "SELECT id, key, name, rarity, series_kind, series_value, \
         entity_table, entity_ref, synth_shards, dupe_shards, lv_max, \
         lv_cost_each, lv_gain::float8, art_asset \
         FROM gacha_cards WHERE enabled ORDER BY sort",
    )
    .fetch_all(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let body = serde_json::json!(rows
        .iter()
        .map(
            |(
                id,
                key,
                name,
                rarity,
                sk,
                sv,
                et,
                er,
                synth,
                dupe,
                lv_max,
                lv_step,
                lv_gain,
                art,
            )| {
                serde_json::json!({
                    "id": id, "key": key, "name": name, "rarity": rarity,
                    "seriesKind": sk, "seriesValue": sv,
                    "entityTable": et, "entityRef": er,
                    "synthShards": synth, "dupeShards": dupe,
                    "lvMax": lv_max, "lvCostEach": lv_step,
                    "lvGain": lv_gain,
                    "artAsset": art,
                })
            },
        )
        .collect::<Vec<_>>());
    Ok(ok(body))
}

#[get("/gacha/banners")]
pub(super) async fn gacha_banners(state: Db) -> DomainResult<HttpResponse> {
    // 卡池目录（抽卡页左栏 / 舞台倒计时）需要起止时间与保底参数：
    // 只给票价时前端只能写死「剩余天数」，池一换就错。
    let rows: Vec<(
        i64,
        String,
        String,
        String,
        i32,
        Option<String>,
        Option<String>,
        i32,
        i32,
        i32,
    )> = sqlx::query_as(
        "SELECT id, key, name, kind, ticket_cost, \
         to_char(starts_at AT TIME ZONE 'Asia/Shanghai', \
             'YYYY-MM-DD\"T\"HH24:MI:SS'), \
         to_char(ends_at AT TIME ZONE 'Asia/Shanghai', \
             'YYYY-MM-DD\"T\"HH24:MI:SS'), \
         pity_soft, pity_hard, ten_cost \
         FROM gacha_banners WHERE enabled \
         AND (starts_at IS NULL OR starts_at <= now()) \
         AND (ends_at IS NULL OR ends_at > now()) \
         ORDER BY id",
    )
    .fetch_all(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let body = serde_json::json!(rows
        .iter()
        .map(
            |(id, key, name, kind, cost, starts, ends, soft, hard, ten)| {
                serde_json::json!({
                    "id": id, "key": key, "name": name, "kind": kind,
                    "ticketCost": cost, "tenCost": ten,
                    "startsAt": starts, "endsAt": ends,
                    "pitySoft": soft, "pityHard": hard,
                })
            },
        )
        .collect::<Vec<_>>());
    Ok(ok(body))
}

/// 单池概率公示：**表定 base 与含保底综合 comp 双列**（方案红线：只公示
/// 表定会放行实际倒灌经济的池子）。数学输出直接来自 gacha_math 单源。
#[get("/gacha/banner/{id}/rates")]
pub(super) async fn gacha_banner_rates(
    state: Db,
    path: web::Path<i64>,
) -> DomainResult<HttpResponse> {
    let id = path.into_inner();
    let bundle = pool::load_pool(&state.repo.db, id).await?;
    let co = gacha_math::composite(&bundle.cfg);
    let ec = gacha_math::economics(&bundle.cfg, bundle.meta.ticket_cost as f64);
    let comp_sum: f64 = co.comp.iter().sum();
    // 公示行按 (kind, rarity) 聚合：水浒池（0533）是「一将一行」展开，池行
    // 110 条，公示页仍保七行口径。档内各行 value/dupe/synth 全同（内容种子
    // 按档给值），概率直接求和；抽卡侧仍按池行逐卡发放，两边互不影响。
    // 代表卡取当期池行内该档第一张（card_ids 与池行平行）——不再让前端拿
    // rarity 在全卡表碰运气（样例卡 sort 靠前曾混进水浒展示位）。
    // 若站长改出档内异值，首行元数据代表该档展示，概率求和不受影响。
    let mut rows: Vec<RateOut> = Vec::new();
    let mut pos: std::collections::HashMap<(String, String), usize> =
        std::collections::HashMap::new();
    for (i, base) in co.base.iter().enumerate() {
        let r = &bundle.cfg.rates[i];
        let key = (r.kind.clone(), r.r.clone());
        match pos.get(&key) {
            Some(&k) => {
                rows[k].base += base;
                rows[k].comp += co.comp[i];
            }
            None => {
                pos.insert(key, rows.len());
                rows.push(RateOut {
                    r: r.r.clone(),
                    kind: r.kind.clone(),
                    base: *base,
                    comp: co.comp[i],
                    value: r.value,
                    shards: r.shards as i32,
                    dupe: r.dupe,
                    synth: r.synth,
                    // 当期池行内该档第一张卡（card_ids 与池行平行同序）
                    card_id: bundle.card_ids[i],
                    lv_max: r.lv_max,
                    lv_step: r.lv_step,
                    lv_gain: r.lv_gain,
                });
            }
        }
    }
    let m = &bundle.meta;
    let body = serde_json::json!({
        "banner": {
            "id": m.id, "key": m.key, "kind": m.kind,
            // 单池公示也要带 tenCost（审计 2026-12-01）：列表端点一直有，
            // 详情端点没有，只拿 rates 渲染的页面会按「单抽×10」显示十连价，
            // 配了折扣的池子就显示错价，余额预检也会拦下付得起的人。
            "ticketCost": m.ticket_cost, "tenCost": m.ten_cost,
            "pitySoft": m.pity_soft,
            "pityHard": m.pity_hard, "pityRamp": m.pity_ramp,
        },
        "rows": rows,
        "goldBase": co.gold_base,
        "goldComp": co.gold_comp,
        "cycle": co.cycle,
        "hardProb": co.hard_prob,
        "evComp": co.ev_comp,
        "degenerate": co.degenerate,
        "sv": ec.sv,
        "svFrom": ec.sv_from.as_ref().map(|s| {
            serde_json::json!({ "kind": s.kind, "r": s.r })
        }),
        "evNew": ec.ev_new,
        "evEnd": ec.ev_end,
        "ratioNew": ec.ratio_new,
        "ratioEnd": ec.ratio_end,
        "ratioWorst": ec.ratio_worst,
        "compSum": comp_sum,
    });
    Ok(ok(body))
}
