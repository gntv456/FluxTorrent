//! M17 求种/候选/字幕 + M18 课本中心 + M20 排行榜 HTTP 接口。
//! 按域拆分（300 行门禁）：求种 requests.rs、候选 offers.rs、字幕 subtitles.rs、
//! 课本/排行榜/促销 misc.rs；mount_content 留在此。
//!
//! 2026-12-18 模块化重组（批三）：求种 → `features/requests`、候选 →
//! `features/offers`。本模块只留挂载用的 `use`，裸名不变。
//! 批四：字幕 → `features/subtitles`（14 件 + 后台 2 件），同上。
//! `pub async fn subtitles_awards_build` 是 admin 补跑与 worker 共用的 crate 出口，
//! 仍留在这里，只把它指向的模块路径换到新位置。

mod misc;
mod promo;
mod top_torrents;

use crate::features::offers::http::offers::*;
use crate::features::requests::http::*;
use crate::features::subtitles::http::subtitles::*;
use crate::features::subtitles::http::subtitles_awards as awards;
use crate::features::subtitles::http::subtitles_awards::*;
use crate::features::subtitles::http::subtitles_cancel::*;
use crate::features::subtitles::http::subtitles_close::*;
use crate::features::subtitles::http::subtitles_detail::*;
use crate::features::subtitles::http::subtitles_dl::*;
use crate::features::subtitles::http::subtitles_flow::*;
use crate::features::subtitles::http::subtitles_fulfill::*;
use crate::features::subtitles::http::subtitles_govern::*;
use crate::features::subtitles::http::subtitles_list::*;
use crate::features::subtitles::http::subtitles_meta::*;
use crate::features::subtitles::http::subtitles_requests::*;
use misc::*;
use promo::*;
use top_torrents::*;

pub fn mount_content(scope: actix_web::Scope) -> actix_web::Scope {
    scope
        // M17 求种
        .service(request_create)
        .service(request_list)
        .service(request_fulfill)
        // 0417 求种加价（楼主续押/他人加价共用）
        .service(request_bid)
        // M17 候选
        .service(offer_create)
        .service(offer_list)
        .service(offer_vote)
        .service(offer_promote)
        // M17 字幕（0146 治理加固 + 元数据/评分/求字幕悬赏；全部落
        // /api/v1/subtitles 前缀下由模块网关统一拦截）
        .service(subtitle_upload)
        .service(subtitle_list)
        .service(subtitle_download)
        .service(subtitle_detail)
        .service(subtitle_patch)
        .service(subtitle_delete)
        .service(subtitle_vote)
        .service(subtitle_report)
        .service(subtitle_langs)
        .service(subtitle_request_create)
        .service(subtitle_request_list)
        .service(subtitle_request_contribute)
        // P-43：撤销 + 按入池明细退款（0146 词表 status=2 的缺失出口）
        .service(subtitle_request_cancel)
        .service(subtitle_request_fulfill)
        // 0148 字幕工作流（认领/弃单/交稿/验收/协作确认 + 评选榜）
        .service(subtitle_request_claim)
        .service(subtitle_request_abandon)
        .service(subtitle_request_deliver)
        .service(subtitle_request_accept)
        .service(subtitle_request_crew_accept)
        .service(subtitle_awards_board)
        // M18 课本
        .service(textbook_list)
        .service(textbook_link)
        // M20 排行榜
        .service(top_boards)
        .service(top_torrents)
        // 0101 用户自购置顶/限时免费
        .service(promo_plans)
        .service(promo_buy)
}

/// 模块开关读取：module_{name} = 'no' 时模块关闭（site_type_packs 只是初始快照，
/// 运行时权威在 site_settings；此前后端不设防，仅前端隐藏导航，直连 URL 仍全功能可用）。
pub(super) async fn module_disabled(db: &sqlx::PgPool, name: &str) -> bool {
    sqlx::query_scalar::<_, String>(
        "SELECT value FROM site_settings WHERE name = $1",
    )
    .bind(format!("module_{name}"))
    .fetch_optional(db)
    .await
    .ok()
    .flatten()
    .map(|v| v == "no")
    .unwrap_or(false)
}

/// 评选候选生成（admin 手动补跑与 worker 共用；build_candidates 的 crate 出口）
pub async fn subtitles_awards_build(
    db: &sqlx::PgPool,
    period: &str,
) -> anyhow::Result<usize> {
    awards::build_candidates(db, period).await
}
