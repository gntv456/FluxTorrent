//! 受限会话（安全加固 V-08）放行的自救路径。
//!
//! 从 http/auth_infra.rs 按域拆出：`require_auth` 里的判定留在原处，
//! 这里只有「哪些路径在受限态下仍然可走」这一张清单，改口径时只动这个文件。

/// 受限会话放行的自救路径。只留「走进两步验证设置所必需」的几条，
/// 依据是 `apps/web/components/twofa-setup.tsx` 实际调用的接口：
/// - `POST /me/2fa/setup`、`POST /me/2fa/enable`：唯一的出口。`setup` 自身
///   还要过 `step_up`（输密码），所以光偷到会话 cookie 走不完这条路。
/// - `GET /me/overview`：设置页靠它的 `totp_enabled` 字段探测当前状态，
///   不放行的话组件进入「探测失败」态、按钮不出现。
/// - `/auth/logout`：换账号。
/// - `GET /me`：前端判断登录态并渲染「需要开启两步验证」的引导。
///
/// `disable` 故意不在清单里：受限态下 2FA 本来就没开，没有可关的东西；
/// 将来若出现别的受限原因，也不该让受限会话具备「移除第二因素」的能力。
pub(super) fn twofa_self_rescue_allowed(path: &str) -> bool {
    matches!(
        path,
        "/api/v1/me/2fa/setup"
            | "/api/v1/me/2fa/enable"
            | "/api/v1/me/overview"
            | "/api/v1/auth/logout"
            | "/api/v1/me"
    )
}

#[cfg(test)]
mod tests {
    use super::twofa_self_rescue_allowed;

    /// 开启两步验证这条自救路必须全程可走（含设置页的状态探测）。
    #[test]
    fn setup_path_is_allowed() {
        for p in [
            "/api/v1/me/2fa/setup",
            "/api/v1/me/2fa/enable",
            "/api/v1/me/overview",
            "/api/v1/me",
            "/api/v1/auth/logout",
        ] {
            assert!(twofa_self_rescue_allowed(p), "{p} 应放行");
        }
    }

    /// 移除第二因素、改密、管理写口、以及长得像放行路径的前缀都挡下。
    #[test]
    fn everything_else_is_denied() {
        for p in [
            "/api/v1/me/2fa/disable",
            "/api/v1/me/password",
            "/api/v1/me/overview/admin",
            "/api/v1/me/2fa/enabled",
            "/api/v1/admin/settings",
            "/api/v1/me/passkey/begin",
            "/api/v1/torrents",
            "/",
            "",
        ] {
            assert!(!twofa_self_rescue_allowed(p), "{p} 应挡下");
        }
    }
}
