//! 海报代理的单测（从 works_poster_proxy.rs 拆出，300 行门禁）。

use super::*;

#[test]
fn host_whitelist() {
    let ok1: reqwest::Url = "https://img3.doubanio.com/a.jpg".parse().unwrap();
    let ok2: reqwest::Url =
        "https://image.tmdb.org/t/p/w500/x.jpg".parse().unwrap();
    let bad1: reqwest::Url = "https://evil.com/a.jpg".parse().unwrap();
    let bad2: reqwest::Url =
        "https://img3.doubanio.com.evil.com/a.jpg".parse().unwrap();
    assert!(host_allowed(&ok1) && host_allowed(&ok2));
    assert!(!host_allowed(&bad1));
    assert!(!host_allowed(&bad2), "后缀匹配须锚定 host 末尾");
}

/// N-01：大小上限必须「边读边判」——这条尺是 Content-Length 预判与分块
/// 累加共用的。恰好等于上限放行；多 1 字节拒；已超限时任何块都拒。
#[test]
fn size_cap_is_checked_incrementally() {
    let max = 1024;
    assert!(fits_within(0, max, max), "等于上限放行");
    assert!(fits_within(max, 0, max), "读满后再来空块仍在上限内");
    assert!(!fits_within(0, max + 1, max), "首块就超限 → 拒");
    assert!(
        !fits_within(600, 500, max),
        "两块相加超限 → 拒（旧写法要先读完才判）"
    );
    assert!(!fits_within(max + 1, 0, max), "已超限的状态不可恢复");
}

/// N-01：Content-Length 声明超限 → 一个字节都不读；缺省（chunked）不在此处判。
#[test]
fn declared_length_over_cap_is_rejected_without_reading() {
    let max = 2048usize;
    assert!(declared_too_large(Some(2049), max));
    assert!(!declared_too_large(Some(2048), max));
    assert!(!declared_too_large(None, max));
}

/// 起一个一次性的本地 HTTP 监听：收到请求就回 `status`（带可选 Location），
/// 并把「被请求过」记进返回的 AtomicBool。
async fn once_listener(
    status: u16,
    location: Option<&str>,
) -> (
    std::net::SocketAddr,
    std::sync::Arc<std::sync::atomic::AtomicBool>,
) {
    use std::sync::atomic::{AtomicBool, Ordering};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let hit = std::sync::Arc::new(AtomicBool::new(false));
    let h = hit.clone();
    let loc = location.map(str::to_string);
    tokio::spawn(async move {
        if let Ok((mut s, _)) = listener.accept().await {
            let mut buf = [0u8; 2048];
            let _ = tokio::io::AsyncReadExt::read(&mut s, &mut buf).await;
            let mut resp =
                format!("HTTP/1.1 {status} X\r\ncontent-length: 0\r\n");
            if let Some(l) = loc {
                resp.push_str(&format!("location: {l}\r\n"));
            }
            resp.push_str("connection: close\r\n\r\n");
            let _ =
                tokio::io::AsyncWriteExt::write_all(&mut s, resp.as_bytes())
                    .await;
        }
        h.store(true, Ordering::SeqCst);
    });
    (addr, hit)
}

/// N-01：白名单只校验首跳 host——图床一个 302 就能把请求带到别处。
/// 代理客户端必须**不跟随**重定向：拿到 302 原样返回，跳转目标零请求。
#[tokio::test]
async fn poster_client_does_not_follow_redirects() {
    let (target, target_hit) = once_listener(200, None).await;
    let (first, first_hit) =
        once_listener(302, Some(&format!("http://{target}/x"))).await;
    let resp = poster_client()
        .get(format!("http://{first}/a.jpg"))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status().as_u16(), 302, "3xx 必须原样返回，不能跟随");
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    assert!(first_hit.load(std::sync::atomic::Ordering::SeqCst));
    assert!(
        !target_hit.load(std::sync::atomic::Ordering::SeqCst),
        "跟随了重定向——白名单外的地址被请求"
    );
}

/// 上一条的对照组：reqwest 默认客户端在同一场景下**会**跟随（证明测试有区分力）。
#[tokio::test]
async fn default_client_follows_redirects_control() {
    let (target, target_hit) = once_listener(200, None).await;
    let (first, _) =
        once_listener(302, Some(&format!("http://{target}/x"))).await;
    let status = reqwest::Client::new()
        .get(format!("http://{first}/a.jpg"))
        .send()
        .await
        .unwrap()
        .status()
        .as_u16();
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    assert_eq!(status, 200, "默认策略应跟随到目标");
    assert!(target_hit.load(std::sync::atomic::Ordering::SeqCst));
}
