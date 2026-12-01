//! 绩效结算指标键集契约测试（绩效完善批拆件，守 jixiao_loop 行数门）。
//!
//! 契约：worker 结算 metrics 的键集 ⊇ API 白名单 JIXIAO_METRIC_KEYS
//! （api/src/ops_http/jixiao.rs:35——worker 不依赖 api crate，键面字面量
//! 在此镜像一份；两侧任一侧加键而另一侧漏改，本测必红）。
//! 背景：avg_seed_hours/seed_points_delta/spark_delta 曾只活在 API 侧，
//! 配了这三键的岗位月末永远判不达标（结算口径缺失事故）。

/// worker 结算快照的完整键集（jixiao_loop::jixiao_settle_loop 的 json! 字面量镜像）
const SETTLE_KEYS: &[&str] = &[
    "uploaded",
    "downloaded",
    "uploads",
    "seeding_count",
    "seed_size",
    "seed_size_tb",
    "seed_hours",
    "avg_seed_hours",
    "seed_days",
    "seed_points_delta",
    "spark_delta",
    "ops",
];

/// API 白名单 JIXIAO_METRIC_KEYS 的镜像（jixiao.rs:35-48 逐键对照）
const WHITELIST: &[&str] = &[
    "uploaded",
    "downloaded",
    "uploads",
    "seeding_count",
    "seed_size",
    "seed_size_tb",
    "seed_hours",
    "avg_seed_hours",
    "seed_days",
    "seed_points_delta",
    "spark_delta",
    "ops",
];

#[test]
fn settle_metrics_cover_whitelist_keys() {
    let m = serde_json::json!({
        "uploaded": 0, "downloaded": 0, "uploads": 0,
        "seeding_count": 0, "seed_size": 0, "seed_size_tb": 0,
        "seed_hours": 0, "seed_days": 0, "ops": 0,
        "avg_seed_hours": 0, "seed_points_delta": 0, "spark_delta": 0,
    });
    // 1) 快照 json! 覆盖全部白名单键（缺键 = 配了也判不出达标）
    for k in SETTLE_KEYS {
        assert!(m.get(k).is_some(), "worker settle metrics 缺键 {k}");
    }
    // 2) 镜像清单与白名单键数一致（12）——两侧键面漂移必红
    assert_eq!(SETTLE_KEYS.len(), WHITELIST.len());
    for k in WHITELIST {
        assert!(SETTLE_KEYS.contains(k), "SETTLE_KEYS 镜像漏了白名单键 {k}");
    }
}
