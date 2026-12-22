//! announce / fallback tier 组装（自 `download.rs` 拆出，2026-12-02）：
//! `build_torrent_bytes` 的种子字节装配只剩「取原文 + bencode」，tier
//! 逻辑（站点设定 / UDP / 附加 tracker 表）住这里。

use crate::errors::{DomainError, DomainResult};
use crate::state::AppState;
use actix_web::web;

/// 组装本站 announce（含本人 passkey）与 fallback tiers。
/// .torrent 下载与发布页「制种提示」共用这一份口径，防止两处拼 URL 漂移。
pub(crate) async fn announce_tiers(
    state: &AppState,
    passkey: &str,
) -> (String, Vec<String>) {
    let env_host = std::env::var("PUBLIC_TRACKER_URL")
        .unwrap_or_else(|_| "http://127.0.0.1:7070".into())
        .trim_end_matches('/')
        .to_string();
    // 审计修复（P0）：历史默认 announce_url 自带尾部 "/announce"（0034 迁移），拼接后
    // 生成 ".../announce/announce/<passkey>" 双重路径 + 错端口，真实客户端必然 404。
    // 这里剥掉尾部 /announce 双保险（迁移 0080 已同时纠正站点设定值本身）。
    let strip_announce = |v: String| -> String {
        let v = v.trim().trim_end_matches('/').to_string();
        match v.strip_suffix("/announce") {
            Some(s) => s.to_string(),
            None => v,
        }
    };
    let base_http = strip_announce(
        crate::repo::settings::read_base(&state.repo, "announce_url")
            .await
            .unwrap_or(env_host),
    );
    let announce = match crate::repo::settings::read_base(
        &state.repo,
        "https_announce_url",
    )
    .await
    {
        Some(https) if https != base_http => {
            format!("{}/announce/{}", strip_announce(https), passkey)
        }
        _ => format!("{base_http}/announce/{passkey}"),
    };
    // http 回退仅在与首选不同时下发（BEP12 单 tier：失败自动降级，不支持 TLS 的老客户端可用）
    let mut fallbacks = Vec::new();
    if !announce.starts_with(&format!("{base_http}/")) {
        fallbacks.push(format!("{base_http}/announce/{passkey}"));
    }
    // UDP tracker（BEP15）：默认不启用。私有站的计费身份靠 passkey 随 URL path 传递——
    // HTTP announce（BEP3）天然支持；UDP 包格式没有 path，标准客户端（libtorrent/
    // qBittorrent）不会附带 passkey，UDP tier 只对本站扩展约定的客户端可用。
    // NexusPHP 系站点全部走 HTTP announce，这也是私有 tracker 的行业惯例。
    // 需要时显式设 TRACKER_UDP_URL=udp://host:port 追加 tier（客户端失败后按 BEP12
    // 降级 HTTP 回退，不再默认推断给所有客户端强加一个必然失败的 UDP tier）。
    let udp_url = std::env::var("TRACKER_UDP_URL")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_default();
    if !udp_url.is_empty() {
        fallbacks.push(format!(
            "{}/{}",
            udp_url.trim_end_matches('/'),
            passkey
        ));
    }
    // 附加 tracker（多域多 tracker）：后台 Tracker URL 管理表按 priority
    // 追加 tier——多域名站每个域名各配一条，客户端按 BEP12 轮换。
    // 过滤口径：enabled=false 不发；纯内网地址（127.0.0.1/localhost）不发
    // （防误配进公网种子）；与已选地址重复（剥 /announce 后同根）跳过；
    // 地址须带 scheme（http(s):// 或 udp://），站长填裸域名时拒绝入库
    // 由管理端校验承担，这里只兜底跳过。
    {
        let extra = crate::repo::torrent::extra_trackers(&state.repo).await;
        let mut known_roots: Vec<String> = vec![
            announce.clone(),
            fallbacks.iter().cloned().collect::<Vec<_>>().join("§"),
        ];
        known_roots.retain(|s| !s.is_empty());
        let root_of = |u: &str| -> String {
            // 剥掉尾部 /announce/<passkey>，保留 scheme://host[:port] 根
            let u = u.trim().trim_end_matches('/');
            let (base, _) = u
                .rsplit_once('/')
                .map(|(b, _)| (b.to_string(), String::new()))
                .unwrap_or((u.to_string(), String::new()));
            base
        };
        let own_authority = authority_of(&announce);
        for (url, carry_key) in extra {
            let url = url.trim().trim_end_matches('/').to_string();
            if url.is_empty() {
                continue;
            }
            let lower = url.to_lowercase();
            if !(lower.starts_with("http://")
                || lower.starts_with("https://")
                || lower.starts_with("udp://"))
            {
                continue;
            }
            if lower.contains("127.0.0.1") || lower.contains("localhost") {
                continue;
            }
            // 凭据外发守卫（审计 10-07 P1-7）：旧版对每条附加 tracker 都无条件拼
            // `/{passkey}`，站长一旦把友站或公网 tracker 填进这个框，**全体用户**的
            // 32 位 passkey 就被写进下发的 .torrent 并持续外发（对方可据此归因
            // 用户在本站的全部做种行为，并能以其身份 announce）。
            // 现在只有两种情况带密钥：地址属于本站，或该条显式勾了 with_passkey。
            let ours = authority_of(&url) == own_authority;
            let full = if lower.starts_with("udp://") {
                if carry_key || ours {
                    format!("{url}/{passkey}")
                } else {
                    url.clone()
                }
            } else {
                // 允许站长填到 /announce 根或裸域名，统一剥后拼
                let base = strip_announce(url.clone());
                if carry_key || ours {
                    format!("{base}/announce/{passkey}")
                } else {
                    format!("{base}/announce")
                }
            };
            let root = root_of(&full);
            if known_roots.iter().any(|k| k.contains(&root)) {
                continue;
            }
            known_roots.push(full.clone());
            fallbacks.push(full);
        }
    }
    (announce, fallbacks)
}

/// 组装 announce 首选与 fallback tiers，随后交给 bencode 重编码。
/// info dict 不动 → info_hash 与上传时一致（M05）。
pub(super) async fn build_tiers_and_encode(
    state: &web::Data<std::sync::Arc<AppState>>,
    passkey: &str,
    raw: &[u8],
) -> DomainResult<Vec<u8>> {
    let (announce, fallbacks) = announce_tiers(state, passkey).await;
    crate::bencode::build_download_torrent(raw, &announce, &fallbacks)
        .map_err(DomainError::TorrentInvalid)
}

/// 取 URL 的 authority（host[:port]，小写、去 scheme）。
pub(crate) fn authority_of(u: &str) -> String {
    let rest = u
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_start_matches("udp://")
        .trim_start_matches("tracker://");
    let host = rest.split('/').next().unwrap_or(rest);
    host.trim_end_matches('/').to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::authority_of;

    #[test]
    fn authority_matches_whatever_path_the_operator_pasted() {
        // 站长可能填裸域名、/announce、或带 announce+passkey 的完整链
        let a = authority_of("https://tracker.example.com:7070/announce/abc");
        assert_eq!(a, "tracker.example.com:7070");
        assert_eq!(
            authority_of("https://TRACKER.example.com:7070/"),
            "tracker.example.com:7070"
        );
        assert_eq!(
            authority_of("udp://t.example.com:6969"),
            "t.example.com:6969"
        );
        assert_eq!(authority_of("https://t.example.com"), "t.example.com");
        assert_ne!(
            authority_of("https://friend-site.org/announce"),
            authority_of("https://tracker.example.com/announce/x")
        );
    }
}
