//! me 基础面（M01）：perms/me/logins/passkey 轮换/改密码。
//! 从 auth_http.rs 按域拆出。

use actix_web::{get, web, HttpRequest, Responder};

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

/// 我的权限清单（前端 admin Tab 渲染过滤用；批量取回避免 N 次 round-trip）
#[get("/me/perms")]
pub async fn me_perms(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    let keys =
        crate::authz::user_perm_keys(&state.repo.db, auth.class_id, auth.id)
            .await;
    let roles = crate::authz::user_role_keys(&state.repo.db, auth.id).await;
    Ok(ok(serde_json::json!({ "perms": keys, "roles": roles })))
}

#[get("/me")]
pub async fn me(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    let user = state
        .repo
        .find_user_by_id(auth.id)
        .await?
        .ok_or(DomainError::Unauthorized)?;
    // 个人主页口径（旧站 getusertorrentlist / my_data_stats）：传输量 + 分享率 + 做种/下载计数
    // P-439：角标必须等于「点进收藏夹看到的条数」——与列表同用可见性口径
    let vis =
        crate::torrents::visibility_sql(Some((auth.id, auth.class_id >= 90)));
    let sql = format!(
        r#"
        SELECT u.uploaded, u.downloaded,
               (SELECT count(*) FROM snatches s WHERE s.user_id = u.id AND s.seeding) AS seeding,
               (SELECT count(*) FROM snatches s WHERE s.user_id = u.id AND s.leeching) AS leeching,
               (SELECT count(*) FROM torrents t WHERE t.owner_id = u.id AND t.approval_status = 1) AS uploads,
               (SELECT count(*) FROM bookmarks b
                JOIN torrents t ON t.id = b.torrent_id
                WHERE b.user_id = u.id AND {vis}) AS bookmarks,
               c.name AS class_name
        FROM users u LEFT JOIN user_classes c ON c.id = u.class_id
        WHERE u.id = $1
        "#
    );
    let row: Option<(i64, i64, i64, i64, i64, i64, Option<String>)> =
        sqlx::query_as(&sql)
            .bind(auth.id)
            .fetch_optional(&state.repo.db)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
    let (
        uploaded,
        downloaded,
        seeding,
        leeching,
        uploads,
        bookmarks,
        class_name,
    ) = row.unwrap_or((0, 0, 0, 0, 0, 0, None));
    // 头像 + 头像框（userbar/个人主页展示）+ 佩戴勋章（用户名角标）一并回传；
    // css 现查现回（avatar_frames 行少且小，没必要常驻缓存）
    let deco: Option<(Option<String>, Option<i32>, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT u.avatar_url, f.id AS avatar_frame_id, f.css AS frame_css, f.image_url AS frame_image \
         FROM users u LEFT JOIN worn_avatar_frames f ON f.user_id = u.id WHERE u.id = $1",
    )
    .bind(auth.id)
    .fetch_optional(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let (avatar_url, frame_id, frame_css, frame_image) =
        deco.unwrap_or((None, None, None, None));
    // 佩戴勋章（与个人主页 worn_medals 同口径，userbar 用户名后角标；
    // 上限 0204 起跟随 site_settings.medals_max_worn，缺省 3）
    let max_worn =
        crate::community_http::medal::medals_max_worn(&state.repo.db).await;
    let worn_medals: Vec<(String, Option<String>)> = sqlx::query_as(
        "SELECT m.name, m.asset_ref FROM user_medals um JOIN medals m ON m.id = um.medal_id \
         WHERE um.user_id = $1 AND um.wearing AND (um.expires_at IS NULL OR um.expires_at > now()) \
         ORDER BY m.id LIMIT $2",
    )
    .bind(auth.id)
    .bind(max_worn)
    .fetch_all(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    // 未读站内信数（userbar 邮箱图标角标）。口径必须与 /me/overview 那一条
    // 完全一致：`unread + location=1 + folder IS NULL`（P-31 实测：把 3 封
    // 未读信移进自建文件夹后，本端点仍报 56、通知中心报 53——同一个用户在
    // 同一屏上看到两个「未读数」）。选「主收件箱」这一侧而不是「所有
    // 收件夹」，是因为角标点开就是主收件箱：数字必须等于点进去看到的条数。
    let unread: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM messages WHERE receiver_id = $1 AND \
         unread = true AND location = 1 AND folder IS NULL \
         AND (sender_id IS DISTINCT FROM receiver_id \
              OR kind IS NOT NULL)",
    )
    .bind(auth.id)
    .fetch_one(&state.repo.db)
    .await
    .unwrap_or(0);
    // 在线判定（个人主页 15 分钟口径）依赖 users.last_seen_at，此前全站无写入点
    // （仅 snatches 侧有），API 活跃即视为在线；写失败不影响本请求
    let _ = sqlx::query("UPDATE users SET last_seen_at = now() WHERE id = $1")
        .bind(auth.id)
        .execute(&state.repo.db)
        .await;
    Ok(ok(serde_json::json!({
        "id": user.id, "username": user.username, "class_id": user.class_id,
        "must_reset_password": user.must_reset_password,
        // V-08 受限会话：持有高危权限但未开两步验证。前端据此把用户引导到
        // 安全设置页（与 must_reset_password 的引导同一套路）。
        "twofa_restricted": auth.twofa_restricted,
        "uploaded": uploaded, "downloaded": downloaded,
        "seeding": seeding, "leeching": leeching,
        "uploads": uploads, "bookmarks": bookmarks,
        "class_name": class_name,
        "avatar_url": avatar_url,
        "avatar_frame_id": frame_id,
        "avatar_frame_css": frame_css,
        "avatar_frame_image": frame_image,
        "worn_medals": worn_medals
            .into_iter()
            .map(|(name, asset_ref)| serde_json::json!({ "name": name, "asset_ref": asset_ref }))
            .collect::<Vec<_>>(),
        "unread_messages": unread,
    })))
}
