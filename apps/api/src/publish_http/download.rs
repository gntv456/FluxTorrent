//! 下载（M05）：GET /torrents/{id}/download 动态生成 .torrent。
//! 从 publish_http.rs 按域拆出。

use actix_web::{get, post, web, HttpRequest, HttpResponse};
use std::collections::HashMap;

use crate::errors::{DomainError, DomainResult};
use crate::http::{require_auth, throttle_limited};
use crate::state::AppState;
use crate::torrents;

#[get("/torrents/{id}/download")]
pub async fn download(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    path: web::Path<i64>,
    q: crate::http::Q<HashMap<String, String>>,
) -> DomainResult<HttpResponse> {
    use actix_web::body::BoxBody;

    let auth = require_auth(&req, &state).await?;
    // P2（2026-10-06 安全审计）：下载是「动态 bencode 重编码 + 扣费事务 +
    // 读原始种子文件」的高成本路径，登录用户可循环打——加 20 次/分钟
    // per-user 限流（正常使用远够：浏览器单次点击 1 次，RSS 走独立
    // passkey 通道不受影响）。
    // P-61：以前这 20 只存在于注释里，实际是登录档 5 次/分——批量收种的
    // 第 6 次点击就 429。现在显式传 20。
    throttle_limited(&state, format!("dl:{}", auth.id), 20).await?;
    let torrent_id = path.into_inner();
    // 资格闸门在生成与扣费前都检查，停权账号不能得到文件或扣费记录。
    torrents::ensure_downloadable(&state.repo.db, auth.id).await?;
    // 价格确认值在扣费事务中再次核对，防止预览后改价。
    let expected = q
        .get("expected_price")
        .map(|v| {
            v.parse::<i64>()
                .map_err(|_| DomainError::Validation("下载价格确认无效".into()))
        })
        .transpose()?;
    let body = build_torrent_bytes(&state, auth.id, torrent_id).await?;
    // 先确认文件可生成，再扣费；原始档缺失时不能留下已购流水。
    torrents::charge_for_download(
        &state.repo.db,
        auth.id,
        torrent_id,
        expected,
    )
    .await?;
    record_delivered(&state, auth.id, torrent_id).await;
    // P-299：存盘名。批量口早就是 `{种名}-{id}.torrent`，单击口此前
    // 只带 Content-Type，浏览器按 URL 末段落盘成 `download`。
    let name =
        crate::repo::torrent::torrent_name(&state.repo, torrent_id).await;
    let label = format!(
        "{}-{torrent_id}.torrent",
        crate::archive::safe_name(name.as_deref().unwrap_or("torrent"))
    );
    let mut resp = HttpResponse::with_body(
        actix_web::http::StatusCode::OK,
        BoxBody::new(body),
    );
    resp.headers_mut().insert(
        actix_web::http::header::CONTENT_TYPE,
        actix_web::http::header::HeaderValue::from_static(
            "application/x-bittorrent",
        ),
    );
    if let Ok(v) = actix_web::http::header::HeaderValue::from_str(
        &super::attachment::content_disposition(&label),
    ) {
        resp.headers_mut()
            .insert(actix_web::http::header::CONTENT_DISPOSITION, v);
    }
    // 响应体内嵌本人 announce（含 passkey）：与 download.php / 凭证下载
    // 同一口径禁缓存（P-163 —— 同一份字节，另两路口都带，唯独网页口漏了）
    Ok(crate::openapi_http::no_store(resp))
}

/// C1（同类站对标 2026-10-16）：会话口签发临时下载直链——网页列表
/// 「复制下载直链」入口。compat 层 `POST /downloads/keys` 只认
/// `Authorization: Token fxo_…`（第三方开放 API），浏览器会话（Bearer JWT +
/// HttpOnly cookie）调不通；这里按 `require_auth` 会话口径复用同一签发内核
/// （`issue_download_key`：过审存在性 + 资格/付费三道闸），限流也与 compat
/// 签发口共键同档（10 次/分钟，fail-close）。
#[utoipa::path(
    post,
    path = "/api/v1/torrents/{id}/download-link",
    tag = "种子",
    description = "会话口签发 30 分钟临时下载直链（列表「复制下载直链」用；\
与开放 API 的 POST /downloads/keys 同一签发内核与闸门）。",
    params(("id" = i64, Path, description = "种子 id")),
    responses(
        (status = 200, description = "DownloadKey：key + download_url"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 403, description = "下载闸门拒绝（停下载/挂起/付费未购）"),
        (status = 404, description = "种子不存在或未过审（code 1004）"),
        (status = 429, description = "签发限流 10 次/分钟（code 1015）"),
    )
)]
#[post("/torrents/{id}/download-link")]
pub async fn download_link(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    path: web::Path<i64>,
) -> DomainResult<HttpResponse> {
    const TTL: i64 =
        crate::compat_http::download_keys::DOWNLOAD_KEY_TTL_MINUTES;
    let auth = require_auth(&req, &state).await?;
    crate::http::rate_window(
        &state,
        &format!("dlkey:issue:{}", auth.id),
        10,
        60,
    )
    .await?;
    let torrent_id = path.into_inner();
    let (plain, expires) =
        crate::compat_http::download_keys::issue_download_key(
            &state, auth.id, torrent_id,
        )
        .await?;
    // 响应含凭证明文：禁缓存（与 compat 层同口径）。hint 与实现同义
    // （0417 F3：窗口内可复用，非一次性——此前「仅显示一次」误导泄露处置）。
    Ok(crate::openapi_http::no_store(crate::dto::ok(
        serde_json::json!({
            "key": plain,
            "expires_at": expires,
            "ttl_minutes": TTL,
            "download_url":
                format!("/api/v1/downloads/{torrent_id}?token={plain}"),
            "hint": "凭证 30 分钟内可重复使用，与你的账号绑定；如泄露请立即吊销",
        }),
    )))
}

/// 构建给指定用户的 .torrent 字节（注入本站 announce + passkey + private=1）。
/// 网页下载 / NP 兼容下载（compat_http）/ 临时凭证下载共用；鉴权与下载闸门由调用方先行完成。
/// announce 地址来源：站点设定 announce_url / https_announce_url 优先（设定页可改），
/// PUBLIC_TRACKER_URL 环境变量兜底。配置了 https 时首选加密汇报，http 作 BEP12 回退。
pub async fn build_torrent_bytes(
    state: &web::Data<std::sync::Arc<AppState>>,
    user_id: i64,
    torrent_id: i64,
) -> DomainResult<Vec<u8>> {
    let raw = crate::repo::torrent::raw_torrent_file(&state.repo, torrent_id)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    // 审核中种子对发种人本人放行（论坛11 #169）：tracker 白名单口本就允许
    // 待审种 announce，网页下载口却 404「资源不存在」——发种后无法下载
    // 做种。仅本人 + 待审；扣费/资格闸在上游已过，不涉及他人可见性。
    let raw = match raw {
        Some(r) => Some(r),
        None => {
            let ie = |e: sqlx::Error| DomainError::Internal(e.into());
            crate::repo::torrent::own_pending_raw(
                &state.repo,
                torrent_id,
                user_id,
            )
            .await
            .map_err(ie)?
        }
    };
    let Some(raw) = raw else {
        // 区分两种 404（评审 P1-4）：种子行不在 = 真不存在；行在但 torrent_files
        // 原文丢失 = 站点数据异常——统一报「资源不存在」会让用户误以为被封权，
        // 详情页一切正常却下载 404 的场景必须给出可行动的提示。
        let exists =
            crate::repo::torrent::torrent_exists(&state.repo, torrent_id).await;
        if exists {
            return Err(DomainError::Validation(
                "种子文件缺失（原始 .torrent 未存档），请联系管理组补档".into(),
            ));
        }
        return Err(DomainError::NotFound(torrent_id));
    };
    let user = state
        .repo
        .find_user_by_id(user_id)
        .await?
        .ok_or(DomainError::Unauthorized)?;
    // 下载闸门：判据只有一份（`torrents::ensure_downloadable`）——被停下载/
    // 挂起账号不应还能提前拿到 .torrent 文件。三条下载路都在扣费**之前**
    // 调它，这里再兜一次：将来若有新调用方漏判，最坏是拒单变晚，不是放行。
    crate::torrents::ensure_downloadable(&state.repo.db, user_id).await?;
    super::download_tiers::build_tiers_and_encode(state, &user.passkey, &raw)
        .await
}

/// 仅在文件生成与结算均成功后记下载，避免余额不足也出现在已下载列表。
pub async fn record_delivered(state: &AppState, user_id: i64, torrent_id: i64) {
    // 2026-12-09：补一笔「下载占位」抓取记录（否则详情页「下载记录」与
    // 「我的 → 已下载」在客户端连上 tracker 之前一直是空的）。语义、幂等与
    // 「失败不拦下载」的理由见 `repo::torrent::record_download_placeholder`。
    if let Err(e) = crate::repo::torrent::record_download_placeholder(
        &state.repo,
        user_id,
        torrent_id,
    )
    .await
    {
        tracing::warn!(
            ?e,
            user_id,
            torrent_id,
            "下载占位抓取记录写入失败（不拦下载）"
        );
    }
}
