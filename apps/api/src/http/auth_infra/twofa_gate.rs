//! 受限会话（安全加固 V-08）的放行清单与环境豁免。
//!
//! 从 http/auth_infra.rs 按域拆出：`require_auth` 里的判定留在原处，
//! 这里只有「哪些路径在受限态下仍然可走」与「哪些环境整体豁免」，改口径时只动这个文件。

/// 是否开发/CI 环境（`FLUX_DEV=1`，与 `main.rs` 的演示口令随机化、CORS 放宽
/// 同一口径）。这类环境里受限会话整体不生效：V-08 防的是真实站点上高危账号
/// 密码泄露，开发/CI 没有这个威胁模型；而 e2e 以 root（高危 + 无 TOTP）登录后
/// 直接调 `/admin/*`，不豁免则整套冒烟跑不通（2026-12-17 dev.11 修复）。
/// **生产不设 `FLUX_DEV`**（两站 .env 均未配置），所以线上防护不受影响。
pub(super) fn dev_env() -> bool {
    static DEV: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *DEV.get_or_init(|| std::env::var("FLUX_DEV").unwrap_or_default() == "1")
}

/// 「临时密码强制改密」闸门放行的路径（`must_reset_password = true` 时）。
///
/// 单独成函数是为了让下面的受限会话清单能复用它：两个闸门可能**同时**成立
/// （空库首启的 root 是 99 级 + 临时密码；管理员给高危账号重置密码后亦然），
/// 若受限态不放行改密，账号就既过不了改密闸门也过不了两步验证闸门 —— 死锁。
/// 2026-12-16 首发.dev.10 时 CI 的空库装站闸门（e2e-smoke S4/S5/S6）抓到。
pub(super) fn must_reset_allowed(path: &str) -> bool {
    matches!(path, "/api/v1/auth/logout")
        || path.starts_with("/api/v1/me/password")
        || path == "/api/v1/me"
}

/// 受限会话放行的自救路径 = 强制改密的清单 ∪ 下面几条。
/// 后者依据 `apps/web/components/twofa-setup.tsx` 实际调用的接口：
/// - `POST /me/2fa/setup`、`POST /me/2fa/enable`：唯一的出口。`setup` 自身
///   还要过 `step_up`（输密码），所以光偷到会话 cookie 走不完这条路。
/// - `GET /me/overview`：设置页靠它的 `totp_enabled` 字段探测当前状态，
///   不放行的话组件进入「探测失败」态、按钮不出现。
/// - `GET /me`：前端判断登录态并渲染「需要开启两步验证」的引导。
///
/// 改密（`/me/password*`）经 `must_reset_allowed` 放行：它需要旧密码，不扩大
/// 攻击面；且它是另一个闸门的唯一出口，挡下即死锁。
///
/// `disable` 故意不在清单里：受限态下 2FA 本来就没开，没有可关的东西；
/// 将来若出现别的受限原因，也不该让受限会话具备「移除第二因素」的能力。
pub(super) fn twofa_self_rescue_allowed(path: &str) -> bool {
    must_reset_allowed(path)
        || matches!(
            path,
            "/api/v1/me/2fa/setup"
                | "/api/v1/me/2fa/enable"
                | "/api/v1/me/overview"
        )
}

#[cfg(test)]
mod tests {
    use super::{must_reset_allowed, twofa_self_rescue_allowed};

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

    /// 强制改密的清单：改密本体、登出、自身信息。
    /// （`starts_with` 是既有口径，`/me/password*` 整个前缀都放行。）
    #[test]
    fn must_reset_paths() {
        for p in [
            "/api/v1/me/password/change",
            "/api/v1/auth/logout",
            "/api/v1/me",
        ] {
            assert!(must_reset_allowed(p), "{p} 应放行");
        }
        for p in [
            "/api/v1/me/pass",
            "/api/v1/me/passkey/begin",
            "/api/v1/torrents",
        ] {
            assert!(!must_reset_allowed(p), "{p} 应挡下");
        }
    }

    /// 回归：两个闸门同时成立（空库首启的 root、被重置密码的高危账号）时，
    /// 改密这条路必须可走，否则两道自救闸门互相排斥成死锁。
    #[test]
    fn no_deadlock_when_both_gates_apply() {
        for p in [
            "/api/v1/me/password/change",
            "/api/v1/auth/logout",
            "/api/v1/me",
        ] {
            assert!(
                must_reset_allowed(p) && twofa_self_rescue_allowed(p),
                "{p}"
            );
        }
    }

    /// 受限清单 ⊇ 强制改密清单（任何路径都不会出现「过了改密闸门却被受限闸门挡回」）。
    #[test]
    fn restricted_superset_of_must_reset() {
        for p in [
            "/api/v1/me/password/change",
            "/api/v1/me/password",
            "/api/v1/auth/logout",
            "/api/v1/me",
            "/api/v1/me/overview",
            "/api/v1/admin/settings",
        ] {
            if must_reset_allowed(p) {
                assert!(
                    twofa_self_rescue_allowed(p),
                    "{p} 在改密清单里却不在受限清单里"
                );
            }
        }
    }

    /// 移除第二因素、管理写口、以及长得像放行路径的前缀都挡下。
    #[test]
    fn everything_else_is_denied() {
        for p in [
            "/api/v1/me/2fa/disable",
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
