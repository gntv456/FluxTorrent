//! 发布 / 下载（M04 / M05）+ 聚合组（0069）+ PTGen 元数据抓取。
//! 按域拆分（300 行门禁）：NFO/文本助手与 PTGen 在 ptgen.rs，发种 upload 在
//! upload.rs，聚合组在 group.rs，.torrent 生成下载在 download.rs。
//! 路由注册沿用 http.rs 的 crate::publish_http::fn 引用（glob re-export）。

pub(crate) mod attachment;
mod auto_meta;
mod collections;
mod descr_image;
mod douban_client;
mod download;
// announce / fallback tier 组装（自 download.rs 拆出，2026-12-02 行数门禁）
mod download_tiers;
mod group;
mod ptgen;
mod ptgen_html;
// TMDB 第五源直连适配（0358）：fetch_meta 按 host 分流到这里
mod ptgen_tmdb;
// TMDB v3 客户端（PT-Gen 抓取与作品元数据缓存共用）
mod tmdb_client;
// 作品条目缓存（TMDB details 拉一次存 work_meta，作品页零外呼）
mod source_stamp;
// 发布页「制种提示」：本人 Tracker announce（与 .torrent 下载同口径）
mod tracker_info;
mod upload;
mod work_backfill;
mod work_meta;
// 发种前置校验（0288）：把「报错时种子已入库」的校验全部提到 INSERT 之前
mod upload_body;
mod upload_fields;
// 外部条目 ID 归一化（IMDb/TMDB/豆瓣）：作品聚合归堆的唯一口径
mod upload_ids;
/// 编辑口（torrent_http/manage.rs）复用豆瓣/TMDB 归一：与发种同一把提取器，
/// 「填了就必须解析得出」的校验口径不漂移
pub(crate) mod upload_ids_pub {
    // 常量在 upload_ids 里是 pub(super)（模块私有口径），这里以 pub(crate)
    // 常量别名桥接（直接 use 会因可见性不足 E0364）
    pub(crate) const TMDB_HINT: &str = super::upload_ids::TMDB_HINT;
    pub(crate) const DOUBAN_HINT: &str = super::upload_ids::DOUBAN_HINT;
    pub(crate) use super::upload_ids::{extract_douban_pub, extract_tmdb_pub};
}
// 种子工件（0323 game/software）：校验和清单/更新日志的 part 通道与落库
mod upload_artifacts;
// 抓轨日志闸门与落库（0312）
mod upload_logcheck;
mod upload_precheck;
/// 定价闸门（P-3）：torrent_http/manage.rs 改价口与发种口共用同一判据
pub(crate) mod upload_precheck_pub {
    pub(crate) use super::upload_precheck::{price_gate, PriceGate};
}
// 同内容重复发布处置（0541 出厂档 block；自 precheck 拆出行数门）
mod upload_dup_policy;
pub(crate) mod upload_dup_policy_pub {
    pub(crate) use super::upload_dup_policy::{dup_policy, DupVerdict};
}
// 0355 信用分免审（第五条）：阈值读取与口径锁定单测
mod upload_credits;
// 墓碑复活（0288）：同作者删除后重发同一 .torrent 走 UPDATE 复用原 id
mod upload_files_promo;
mod upload_revive;
mod upload_suggest;
// 多维属性解析/写入（B2 六类型）：编辑口与批量口也要调，故公开
pub(crate) mod upload_sections;

/// 详情聚合的工件清单（0323）：aggregate.rs 跨模块调用面
pub(crate) async fn list_artifacts_for_detail(
    db: &sqlx::PgPool,
    torrent_id: i64,
) -> Vec<serde_json::Value> {
    upload_artifacts::list_for_detail(db, torrent_id).await
}

/// 详情聚合的更新链（0323）
pub(crate) async fn list_artifact_children(
    db: &sqlx::PgPool,
    parent_id: i64,
) -> Vec<serde_json::Value> {
    upload_artifacts::children_of(db, parent_id).await
}

pub use auto_meta::*;
pub use collections::*;
pub use download::*;
pub use group::*;
pub use ptgen::*;
pub use tracker_info::*;
pub use upload::*;
pub use work_backfill::*;
