//! 内容包目录的远程索引拉取（从 pack_catalog.rs 拆出，300 行门禁）。
//! 失败一律返回 None（降级为仅内置），错误细节进日志——商店永不阻塞站点。

use actix_web::web;
use std::sync::Arc;

use super::{CatalogItem, INDEX_FORMAT};
use crate::state::AppState;

/// 远程索引拉取：失败返回 None（降级为仅内置），错误细节进日志
pub(super) async fn remote_catalog(
    state: &web::Data<Arc<AppState>>,
) -> Option<(Vec<CatalogItem>, String)> {
    let url: String =
        crate::repo::pack_catalog::marketplace_index_url(&state.repo.db)
            .await
            .ok()
            .flatten()?;
    // R11 加固：索引源仅允许 https（防 http 明文/内网探测面）
    if !url.starts_with("https://") {
        tracing::warn!("商店远程索引非 https，拒绝拉取（降级为仅内置）");
        return None;
    }
    // R2 渗透测试 U-04：与 ops_webhook 同一把尺——出网判据只看首跳 URL，
    // 所以要 ① 过 egress_allowed（拦内网/云元数据）② 禁重定向，否则索引源
    // 一个 302 就把请求带到判过的地址之外。reqwest 默认跟随 10 跳。
    if let crate::domain::webhook::Egress::Deny(why) =
        crate::domain::webhook::egress_allowed(&url, &[])
    {
        tracing::warn!(reason = %why, "商店远程索引出网被拒（降级为仅内置）");
        return None;
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .unwrap_or_default();
    let resp = client
        .get(&url)
        .timeout(std::time::Duration::from_secs(
            crate::http::OUTBOUND_FETCH_TIMEOUT_SECS,
        ))
        .send()
        .await
        .map_err(|e| {
            tracing::warn!(?e, "商店远程索引拉取失败（降级为仅内置）");
        })
        .ok()?;
    if !resp.status().is_success() {
        tracing::warn!(
            status = resp.status().as_u16(),
            "商店远程索引非 2xx（降级为仅内置）"
        );
        return None;
    }
    // R11 加固：索引大小上限 2MiB（原实现全量入内存，超大响应可打内存）
    if resp.content_length().unwrap_or(0) > 2 * 1024 * 1024 {
        tracing::warn!("商店远程索引超过 2MiB 上限（降级为仅内置）");
        return None;
    }
    let body: serde_json::Value = resp
        .json()
        .await
        .inspect_err(|_| {
            tracing::warn!("商店远程索引 JSON 解析失败（降级为仅内置）");
        })
        .ok()?;
    if body.get("format").and_then(|f| f.as_str()) != Some(INDEX_FORMAT) {
        tracing::warn!("商店远程索引 format 不识别（降级为仅内置）");
        return None;
    }
    let mut items = Vec::new();
    if let Some(arr) = body.get("items").and_then(|i| i.as_array()) {
        for it in arr {
            let (Some(pack_id), Some(kind), Some(name), Some(item_url)) = (
                it.get("pack_id").and_then(|v| v.as_str()),
                it.get("kind").and_then(|v| v.as_str()),
                it.get("name").and_then(|v| v.as_str()),
                it.get("url").and_then(|v| v.as_str()),
            ) else {
                continue;
            };
            // 0209 P1-11：远程目录放开全五 kind——本地导入本就支持
            // taxonomy/theme/rules/assets/embed，此前远程只放行两 kind，
            // 生态商店「四品类」承诺在远程路径只兑现一半。
            if !["taxonomy", "theme", "rules", "assets", "embed"]
                .contains(&kind)
            {
                continue;
            }
            items.push(CatalogItem {
                pack_id: pack_id.to_string(),
                kind: kind.to_string(),
                name: name.to_string(),
                description: it
                    .get("description")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string(),
                version: it
                    .get("version")
                    .and_then(|v| v.as_str())
                    .unwrap_or("1")
                    .to_string(),
                source: "remote",
                site_type: None,
                url: Some(item_url.to_string()),
            });
        }
    }
    Some((items, url))
}
