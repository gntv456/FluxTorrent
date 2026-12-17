//! 内容包目录的远程索引拉取（从 pack_catalog.rs 拆出，300 行门禁）。
//! 失败一律返回 None（降级为仅内置），错误细节进日志——商店永不阻塞站点。

use actix_web::web;
use std::sync::Arc;

use super::{CatalogItem, INDEX_FORMAT};
use crate::errors::{DomainError, DomainResult};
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

/// 远程包文件拉取：校验 format 后原样交给导入路径。
///
/// R3 渗透测试 R3-05（U-04 残留）：上一轮只给上面的**索引**拉取上了闸，
/// 按条目 `url` 拉**包文件**这第二步漏了——`reqwest::Client::new()` 默认
/// 跟随 10 跳重定向、也不过出网判据。索引被篡改（或换了不可信商店）时，
/// `https://外部 → 302 → http://127.0.0.1:…` 就能借 api 容器的身份摸内网 /
/// 云元数据。这里与 `remote_catalog` 同一把尺：① 过 `egress_allowed`
/// ② 禁重定向 ③ 大小边读边限——旧写法只看 `Content-Length`，对没有长度
/// 的分块响应形同虚设，`resp.json()` 会把整个响应吞进内存。
pub(super) async fn fetch_remote_pack(
    url: &str,
) -> DomainResult<serde_json::Value> {
    if url.is_empty() || !url.starts_with("https://") {
        return Err(DomainError::Validation(
            "远程包地址无效（需 https）".into(),
        ));
    }
    if let crate::domain::webhook::Egress::Deny(why) =
        crate::domain::webhook::egress_allowed(url, &[])
    {
        return Err(DomainError::Validation(vkey(
            "pack.egress_denied",
            &[("why", why)],
        )));
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| DomainError::Internal(e.into()))?;
    let fetch_err = |e: reqwest::Error| {
        DomainError::Validation(vkey(
            "pack.fetch_failed",
            &[("e", e.to_string())],
        ))
    };
    let mut resp = client
        .get(url)
        .timeout(std::time::Duration::from_secs(
            crate::http::OUTBOUND_FETCH_TIMEOUT_SECS,
        ))
        .send()
        .await
        .map_err(fetch_err)?;
    let status = resp.status();
    if !status.is_success() {
        // 3xx 走到这里：重定向已禁，去哪儿不再由上游决定
        return Err(DomainError::Validation(vkey(
            "pack.upstream_status",
            &[("status", status.as_u16().to_string())],
        )));
    }
    // R11 加固：包文件大小上限 16MiB（与适配器 wasm 上限同量级）
    let limit: u64 = 16 * 1024 * 1024;
    if resp.content_length().unwrap_or(0) > limit {
        return Err(DomainError::Validation("远程包超过 16MiB 上限".into()));
    }
    let mut body = Vec::new();
    loop {
        let chunk = resp.chunk().await.map_err(fetch_err)?;
        let Some(chunk) = chunk else { break };
        if body.len() as u64 + chunk.len() as u64 > limit {
            return Err(DomainError::Validation(
                "远程包超过 16MiB 上限".into(),
            ));
        }
        body.extend_from_slice(&chunk);
    }
    let pack: serde_json::Value =
        serde_json::from_slice(&body).map_err(|e| {
            DomainError::Validation(vkey(
                "pack.json_invalid",
                &[("e", e.to_string())],
            ))
        })?;
    if pack.get("format").and_then(|f| f.as_str())
        != Some("fluxtorrent.contentpack")
    {
        return Err(DomainError::Validation("远程包 format 不识别".into()));
    }
    Ok(pack)
}

/// 带参校验串走参数化模板（D9）：key 查 validation_templates.tsv，args
/// 响应期插值——validation_i18n_guard 的棘轮锁 `format!` 直拼。
fn vkey(key: &str, args: &[(&str, String)]) -> String {
    crate::i18n_validation::render_validation_key(
        key,
        crate::i18n::current(),
        args,
    )
}
