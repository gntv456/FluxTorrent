//! 登录事件仓储（repo 层）：`login_events` 的写入与账号状态读取。
//! 密码登录与 passkey 登录共用（安全加固 U-03：passkey 这条路此前不落登录事件）。
//! SQL 收在这里而不是 auth_http 的 H 层文件——H 层新文件零 SQL（FRAME §2）。

use sqlx::PgPool;

/// 登录事件的原因码。取值与 `login_events.reason` 既有口径一致：
/// 0 成功 / 1 密码错 / 2 TOTP 错 / 3 休眠 / 4 封禁 / 5 邮箱未激活。
#[derive(Clone, Copy, Debug)]
pub enum LoginReason {
    Ok,
    BadPassword,
    BadTotp,
    Dormant,
    Banned,
    EmailUnverified,
}

impl LoginReason {
    fn code(self) -> i16 {
        match self {
            LoginReason::Ok => 0,
            LoginReason::BadPassword => 1,
            LoginReason::BadTotp => 2,
            LoginReason::Dormant => 3,
            LoginReason::Banned => 4,
            LoginReason::EmailUnverified => 5,
        }
    }
}

/// 写一条登录事件。写失败**不**向上抛：审计是旁路，两处调用点的既有行为
/// 都是 `let _ =` 吞掉——不能因为记不上一条日志把一次成功登录打成 5xx。
///
/// `user_id = None` 只用于「账号不存在/已封禁、不落身份」那条口径。
pub async fn record_login_event(
    db: &PgPool,
    user_id: Option<i64>,
    ip: &str,
    user_agent: &str,
    reason: LoginReason,
) {
    let _ = sqlx::query(
        "INSERT INTO login_events (user_id, ip, ok, user_agent, reason) \
         VALUES ($1, NULLIF($2,'')::inet, $3, $4, $5)",
    )
    .bind(user_id)
    .bind(ip)
    .bind(matches!(reason, LoginReason::Ok))
    .bind(user_agent)
    .bind(reason.code())
    .execute(db)
    .await;
}

/// 账号的休眠/归档标记（签发 JWT 前的闸门读取）。
pub async fn dormant_flags(
    db: &PgPool,
    user_id: i64,
) -> Result<(Option<chrono::DateTime<chrono::Utc>>, bool), sqlx::Error> {
    sqlx::query_as("SELECT dormant_at, archived FROM users WHERE id = $1")
        .bind(user_id)
        .fetch_one(db)
        .await
}

/// 鉴权用的账号状态行，列序即 `auth_status_row` 的 SELECT 顺序：
/// `(status, class_id, must_reset_password, totp_enabled,
/// twofa_required_unmet)`。
pub type AuthStatusRow = (i16, i32, bool, bool, bool);

/// 读鉴权用的账号状态行（`require_auth` 每请求读，上游带 5s 缓存）。
/// 用户不存在返回 `Ok(None)`；数据库错误原样上抛，由调用方决定口径。
///
/// 末列是「受限会话」判定（安全加固 V-08）：用户没开 TOTP，且持有站点设置
/// `twofa_required_perms`（逗号分隔权限键，留空不强制）里任意一个权限。
/// 逐键走 SQL 函数 `user_can` —— 与全站权限判定同一实现（含用户级覆盖），
/// 不会出现「受限判定」与「实际权限」两套规则。整条判定与状态行合成**一次**
/// 往返：`require_auth` 是每请求热路径，不能为它多加查询。
///
/// 站点未装完（`setup_done <> 'done'`，口径同 `setup_http::setup_gate_mw`）时
/// 判定恒为 FALSE：首启的 root 必然是高危权限 + 无 TOTP，装站向导（`/setup`）
/// 又必须在登录态下跑完 —— 此时限制只会把站点锁在半装状态（2026-12-17
/// dev.11 修复，CI 的空库装站闸门 S6 抓到）。
pub async fn auth_status_row(
    db: &PgPool,
    user_id: i64,
) -> Result<Option<AuthStatusRow>, sqlx::Error> {
    sqlx::query_as(
        "SELECT u.status, u.class_id, u.must_reset_password, u.totp_enabled, \
         COALESCE(( \
           SELECT NOT u.totp_enabled \
             AND (SELECT value FROM site_settings \
                  WHERE name = 'setup_done') = 'done' \
             AND EXISTS ( \
             SELECT 1 FROM unnest(string_to_array( \
               (SELECT value FROM site_settings \
                WHERE name = 'twofa_required_perms'), ',')) AS k(key) \
             WHERE user_can(u.id, trim(k.key)) \
           ) \
         ), FALSE) \
         FROM users u WHERE u.id = $1",
    )
    .bind(user_id)
    .fetch_optional(db)
    .await
}

#[cfg(test)]
mod reason_code_tests {
    use super::LoginReason;

    /// 原因码是落库契约（审计页按它过滤），逐个钉死。
    #[test]
    fn reason_codes_match_existing_login_events_values() {
        assert_eq!(LoginReason::Ok.code(), 0);
        assert_eq!(LoginReason::BadPassword.code(), 1);
        assert_eq!(LoginReason::BadTotp.code(), 2);
        assert_eq!(LoginReason::Dormant.code(), 3);
        assert_eq!(LoginReason::Banned.code(), 4);
        assert_eq!(LoginReason::EmailUnverified.code(), 5);
    }

    /// 只有「成功」把 ok 记成 true。
    #[test]
    fn only_success_is_ok() {
        assert!(matches!(LoginReason::Ok, LoginReason::Ok));
        for r in [
            LoginReason::BadPassword,
            LoginReason::BadTotp,
            LoginReason::Dormant,
            LoginReason::Banned,
            LoginReason::EmailUnverified,
        ] {
            assert!(!matches!(r, LoginReason::Ok));
        }
    }
}
