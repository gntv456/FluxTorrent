//! 浏览器装站链的回归测试 —— 从 community_http/mod.rs 的 `scope_tree_tests` 拆出
//! （300 行门禁）。真装配链 + 生产顺序的两道闸门，不含数据库。
//!
//! 2026-12-17 站长反馈「这啥权限」：装站向导第二步点「下一步」报 403「无权限」。

/// 按 main.rs 的装配顺序挂「安装闸门 → CSRF」两层（白名单路径在查库前短路，
/// 故无需数据库）：带会话 cookie 取令牌必须能越过两道闸并拿到 flux_csrf。
///
/// 向导的每一次 POST 都带会话 cookie，首次写之前前端先来 `GET /me/csrf`
/// 取令牌。站点未装完时这一口若被安装闸门拦掉，令牌取不到 ⇒ 改密与
/// 「完成安装」都被 csrf_mw 回 403「无权限」。CI 的 install_e2e 走 Bearer
/// （天然免疫）测不到这条路，只能在这里钉住。
///
/// 这条测试**不挂数据库**是刻意的：闸门只在路径不在白名单时才查库，所以
/// 「能走到 handler 并 200」本身就等价于「在白名单里」—— 无库即未装完，
/// 无需再翻 site_settings。
#[actix_web::test]
async fn csrf_token_is_reachable_while_setup_is_pending() {
    // `test` 只在本函数内导入：actix-web 把 `#[test]` 宏重导出到自己的
    // crate 根（`codegen_reexport!(test)`），模块级一旦 `use actix_web::test`，
    // 下面那条同步测试的裸 `#[test]` 就会被解析成 actix 的异步测试宏。
    use actix_web::{middleware, test, App};

    let app = test::init_service(
        App::new()
            .wrap(middleware::from_fn(crate::setup_http::setup_gate_mw))
            .wrap(middleware::from_fn(crate::csrf::csrf_mw))
            .configure(super::configure),
    )
    .await;
    let r = test::call_service(
        &app,
        test::TestRequest::get()
            .uri("/api/v1/me/csrf")
            .cookie(actix_web::cookie::Cookie::new("flux_token", "t"))
            .to_request(),
    )
    .await;
    assert_eq!(
        r.status().as_u16(),
        200,
        "站点未装完时带会话 cookie 取 CSRF 令牌被拦 —— 浏览器向导的所有 POST 都会回「无权限」"
    );
    let issued = r
        .response()
        .cookies()
        .any(|c| c.name() == crate::csrf::CSRF_COOKIE);
    assert!(
        issued,
        "应下发 flux_csrf cookie（前端唯一能读到的令牌来源）"
    );
}

/// 装机期必须走得通的自救路径，逐条钉死在白名单里。
///
/// 闸门对非白名单路径会先取 `AppState` 再查库，无库环境里对照组只能
/// panic（写这条测试时踩到）—— 所以不变量直接钉在白名单数据本身。
#[test]
fn browser_setup_chain_paths_are_allowlisted() {
    use crate::setup_http::SETUP_GATE_ALLOW as ALLOW;
    let allows = |p: &str| ALLOW.iter().any(|a| p.starts_with(a));
    // 浏览器向导「登录 → 取令牌 → 改密 → 完成安装」用到的每个口都必须在列。
    for p in [
        "/api/v1/auth/login",
        "/api/v1/me/csrf",
        "/api/v1/me/password/change",
        "/api/v1/setup",
        "/api/v1/setup/status",
    ] {
        assert!(allows(p), "{p} 不在安装闸门白名单 —— 浏览器向导会卡死");
    }
    // 白名单是**前缀**匹配：每放行一项，等于放行它下面的整棵子树。
    // 业务面的代表性路径，装机期一条都不许被白名单覆盖 —— 将来若有人
    // 图省事写 `/api/v1/me` 或 `/api/v1/admin`，等于装机期整站裸奔，这里先红。
    // 方向别写反：判的是「业务路径以某白名单项开头」，不是反过来。
    for biz in [
        "/api/v1/me",
        "/api/v1/me/overview",
        "/api/v1/admin/settings",
        "/api/v1/admin/users",
        "/api/v1/torrents",
        "/api/v1/users/1",
    ] {
        assert!(
            !allows(biz),
            "白名单里的某一项覆盖了 {biz}：装机期业务面被整体放行"
        );
    }
}
