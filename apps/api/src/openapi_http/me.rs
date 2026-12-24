//! 开放 API：本人账号态只读（0268）。
//!
//! 补「用户侧数据」缺口：此前 Token 只能拿到账号汇总（uploaded/downloaded），
//! H&R 违约与站内信对外一个都没有 —— 移动壳（pt_mate 类）只能去爬 HTML。
//! 全部只读、只暴露 Token 主人自己的数据（uid 一律来自 Token，不收路径参数）。

use actix_web::{get, web, HttpRequest, HttpResponse};

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::state::AppState;

use super::paging::{count_with, has_more, page_params};
use super::{require_scope, require_token, with_rl, SCOPE_READ};

/// 单次返回上限
pub(super) const MAX_ROWS: i64 = 100;

/// 「主收件箱未读」的唯一谓词（列别名固定为 `m`）。/open/me/overview 的
/// unread_messages 与 /open/me/messages?unread=1 必须同口径 ——
/// 2026-12-24 线上实测两处各写一套时：概览 22、列表 140，差的 118 封
/// 全是已删的（location=0）。排除自发自收的私信、保留通知。
pub(super) const UNREAD_PRED: &str = "m.unread AND m.location = 1 \
     AND m.folder IS NULL \
     AND (m.sender_id IS DISTINCT FROM m.receiver_id \
          OR m.kind IS NOT NULL)";

/// GET /open/me/overview —— 一张面板聚合（自动化工具轮询这一条就够）。
#[utoipa::path(
    get,
    path = "/api/v1/open/me/overview",
    tag = "我的数据",
    description = "我的面板聚合：上传量/做种/未读/H&R 一条拿齐；\
自动化工具轮询这条即可感知账号变化。",
    responses(
        (status = 200, description = "细项见 /open/me/seeding|history|hr|messages"),
        (status = 401, description = "Token 无效/已撤销/未传（code 2001）"),
        (status = 403, description = "缺所需 scope（code 2003）"),
        (status = 429, description = "限流（code 1015），带 Retry-After: 60"),
    )
)]
#[get("/open/me/overview")]
pub(super) async fn me_overview(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<HttpResponse> {
    let tk = require_token(&req, &state).await?;
    require_scope(&tk, SCOPE_READ)?;
    let uid = tk.uid;
    // 注意 class_id 是 i32，其余为 bigint —— 元组类型必须逐位对齐，否则 sqlx 报 500
    let sql = format!(
        "SELECT u.uploaded, u.downloaded, COALESCE(u.spark_balance,0), \
         (SELECT count(*) FROM snatches s WHERE s.user_id=u.id AND s.seeding), \
         (SELECT count(*) FROM snatches s WHERE s.user_id=u.id AND s.leeching), \
         (SELECT count(*) FROM messages m WHERE m.receiver_id=u.id AND {}), \
         (SELECT count(*) FROM hr_violations h WHERE h.user_id=u.id \
             AND h.resolved_at IS NULL), \
         u.class_id \
         FROM users u WHERE u.id = $1 AND u.status < 2",
        UNREAD_PRED
    );
    let row: Option<(i64, i64, i64, i64, i64, i64, i64, i32)> =
        sqlx::query_as(&sql)
            .bind(uid)
            .fetch_optional(&state.repo.db)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
    let Some((up, down, bonus, seeding, leeching, unread, hr_open, class_id)) =
        row
    else {
        return Err(DomainError::Unauthorized);
    };
    let ratio = if down > 0 {
        (up as f64 / down as f64 * 10000.0).round() / 10000.0
    } else {
        0.0
    };
    Ok(with_rl(
        ok(serde_json::json!({
            "uploaded": up,
            "downloaded": down,
            "ratio": ratio,
            "bonus": bonus,
            "seeding": seeding,
            "leeching": leeching,
            "unread_messages": unread,
            "hr_open": hr_open,
            "class_id": class_id,
            "hint": "细项见 /open/me/seeding | /open/me/history | /open/me/hr | /open/me/messages",
        })),
        &tk,
    ))
}

/// GET /open/me/hr?status=open —— H&R 违约清单（open=未解决，all=全部）。
#[utoipa::path(
    get,
    path = "/api/v1/open/me/hr",
    tag = "我的数据",
    description = "H&R 违约清单（open=未解决，all=全部），含 shortfall_seconds。",
    params(
        ("status" = String, Query, description = "open（默认）/ all"),
        ("limit" = String, Query, description = "1-100，默认 50"),
        ("offset" = String, Query, description = "跳过前 N 行，默认 0"),
    ),
    responses(
        (status = 200, description = "items + count"),
        (status = 401, description = "Token 无效/已撤销/未传（code 2001）"),
        (status = 403, description = "缺所需 scope（code 2003）"),
        (status = 429, description = "限流（code 1015），带 Retry-After: 60"),
    )
)]
#[get("/open/me/hr")]
pub(super) async fn me_hr(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    q: crate::http::Q<std::collections::HashMap<String, String>>,
) -> DomainResult<HttpResponse> {
    let tk = require_token(&req, &state).await?;
    require_scope(&tk, SCOPE_READ)?;
    let status = q.get("status").map(String::as_str).unwrap_or("open");
    if !matches!(status, "open" | "all") {
        return Err(DomainError::Validation("status 只认 open / all".into()));
    }
    let (limit, offset) = page_params(&q);
    let cond = if status == "open" {
        " AND h.resolved_at IS NULL"
    } else {
        ""
    };
    // 列表与计数共用同一个 FROM/WHERE 片段（P-451：total 必须是「能翻出来
    // 的那些行」的总数，不是另一套谓词数出来的）
    let fw = format!(
        "hr_violations h JOIN torrents t ON t.id = h.torrent_id \
         WHERE h.user_id = $1{}",
        cond
    );
    let sql = format!(
        "SELECT h.torrent_id, t.name, h.seeded_seconds, h.required_seconds, \
         EXTRACT(EPOCH FROM h.detected_at)::bigint, \
         EXTRACT(EPOCH FROM h.resolved_at)::bigint \
         FROM {} ORDER BY h.id DESC LIMIT $2 OFFSET $3",
        fw
    );
    let rows: Vec<(i64, String, i32, i32, i64, Option<i64>)> =
        sqlx::query_as(&sql)
            .bind(tk.uid)
            .bind(limit)
            .bind(offset)
            .fetch_all(&state.repo.db)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
    let total = count_with(&state, tk.uid, &fw).await?;
    let items: Vec<_> = rows
        .into_iter()
        .map(|(tid, name, seeded, need, det, res)| {
            serde_json::json!({
                "torrent_id": tid,
                "name": name,
                "seeded_seconds": seeded,
                "required_seconds": need,
                "shortfall_seconds": (need - seeded).max(0),
                "detected_at": det,
                "resolved_at": res,
                "open": res.is_none(),
            })
        })
        .collect();
    let got = items.len() as i64;
    Ok(with_rl(
        ok(serde_json::json!({
            "items": items,
            // count = 本次返回条数（与同族 /open/announces 同口径）；
            // 总数看 total，还有没有下一页看 has_more（P-451）
            "count": got,
            "total": total,
            "offset": offset,
            "limit": limit,
            "has_more": has_more(offset, got, total),
        })),
        &tk,
    ))
}

/// GET /open/me/messages?unread=1&limit=50 —— 站内信（本人）。
#[utoipa::path(
    get,
    path = "/api/v1/open/me/messages",
    tag = "我的数据",
    description = "站内信（本人）。",
    params(
        ("unread" = String, Query, description = "1 = 仅未读"),
        ("limit" = String, Query, description = "1-100，默认 50"),
        ("offset" = String, Query, description = "跳过前 N 行，默认 0"),
    ),
    responses(
        (status = 200, description = "items + count"),
        (status = 401, description = "Token 无效/已撤销/未传（code 2001）"),
        (status = 403, description = "缺所需 scope（code 2003）"),
        (status = 429, description = "限流（code 1015），带 Retry-After: 60"),
    )
)]
#[get("/open/me/messages")]
pub(super) async fn me_messages(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    q: crate::http::Q<std::collections::HashMap<String, String>>,
) -> DomainResult<HttpResponse> {
    let tk = require_token(&req, &state).await?;
    require_scope(&tk, SCOPE_READ)?;
    let unread_only = matches!(
        q.get("unread").map(String::as_str),
        Some("1") | Some("true")
    );
    let (limit, offset) = page_params(&q);
    // 未读 = 主收件箱未读，与 /open/me/overview 的 unread_messages 同一个谓词
    // （UNREAD_PRED）。只看 unread 列不够：已删（location=0）和自定义文件夹
    // 里的信也是 unread=true，会被列进「未读」却永远不会消失。
    let cond = if unread_only {
        format!(" AND {UNREAD_PRED}")
    } else {
        String::new()
    };
    let fw = format!(
        "messages m LEFT JOIN users su ON su.id = m.sender_id \
                      WHERE m.receiver_id = $1{}",
        cond
    );
    let sql = format!(
        "SELECT m.id, COALESCE(su.username, '系统'), m.subject, m.body, \
         EXTRACT(EPOCH FROM m.created_at)::bigint, \
         EXTRACT(EPOCH FROM m.read_at)::bigint, m.unread \
         FROM {} ORDER BY m.id DESC LIMIT $2 OFFSET $3",
        fw
    );
    // 末列 m.unread 是「是否未读」的唯一判据；read_at 只作展示用的时间
    // （生产上有 unread=true 但 read_at 已写的行，两者不等价）。
    let rows: Vec<(i64, String, String, String, i64, Option<i64>, bool)> =
        sqlx::query_as(&sql)
            .bind(tk.uid)
            .bind(limit)
            .bind(offset)
            .fetch_all(&state.repo.db)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
    let total = count_with(&state, tk.uid, &fw).await?;
    let items: Vec<_> = rows
        .into_iter()
        .map(|(id, from, subject, body, at, read_at, unread)| {
            serde_json::json!({
                "id": id, "from": from, "subject": subject, "body": body,
                "created_at": at, "read_at": read_at, "unread": unread,
            })
        })
        .collect();
    let got = items.len() as i64;
    Ok(with_rl(
        ok(serde_json::json!({
            "items": items,
            // count = 本次返回条数（与同族 /open/announces 同口径）；
            // 总数看 total，还有没有下一页看 has_more（P-451）
            "count": got,
            "total": total,
            "offset": offset,
            "limit": limit,
            "has_more": has_more(offset, got, total),
        })),
        &tk,
    ))
}

#[cfg(test)]
mod tests {
    use super::UNREAD_PRED;

    /// 谓词的四个要件缺一不可。2026-12-24 线上实测：只留 `m.unread` 时
    /// /open/me/messages?unread=1 把 118 封已删的信当未读返回，
    /// 与 /open/me/overview 的 22 对不上。
    #[test]
    fn unread_pred_has_all_four_parts() {
        let p = UNREAD_PRED;
        assert!(p.contains("m.unread"), "须看 unread 列");
        assert!(p.contains("m.location = 1"), "须排除已删（location=0）");
        assert!(p.contains("m.folder IS NULL"), "须排除自定义文件夹里的信");
        assert!(
            p.contains("m.sender_id IS DISTINCT FROM m.receiver_id"),
            "须排除自发自收的私信"
        );
        assert!(
            p.contains("OR m.kind IS NOT NULL"),
            "须保留通知（含自发自收的系统通知）"
        );
    }

    /// read_at 不是未读判据：生产上有 unread=true 但 read_at 已写的行
    #[test]
    fn unread_pred_never_uses_read_at() {
        assert!(!UNREAD_PRED.contains("read_at"));
    }
}
