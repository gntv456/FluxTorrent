//! 鉴权主体与用户状态短缓存。
//!
//! 从 http/auth_infra.rs 按域拆出：`AuthUser`（require_auth 的返回值）与
//! `UserStatusCache`（每请求的 users 行查询以 5s TTL 缓存）。对外路径不变 ——
//! auth_infra.rs 里有 `pub use`，调用方仍然是 `crate::http::AuthUser`。

#[derive(Debug)]
pub struct AuthUser {
    pub id: i64,
    pub class_id: i32,
    /// 本次凭证的签发秒（撤销线语义需要：改密时以它为界作废更早的 token）
    pub iat: i64,
    /// 受限会话（安全加固 V-08）：持有高危权限但未开两步验证。为 true 时
    /// `require_auth` 只放行自救路径（见 `auth_infra/twofa_gate.rs`），
    /// 调用方无需处理。
    pub twofa_restricted: bool,
}

/// 一行用户状态。类型与列序以 repo 层的 `AuthStatusRow` 为准（单一事实来源）。
pub(super) type UserStatusRow = crate::repo::login_events::AuthStatusRow;

/// 用户状态短缓存（审计 P2）：require_auth 每请求的 users 行查询以 5s TTL 缓存。
/// TTL 权衡：封禁/降级最坏 5s 延迟生效（撤销线仍每请求直查，登出即时）；
/// 管理端封禁/降级后调用 invalidate() 主动失效可消除窗口。
#[derive(Default)]
pub struct UserStatusCache {
    inner: std::sync::RwLock<
        std::collections::HashMap<
            i64,
            (Option<UserStatusRow>, std::time::Instant),
        >,
    >,
}

impl UserStatusCache {
    const TTL: std::time::Duration = std::time::Duration::from_secs(5);
    const CAP: usize = 10_000;

    pub(super) fn get(&self, uid: i64) -> Option<Option<UserStatusRow>> {
        let g = self.inner.read().unwrap_or_else(|e| e.into_inner());
        g.get(&uid)
            .filter(|(_, at)| at.elapsed() < Self::TTL)
            .map(|(v, _)| v.clone())
    }

    pub(super) fn put(&self, uid: i64, v: Option<UserStatusRow>) {
        let mut g = self.inner.write().unwrap_or_else(|e| e.into_inner());
        if g.len() >= Self::CAP && !g.contains_key(&uid) {
            // 粗略容量保护：淘汰最旧条目（活跃站上 5s 窗口内远达不到 1 万用户）
            if let Some(oldest) =
                g.iter().min_by_key(|(_, (_, at))| *at).map(|(k, _)| *k)
            {
                g.remove(&oldest);
            }
        }
        g.insert(uid, (v, std::time::Instant::now()));
    }

    /// 管理端封禁/降级/解封后，以及两步验证开关（V-08）后调用：
    /// 立即失效该用户的缓存行。
    pub fn invalidate(&self, uid: i64) {
        self.inner
            .write()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&uid);
    }
}
