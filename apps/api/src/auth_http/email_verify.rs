//! C7-#4：注册后邮件激活通道（真实发信版）。
//!
//! 链路：注册（email_verify 模式）→ 建号（email_verified_at=NULL）→ 发验证信
//! （token 明文只在邮件，SHA3-256 落库，48h 过期）→ 未验证登录被拦（4103）
//! → GET /auth/email/verify?token=... 激活 → 登录放行。
//! 重发：POST /auth/email/resend（登录被拦也会走到这里拿 token 重发）。
//! 幂等/限流：同 user 未过期 token 只有一枚有效（重发作废旧枚）；
//! resend 按 (email, IP) 1 次/60s（P-111：显式带档，不用通用登录档）。

use actix_web::{get, post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::{require_auth, throttle_limited};
use crate::state::AppState;

type Db = web::Data<std::sync::Arc<AppState>>;

pub(super) const TOKEN_TTL_HOURS: i64 = 48;

/// 生成明文 token（64 hex）与 SHA3-256 哈希。明文只进邮件不落库。
fn mint_token() -> (String, String) {
    use rand::RngCore;
    let mut buf = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut buf);
    let plain: String = buf.iter().map(|b| format!("{b:02x}")).collect();
    let hash = sha3_256_hex(&plain);
    (plain, hash)
}

fn sha3_256_hex(s: &str) -> String {
    use sha3::{Digest, Sha3_256};
    let mut h = Sha3_256::new();
    h.update(s.as_bytes());
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

/// 站点当前是否 email_verify 模式（未验证拦截只在此时生效）。
pub(super) async fn mode_is_email_verify(db: &sqlx::PgPool) -> bool {
    sqlx::query_scalar(
        "SELECT COALESCE((SELECT value FROM site_settings \
         WHERE name = 'registration_mode'), '') = 'email_verify'",
    )
    .fetch_one(db)
    .await
    .unwrap_or(false)
}

/// 注册尾部调用：建号成功后发验证信（email_verify 模式才走）。
/// 发信失败不回滚账号（用户可用 resend 补发）——降级为日志。
pub(super) async fn send_verification(
    state: &Db,
    user_id: i64,
    email: &str,
    username: &str,
) {
    if let Err(e) =
        send_verification_inner(state, user_id, email, username).await
    {
        tracing::warn!(user_id, error = %e, "验证信发送失败（可 resend 补发）");
    }
}

async fn send_verification_inner(
    state: &Db,
    user_id: i64,
    email: &str,
    username: &str,
) -> anyhow::Result<()> {
    let (plain, hash) = mint_token();
    // 旧未过期枚全部作废（同 user 同刻只有一枚有效）
    sqlx::query(
        "UPDATE email_verifications SET expires_at = now() - interval '1s' \
         WHERE user_id = $1 AND verified_at IS NULL AND expires_at > now()",
    )
    .bind(user_id)
    .execute(&state.repo.db)
    .await?;
    sqlx::query(
        "INSERT INTO email_verifications (user_id, token_hash, expires_at) \
         VALUES ($1, $2, now() + ($3::bigint * interval '1 hour'))",
    )
    .bind(user_id)
    .bind(&hash)
    .bind(TOKEN_TTL_HOURS)
    .execute(&state.repo.db)
    .await?;
    // 统一母版：链接必须是「点开就到站内落地页」的绝对地址。
    // 旧写法印的是相对 API 路径 `/auth/email/verify?token=…`——邮件
    // 客户端不会把它连成链接，站内 `/email-verify` 落地页也永远到不了。
    let ctx =
        crate::mailer::send::mail_ctx(&state.repo.db, Some(user_id)).await;
    let mail = flux_shared::mailtpl::email_verify(
        &ctx.ctx(),
        username,
        &plain,
        TOKEN_TTL_HOURS,
    );
    crate::mailer::send_mail_with(&state.repo.db, email, &mail).await
}

/// 登录拦截点（login 调用）：email_verify 模式且该用户未激活 → Some。
/// 返回 Some 时登录终止；login.rs 把带 `EMAIL_NOT_VERIFIED:` 前缀的标记
/// 转成可直接展示的中文提示（信封仍是 1002 参数校验失败——历史上写过
/// 「转 4103」，代码里从来没有那个码，注释就此对齐实现）。
///
/// P-567：拦截范围只限「模式开关之后注册的账号」。0236 迁移把当时的存量
/// 回填成已验证，但之后在 open/invite 模式下注册的账号 `email_verified_at`
/// 仍是 NULL（2026-10-22 现网 3631/3674）。旧判据只看该列 ⇒ 管理员把
/// registration_mode 一改成 email_verify，全站存量会员下一次登录就被拦，
/// 而他们中的很多人注册时站点根本没要求过验证。`site_settings.updated_at`
/// 只在值真正变化时刷新（groups.rs / site_put.rs / import 三处写口都跳过
/// 同值写），用它作为开关时刻：只有开关后新建的账号需要激活。
pub(super) async fn guard_login(
    state: &Db,
    user_id: i64,
) -> Option<DomainError> {
    if !mode_is_email_verify(&state.repo.db).await {
        return None;
    }
    let unverified: Option<String> = sqlx::query_scalar(
        "SELECT u.email FROM users u \
         WHERE u.id = $1 AND u.email_verified_at IS NULL \
           AND u.created_at > COALESCE((SELECT updated_at FROM \
         site_settings WHERE name = 'registration_mode'), \
         to_timestamp(0))",
    )
    .bind(user_id)
    .fetch_optional(&state.repo.db)
    .await
    .ok()
    .flatten();
    unverified.map(|_| {
        DomainError::Validation(format!("EMAIL_NOT_VERIFIED:{user_id}"))
    })
}

#[derive(Deserialize)]
struct VerifyQuery {
    token: String,
}

/// GET /auth/email/verify?token=...：一次性激活（幂等：重复点击同 token 提示已激活）。
#[get("/auth/email/verify")]
pub(crate) async fn email_verify(
    state: Db,
    q: crate::http::Q<VerifyQuery>,
) -> DomainResult<HttpResponse> {
    let token = q.token.trim();
    if token.len() != 64 || !token.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(DomainError::Validation("验证链接无效".into()));
    }
    let hash = sha3_256_hex(token);
    let row: Option<(i64, Option<chrono::DateTime<chrono::Utc>>)> =
        sqlx::query_as(
            "SELECT user_id, verified_at FROM email_verifications \
             WHERE token_hash = $1",
        )
        .bind(&hash)
        .fetch_optional(&state.repo.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    let Some((user_id, verified_at)) = row else {
        return Err(DomainError::Validation("验证链接无效或已被使用".into()));
    };
    if verified_at.is_some() {
        return Ok(ok(serde_json::json!({
            "verified": true, "already": true,
        })));
    }
    let updated = sqlx::query(
        "UPDATE email_verifications SET verified_at = now() \
         WHERE token_hash = $1 AND verified_at IS NULL \
         AND expires_at > now()",
    )
    .bind(&hash)
    .execute(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    if updated.rows_affected() == 0 {
        return Err(DomainError::Validation(
            "验证链接已过期，请登录后重新发送".into(),
        ));
    }
    sqlx::query("UPDATE users SET email_verified_at = now() WHERE id = $1")
        .bind(user_id)
        .execute(&state.repo.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    state
        .repo
        .audit(Some(user_id), "email_verified", Some(user_id))
        .await;
    Ok(ok(
        serde_json::json!({ "verified": true, "already": false }),
    ))
}

#[derive(Deserialize)]
struct ResendBody {
    #[serde(default)]
    email: String,
}

/// POST /auth/email/resend：未激活用户补发验证信。
/// 鉴权二选一：带 token（被拦截后的会话拿不到 token，走按邮箱限流）。
#[post("/auth/email/resend")]
pub(crate) async fn email_resend(
    state: Db,
    // V-13 起限流不再按 IP 分桶，请求本身不再被读取；保留位置以免路由签名变动。
    _req: HttpRequest,
    body: web::Json<ResendBody>,
) -> DomainResult<HttpResponse> {
    let email = body.email.trim().to_lowercase();
    if email.is_empty() || !email.contains('@') {
        return Err(DomainError::Validation("邮箱格式无效".into()));
    }
    // P-111：这一口每次成功都会**作废**该用户手上仍有效的激活链接
    // （见 send_verification_inner），所以档必须是界面承诺的 1 次/60s，
    // 而不是通用 throttle() 的登录档 5 次/分（throttle.rs:18）——按 5 次
    // 算，1 分钟内可以连杀 5 枚链接，用户自己把自己的入口关掉。
    // V-13：三把键都**只按邮箱**计数。旧键是 ev:resend:{email}:{ip}，换 IP
    // （或伪造 XFF）就换一个桶 ⇒ 知道受害者邮箱的人每分钟作废一次它的激活
    // 链接，账号永远激活不了。按邮箱限后换 IP 无效；再叠每小时 5 次、
    // 每天 10 次两档兜底——正常用户一天重发 10 次绰绰有余，而攻击者打满
    // 10 次后当天就动不了这个邮箱，用户手里最新那枚链接至少能活到次日。
    throttle_limited(&state, format!("ev:resend:{email}"), 1).await?;
    crate::http::rate_window(&state, &format!("ev:resend-h:{email}"), 5, 3600)
        .await?;
    crate::http::rate_window(
        &state,
        &format!("ev:resend-d:{email}"),
        10,
        86400,
    )
    .await?;
    // P-109 能力前置（与 P-102 forgot、P-104 register 同一口径）：站点根本发
    // 不出邮件时，旧写法照样「作废旧链接 → 铸新链接 → 回 200 sent:true」，
    // 前端如实显示「激活邮件已发出」。用户按登录页指引来自救，结果把手里
    // 唯一还可能有效的激活链接打死，换成一枚永远送不达的新链接——自救口
    // 反而比原地不动更糟。这里在碰任何令牌之前就回 503/4103。
    // 判据只反映站点配置（有邮件服务吗），不区分这个邮箱是否存在，
    // 因此不构成账号枚举的开口。
    if !crate::mailer::mail_deliverable(&state.repo.db).await {
        return Err(DomainError::MailUnconfigured);
    }
    let row: Option<(i64, String)> = sqlx::query_as(
        "SELECT id, username FROM users \
         WHERE lower(email) = $1 AND email_verified_at IS NULL",
    )
    .bind(&email)
    .fetch_optional(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let Some((uid, username)) = row else {
        // 不暴露「该邮箱是否存在」（枚举防护）——统一回成功文案
        return Ok(ok(serde_json::json!({ "sent": true })));
    };
    send_verification(&state, uid, &email, &username).await;
    Ok(ok(serde_json::json!({ "sent": true })))
}
