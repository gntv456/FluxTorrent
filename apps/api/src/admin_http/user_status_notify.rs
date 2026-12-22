//! 状态变更通知当事人（0209 P1-9，0482 自 user_status.rs 拆出守行数门禁）：
//! 渲染统一母版邮件 + 封禁 PM/邮件必发、其余 notify 双通道 + E12 生命周期广播。

use actix_web::web;

use crate::state::AppState;

/// 状态变更 → 当事人通知与运营广播（尽力而为：查询失败静默跳过）。
pub(super) async fn notify_status_change(
    state: &web::Data<std::sync::Arc<AppState>>,
    user_id: i64,
    status: i16,
    label: &str,
    reason_txt: &str,
) {
    let target: Option<(String, Option<String>)> =
        sqlx::query_as("SELECT username, email FROM users WHERE id = $1")
            .bind(user_id)
            .fetch_optional(&state.repo.db)
            .await
            .ok()
            .flatten();
    let Some((username, email)) = target else {
        return;
    };
    // 统一母版（警示档）：封禁=朱砂、禁言/警告=琥珀、恢复=石绿。
    let ctx =
        crate::mailer::send::mail_ctx(&state.repo.db, Some(user_id)).await;
    let kind = match status {
        2 => flux_shared::mailtpl::StatusKind::Ban,
        1 => flux_shared::mailtpl::StatusKind::Mute,
        _ => flux_shared::mailtpl::StatusKind::Restore,
    };
    let subject = format!("[{}] 账号状态变更：{label}", ctx.site);
    // 自助解封令牌（0576）：仅「封禁 + 站点开了该功能 + 本人机会未用」三者
    // 同时成立才签发；明文只进这封邮件的信息块（与申诉令牌同口径：属于
    // 用户凭据，不当 CTA 暴露在预览里）。签发失败只少一条链接，不影响通知。
    let unban_link = if status == 2 {
        issue_unban_link(state, user_id, &ctx.base).await
    } else {
        None
    };
    let extra = unban_link
        .as_deref()
        .map(|u| ("自助解封（一次性，72 小时内）", u));
    let mail = flux_shared::mailtpl::account_status(
        &ctx.ctx(),
        &username,
        kind,
        label,
        reason_txt,
        extra,
        Some(&subject),
    );
    // 封禁：PM 也写（解封后可见历史）+ 邮件必发；其余：notify 双通道
    if status == 2 {
        let db = &state.repo.db;
        let _ =
            crate::mailer::site_message(db, user_id, &mail.subject, &mail.text)
                .await;
        if let Some(to) = email {
            // 0461：配置与 Reply-To 先取好，随任务带走
            let db = &state.repo.db;
            let cfg = crate::mailer::smtp_config(db).await;
            let rt = crate::mailer::send::reply_to(db).await;
            crate::mailer::send::spawn_send(cfg, to, mail.clone(), rt);
        }
    } else {
        crate::mailer::notify(&state.repo.db, user_id, email, &mail).await;
    }
    // E12 生命周期事件：状态变更广播管理侧（Discord/TG，尽力而为）
    crate::ops_webhook::broadcast_ops_spawn(
        state,
        format!("用户 {username}（#{user_id}）{label}：{reason_txt}"),
    );
}

/// 封禁邮件里的自助解封链接：{站点基址}/self-unban?token={明文}。
/// 站点基址缺失时回 None——拼不出链接就不签发（别在库里留一枚用户
/// 永远拿不到的待用令牌）。
async fn issue_unban_link(
    state: &web::Data<std::sync::Arc<AppState>>,
    uid: i64,
    base: &str,
) -> Option<String> {
    if base.is_empty() {
        return None;
    }
    let repo = &state.repo;
    if !crate::repo::self_unban::feature_on(repo).await
        || !crate::repo::self_unban::eligible(repo, uid).await
    {
        return None;
    }
    let plain = crate::repo::self_unban::issue_token(repo, uid).await.ok()?;
    Some(format!("{base}/self-unban?token={plain}"))
}

#[cfg(test)]
mod tests {
    //! 模板断言放在 api 侧跑：flux-shared 的测试构建在本机被 ring 的 C 编译
    //! 挡住（stddef.h 找不到），而 api crate 的测试构建能过、且同样依赖
    //! flux_shared::mailtpl。
    use flux_shared::mailtpl::{account_status, Ctx, Lang, StatusKind};

    fn cta_url(html: &str) -> Option<String> {
        let i = html.find("mso-padding-alt")?;
        let rest = &html[i..];
        let j = rest.find("href=\"")?;
        rest[j + 6..].split('"').next().map(str::to_string)
    }

    const BASE: &str = "https://example.test";

    fn ctx() -> Ctx<'static> {
        Ctx {
            base: BASE,
            site: "T",
            lang: Lang::ZhCn,
        }
    }

    /// 2026-12-22：封禁/禁言邮件的 CTA 必须指向真实存在的前端路由。
    /// 此前写的是 /appeal——前端只有 /appeals，被封用户点邮件里唯一的出口是 404。
    #[test]
    fn status_mail_cta_points_to_existing_routes() {
        let c = ctx();
        let cases = [
            (StatusKind::Ban, "/appeals"),
            (StatusKind::Mute, "/appeals"),
            (StatusKind::Warn, "/me"), // 警告不限功能，CTA 是「查看账号」
            (StatusKind::Restore, "/me"),
        ];
        for (kind, expect) in cases {
            let m =
                account_status(&c, "alice", kind, "x", "reason", None, None);
            let cta = cta_url(&m.html).expect("状态变更邮件应有 CTA");
            assert!(
                cta.ends_with(expect),
                "{kind:?}: CTA 应为 {expect}，实际 {cta}"
            );
            assert!(!cta.ends_with("/appeal"), "{kind:?}: /appeal 路由不存在");
        }
    }

    /// 自助解封链接（0576）走 extra 信息块：令牌是用户凭据，不进 CTA 按钮；
    /// HTML/纯文本两份都要有，CTA 保留申诉出口。
    #[test]
    fn unban_link_in_extra_row_keeps_appeal_cta() {
        let c = ctx();
        let link = format!("{BASE}/self-unban?token=unb_abc123");
        let m = account_status(
            &c,
            "alice",
            StatusKind::Ban,
            "已封禁",
            "reason",
            Some(("自助解封（一次性）", &link)),
            None,
        );
        assert!(
            m.html.contains("/self-unban?token=unb_abc123"),
            "HTML 缺链接"
        );
        assert!(m.text.contains(&link), "纯文本缺链接");
        assert!(cta_url(&m.html).unwrap().ends_with("/appeals"));
    }
}
