//! Cookie `Secure` 标志的统一判定（安全加固 V-14）——从 csrf.rs 拆出（300 行门禁）。
//! 会话 cookie（`flux_token`）与 CSRF cookie 的五处签发/清除口共用这一把尺。

/// 下发的 cookie 是否带 `Secure`。
///
/// `COOKIE_SECURE=1` 显式要求时一律带——部署在 TLS 反代后面的站点用它把
/// 「是否加密」钉死在配置里，不再依赖请求头。没设时沿用旧口径：看
/// `X-Forwarded-Proto`（本地 http 调试需要这条回落）。
///
/// 为什么要有显式开关：`X-Forwarded-Proto` 是请求方可写的头。反代用
/// `proxy_set_header` 覆盖它时是安全的，但只要某一层把它原样透传（或 api
/// 短暂直接对外），请求方发 `X-Forwarded-Proto: http` 就能让下发的
/// `flux_token` 少掉 `Secure`。文档的部署红线是「api 不得直接对外」，
/// 这里多给一道不依赖部署细节的保险。
pub fn cookie_secure(req: &actix_web::HttpRequest) -> bool {
    static FORCED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    let forced = *FORCED.get_or_init(|| {
        std::env::var("COOKIE_SECURE").unwrap_or_default() == "1"
    });
    let proto = req
        .headers()
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok());
    cookie_secure_from(forced, proto)
}

/// [`cookie_secure`] 的纯函数部分（便于单测，不碰环境变量）。
fn cookie_secure_from(forced: bool, x_forwarded_proto: Option<&str>) -> bool {
    forced
        || x_forwarded_proto
            .map(|v| v.eq_ignore_ascii_case("https"))
            .unwrap_or(false)
}

#[cfg(test)]
mod secure_flag_tests {
    use super::cookie_secure_from;

    /// 没带头、也没强制：不标 Secure（本地 http 口径）。
    #[test]
    fn missing_header_means_not_secure() {
        assert!(!cookie_secure_from(false, None));
    }

    /// 反代声明 https 才标 Secure；大小写不敏感；http 不标。
    #[test]
    fn https_header_marks_secure() {
        assert!(cookie_secure_from(false, Some("https")));
        assert!(cookie_secure_from(false, Some("HTTPS")));
        assert!(!cookie_secure_from(false, Some("http")));
    }

    /// 显式开关优先：请求方自报 http 也照样带 Secure。
    #[test]
    fn forced_flag_wins_over_spoofed_header() {
        assert!(cookie_secure_from(true, Some("http")));
        assert!(cookie_secure_from(true, None));
    }
}
