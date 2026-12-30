//! 首页站点设置。分享率处置线进入共享缓存；签到预览和里程碑使用同一份
//! 实时配置，避免管理员调整参数后两处数字在缓存过期前互相矛盾。

use crate::economy_checkin::CheckInParams;

#[derive(serde::Deserialize)]
pub(super) struct HomeQuery {
    after_attendance: Option<u8>,
}

impl HomeQuery {
    /// 首页首屏和全站公告走读池。仅签到/补签后回查个人段时钉主库，
    /// 避免副本延迟把已签状态、连签天数或补签卡余额回滚。
    pub(super) fn attendance_db<'a>(
        &self,
        repo: &'a crate::repo::Repo,
    ) -> &'a sqlx::PgPool {
        if self.after_attendance == Some(1) {
            &repo.db
        } else {
            &repo.read_db
        }
    }
}

/// 分享率与转盘开关同查；仅上架且有奖项时读取抽奖接口共用的等级门槛。
pub(super) async fn dashboard_settings(
    state: &actix_web::web::Data<std::sync::Arc<crate::state::AppState>>,
) -> (Option<f64>, Option<i32>) {
    let (ratio, enabled): (Option<String>, bool) = sqlx::query_as(
        "SELECT (SELECT value FROM site_settings \
                 WHERE name = 'ratio_watch_threshold'), \
         EXISTS (SELECT 1 FROM arcade_games g \
         JOIN arcade_pools p ON p.game = g.key AND p.enabled \
         JOIN arcade_pool_entries e ON e.pool_key = p.key AND e.enabled \
         WHERE g.key = 'wheel' AND g.enabled)",
    )
    .fetch_one(&state.repo.read_db)
    .await
    .unwrap_or_default();
    let minclass = if enabled {
        Some(crate::games_http::minclass::minclass_of(state, "wheel").await)
    } else {
        None
    };
    (ratio.and_then(|v| v.trim().parse().ok()), minclass)
}

/// 只缓存全站配置，每个请求单独判断当前用户是否可见。
pub(super) fn apply_wheel_access(
    out: &mut serde_json::Value,
    games_on: bool,
    class_id: i32,
) {
    let minclass = out.as_object_mut().and_then(|o| o.remove("wheel_minclass"));
    let can_draw = games_on
        && minclass
            .and_then(|v| v.as_i64())
            .is_some_and(|min| i64::from(class_id) >= min);
    out["lucky_draw_available"] = serde_json::json!(can_draw);
    if !can_draw {
        out["lucky_draw"] = serde_json::json!([]);
    }
}

/// 与 /attendance/checkin 共用规则解析；读取失败不向会员承诺金额。
pub async fn attendance_rules(db: &sqlx::PgPool) -> Option<CheckInParams> {
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT name, value FROM site_settings \
         WHERE name IN ('attendance_first', 'attendance_streak', \
             'attendance_daily_cap', 'attendance_continuous_day', \
             'attendance_continuous_value')",
    )
    .fetch_all(db)
    .await
    .ok()?;
    Some(CheckInParams::from_settings(&rows))
}

#[test]
fn home_wheel_gate_is_applied_per_member() {
    let shared = serde_json::json!({
        "wheel_minclass": 3, "lucky_draw": [{"amount": 40}],
    });
    for (enabled, class, expected) in
        [(true, 2, false), (true, 3, true), (false, 99, false)]
    {
        let mut out = shared.clone();
        apply_wheel_access(&mut out, enabled, class);
        assert_eq!(out["lucky_draw_available"], expected);
        assert_eq!(out["lucky_draw"][0]["amount"] == 40, expected);
        assert!(out.get("wheel_minclass").is_none());
    }
    let mut offline = serde_json::json!({"wheel_minclass": null});
    apply_wheel_access(&mut offline, true, 99);
    assert_eq!(offline["lucky_draw_available"], false);
}

#[actix_web::test]
async fn home_only_reads_primary_after_attendance() {
    use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
    // 惰性连接池仅用于判断路由，不连接数据库。
    let pool =
        || PgPoolOptions::new().connect_lazy_with(PgConnectOptions::new());
    let repo = crate::repo::Repo {
        db: pool(),
        read_db: pool(),
    };
    for (query, expected) in [
        ("", &repo.read_db),
        ("after_attendance=0", &repo.read_db),
        ("after_attendance=1", &repo.db),
        ("after_attendance=2", &repo.read_db),
    ] {
        let q = actix_web::web::Query::<HomeQuery>::from_query(query).unwrap();
        assert!(std::ptr::eq(q.attendance_db(&repo), expected));
    }
}
