//! 首页公告渲染（从 home.rs 拆出，300 门禁）：公告 JSON 组装 + 视频白名单消毒。
//!
//! 公告 body 为管理员撰写的富文本 HTML（NP 口径）。0190 起支持视频内嵌：
//! ammonia 默认白名单放行 `iframe`/`video`/`source`，但 src/poster 经
//! attribute_filter 按 `video_embed_rules.enabled` 的 embed_origin 集合校验
//! —— 绝对 URL 比对 authority（防 `player.bilibili.com@evil.com` 前缀逃逸），
//! 站内相对路径比对 origin 前缀。规则集为空时 src 一律剥除（fail-closed）。
//! 其余标签维持 ammonia 默认消毒（剥 script/事件属性/javascript:）。

use crate::errors::{DomainError, DomainResult};
use std::borrow::Cow;

/// enabled 规则的 embed_origin 集合（含站内相对前缀 /api/v1/attachments/）。
pub(crate) async fn video_embed_origins(db: &sqlx::PgPool) -> Vec<String> {
    sqlx::query_as::<_, (String,)>(
        "SELECT embed_origin FROM video_embed_rules WHERE enabled",
    )
    .fetch_all(db)
    .await
    .map(|v| v.into_iter().map(|(o,)| o).collect())
    .unwrap_or_default()
}

/// src/poster 域校验：绝对 URL 比对 authority（整段 host，防子域/伪装前缀
/// 逃逸），站内相对路径比对以 / 开头的 origin 前缀。
pub(crate) fn embed_src_allowed(src: &str, origins: &[String]) -> bool {
    let s = src.trim();
    if s.is_empty() {
        return false;
    }
    if let Some(rest) = s.strip_prefix('/') {
        let abs = format!("/{rest}");
        return origins
            .iter()
            .any(|o| o.starts_with('/') && abs.starts_with(o.as_str()));
    }
    let Some((scheme, rest)) = s.split_once("://") else {
        return false;
    };
    if !scheme.eq_ignore_ascii_case("https")
        && !scheme.eq_ignore_ascii_case("http")
    {
        return false;
    }
    let authority = rest
        .split('/')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    origins.iter().any(|o| {
        let Some((os, or)) = o.split_once("://") else {
            return false;
        };
        os.eq_ignore_ascii_case(scheme)
            && or.split('/').next().unwrap_or_default() == authority
    })
}

/// HTML 出站消毒——**公告与自定义页共用这一把尺**：默认白名单 +
/// iframe/video/source，src/poster 过 embed_origin。
/// 自定义页原先只跑 ammonia 默认集，iframe/video 整块被吞 ⇒ 站长贴进
/// 「帮助页/规则页」的视频在前台静默消失（P-341，后台预览有、访客端没有）。
pub(crate) fn html_clean(body: &str, origins: &[String]) -> String {
    let mut b = ammonia::Builder::default();
    b.add_tags(["iframe", "video", "source"]);
    b.add_tag_attributes(
        "iframe",
        [
            "src",
            "allow",
            "allowfullscreen",
            "sandbox",
            "loading",
            "referrerpolicy",
            "scrolling",
            "frameborder",
            "width",
            "height",
        ],
    );
    b.add_tag_attributes(
        "video",
        [
            "src",
            "controls",
            "poster",
            "preload",
            "playsinline",
            "muted",
            "loop",
            "width",
            "height",
        ],
    );
    b.add_tag_attributes("source", ["src", "type"]);
    let origins = origins.to_vec();
    b.attribute_filter(move |tag, attr, val| {
        let is_url = match tag {
            "iframe" | "source" => attr == "src",
            "video" => attr == "src" || attr == "poster",
            _ => false,
        };
        if is_url && !embed_src_allowed(val, &origins) {
            None // 剥属性：标签壳保留但加载不了任何外域内容
        } else {
            Some(Cow::Borrowed(val))
        }
    });
    b.clean(body).to_string()
}

/// 站点日与首页资源统计、签到日历一致（UTC+8）。
fn publication_date(ts: chrono::DateTime<chrono::Utc>) -> String {
    (ts + chrono::Duration::hours(8))
        .format("%m-%d")
        .to_string()
}

/// 公告（home-news）：按实际发布时间选头条，再以 id 破同刻并列。
/// 定时公告可提前多日录入，按 id 取前 8 条会让它到点后也挤不进首页。
/// 出站前 ammonia 白名单消毒——管理员账号被盗也不构成全站存储 XSS。
pub(super) async fn home_news_json(
    db: &sqlx::PgPool,
) -> DomainResult<(Vec<serde_json::Value>, i32)> {
    #[rustfmt::skip]
    let news: Vec<(
        i32, String, String, String, chrono::DateTime<chrono::Utc>,
    )> = sqlx::query_as(
        "SELECT id, title, body, badge, \
         COALESCE(published_at, created_at) AS published FROM announcements \
         WHERE COALESCE(published_at, created_at) <= now() \
         ORDER BY published DESC, id DESC LIMIT 8",
    )
    .fetch_all(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let latest = news.first().map(|(id, _, _, _, _)| *id).unwrap_or(0);
    let origins = video_embed_origins(db).await;
    let news_json = news
        .iter()
        .map(|(id, title, body, badge, ts)| {
            serde_json::json!({
                "id": id, "title": title,
                "body": html_clean(body, &origins),
                "badge": badge,
                "date": publication_date(*ts),
            })
        })
        .collect();
    Ok((news_json, latest))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn publication_date_follows_site_midnight() {
        let ts = "2026-12-31T15:59:59Z".parse().unwrap();
        assert_eq!(publication_date(ts), "12-31");
        assert_eq!(
            publication_date(ts + chrono::Duration::seconds(1)),
            "01-01"
        );
    }

    fn origins() -> Vec<String> {
        vec![
            "https://player.bilibili.com/".to_string(),
            "/api/v1/attachments/".to_string(),
        ]
    }

    /// 公告与自定义页共用的这把尺：正文排版不能被子标签白名单误伤。
    #[test]
    fn html_clean_keeps_layout_tags_and_allowlisted_embeds() {
        let body = "<h2>标题</h2><table><tr><td>值</td></tr></table>\
             <iframe src=\"https://player.bilibili.com/player.py?bvid=BV1\">\
             </iframe>\
             <video src=\"/api/v1/attachments/a.mp4\" controls></video>";
        let out = html_clean(body, &origins());
        for keep in ["<h2", "<table", "<td", "<iframe", "<video"] {
            assert!(out.contains(keep), "白名单该留下 {keep}，实际输出：{out}");
        }
    }

    /// 该杀的三件（脚本、事件属性、伪协议）与白名单外的内嵌源都要归零。
    #[test]
    fn html_clean_strips_scripts_and_unlisted_embed_origins() {
        let body = "<script>alert(1)</script><img src=x onerror=alert(2)>\
             <a href=\"javascript:alert(3)\">js</a>\
             <iframe src=\"https://evil.example/e\"></iframe>";
        let out = html_clean(body, &origins());
        for banned in ["<script", "onerror", "javascript:", "evil.example"] {
            assert!(!out.contains(banned), "{banned} 不该出现在输出里：{out}");
        }
    }

    /// fail-closed：站长没启用任何内嵌源时，src 一律剥掉（标签壳留不下内容）。
    #[test]
    fn html_clean_fails_closed_when_no_origins() {
        let out = html_clean(
            "<iframe src=\"https://player.bilibili.com/p\"></iframe>",
            &Vec::new(),
        );
        assert!(!out.contains("src"), "空规则集下不许留下 src：{out}");
    }
}
