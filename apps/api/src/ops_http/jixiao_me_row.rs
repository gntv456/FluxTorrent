//! `/jixiao/me` 的逐行渲染纯逻辑（2026-12-07 薪资实测批拆件，守 jixiao.rs
//! 行数门禁）。零 SQL（H 层新文件不得带 SQL，FRAME §2）——加成查询
//! `jixiao_bonus` 留在调用方（jixiao.rs，基线内文件）。
//!
//! 两处口径修正随本批落地：
//!   * 定薪（缺口①）：登记额>0 时展示与计算都以定薪为基数，与自领/worker
//!     实发一致（此前页面展示按岗位底薪，与实发对不上）
//!   * 加成档位：未结算行含本期（与自领/worker 的 months_before+1 同口径），
//!     否则页面展示的 total 比实发少一档

/// 逐指标比对：current vs required + 是否达标（只看 required>0 的键）
pub(super) fn metric_checks(
    min_reqs: &serde_json::Value,
    metrics: &serde_json::Value,
) -> (Vec<serde_json::Value>, bool) {
    let checks: Vec<serde_json::Value> = min_reqs
        .as_object()
        .map(|reqs| {
            reqs.iter()
                .filter(|(_, v)| v.as_i64().unwrap_or(0) > 0)
                .map(|(k, v)| {
                    let required = v.as_i64().unwrap_or(0);
                    let actual =
                        metrics.get(k).and_then(|x| x.as_i64()).unwrap_or(0);
                    serde_json::json!({
                        "key": k, "required": required, "current": actual,
                        "ok": actual >= required,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let all_ok = checks.iter().all(|c| c["ok"].as_bool().unwrap_or(false));
    (checks, all_ok)
}

/// 一行已分配岗位的渲染入参（handler 取好数据后一次传入）
pub(super) struct MeRow<'a> {
    pub type_id: i64,
    pub name: &'a str,
    pub period: &'a str,
    pub is_current: bool,
    /// 岗位底薪
    pub type_pay: i64,
    /// 登记时定的薪（0 = 未定薪）
    pub assigned_pay: i64,
    pub min_reqs: &'a serde_json::Value,
    /// 0=进行中 1=达标已发薪 2=未达标 3=撤销
    pub status: i16,
    /// 历史已发薪月数
    pub settled_months: i64,
    pub claimed: bool,
    pub metrics: &'a serde_json::Value,
}

/// 加成档位：未结算行含本期（与自领/worker 的 months_before+1 同口径）
pub(super) fn me_months(status: i16, settled_months: i64) -> i64 {
    if status == 0 {
        settled_months + 1
    } else {
        settled_months
    }
}

/// 实发基数（展示用）：登记定薪优先，回落岗位底薪
pub(super) fn me_base_pay(assigned_pay: i64, type_pay: i64) -> i64 {
    if assigned_pay > 0 {
        assigned_pay
    } else {
        type_pay
    }
}

/// 组装一行汇总 JSON（bonus 由调用方按 me_base_pay/me_months 算好传入）
pub(super) fn me_row_json(
    r: &MeRow<'_>,
    bonus: i64,
    months: i64,
) -> serde_json::Value {
    let (checks, all_ok) = metric_checks(r.min_reqs, r.metrics);
    let base_pay = me_base_pay(r.assigned_pay, r.type_pay);
    serde_json::json!({
        "type_id": r.type_id, "name": r.name, "base_pay": base_pay,
        "assigned_pay": r.assigned_pay,
        "period": r.period,
        // 上期补领行：本期 claimed 列表不含它（按期号查），永远 false 由 claimable 表达
        "claimable_prev": !r.is_current,
        "min_requirements": r.min_reqs,
        "checks": checks, "all_ok": all_ok,
        "qualified_months": months, "bonus": bonus,
        "total": base_pay + bonus,
        "claimed": r.is_current && r.claimed,
        "status": r.status,
    })
}
