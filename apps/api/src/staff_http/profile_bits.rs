//! site-profile 下发的分机组装（sitetype.rs 超 300 行门禁后拆出）。
//!
//! 放这里的东西都满足同一形态：**从 site_settings 读若干键 → 归一成 JSON 片段**。
//! 判据（空值算不算「未设置」、哪些格式收进来）写在函数内注释里，
//! 因为前端对这些片段是「有值才用，没值回落字典」的口径。

use crate::errors::{DomainError, DomainResult};
use crate::repo::categories::{self, DictRow, ProfileCategory};
use serde_json::{Map, Value};
use sqlx::PgPool;

/// 当前完整分类（含包键），SQL 在 repo 层（分层宪法 ①）。
pub(super) async fn categories(
    db: &PgPool,
) -> DomainResult<Vec<ProfileCategory>> {
    categories::profile_all(db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))
}

/// 字典词表按站型裁剪后下发。读失败向上抛——字典表读不出来不该静默
/// 变成空词表（那会让前端筛选只剩「全部」却没有任何报错）。
pub(super) async fn torrent_dicts(
    db: &PgPool,
    site_type: &str,
    cats: &[ProfileCategory],
) -> DomainResult<Value> {
    let edu_like = matches!(site_type, "education" | "ebook");
    let legacy_education = !edu_like
        && cats.iter().any(|root| {
            (root.key.as_deref() == Some("general_edu")
                || (root.id == 13
                    && root.icon_key == "edu"
                    && root.parent_id.is_none()))
                && cats.iter().any(|c| c.parent_id == Some(root.id))
        });
    async fn rows(
        db: &PgPool,
        table: &'static str,
        enabled: bool,
    ) -> DomainResult<Vec<DictRow>> {
        if !enabled {
            return Ok(Vec::new());
        }
        categories::dict_rows(db, table)
            .await
            .map_err(|e| DomainError::Internal(e.into()))
    }
    let (grades, media, editions) = tokio::join!(
        rows(db, "grades", edu_like || legacy_education),
        rows(db, "media", true),
        rows(db, "editions", edu_like),
    );
    // 导入了教育子分类的综合站也能按年级浏览，普通发布表单仍不展示年级。
    let (grades, media, editions) = (grades?, media?, editions?);
    Ok(serde_json::json!({
        "grades": edu_like.then_some(&grades).map_or(&[][..], Vec::as_slice),
        "education_grades": legacy_education.then_some(&grades),
        "media": media,
        "editions": editions,
    }))
}

/// 读一条站点设定：NULL、空串、纯空白一律归一成 `None`（= 未设置），
/// 免得每个调用点各自写一遍 `trim + filter(non_empty)`。
pub(crate) async fn setting_text(db: &PgPool, name: &str) -> Option<String> {
    sqlx::query_scalar::<_, String>(
        "SELECT value FROM site_settings WHERE name = $1",
    )
    .bind(name)
    .fetch_optional(db)
    .await
    .ok()
    .flatten()
    .map(|v| v.trim().to_string())
    .filter(|v| !v.is_empty())
}

/// 数值型设定（0400 作品页磨砂底图）：解析失败/缺省回落默认值，
/// 并按 [min,max] 钳制——站长手滑填 999 也不该把页面打成白屏。
pub(crate) async fn setting_num(
    db: &PgPool,
    name: &str,
    default: f64,
    min: f64,
    max: f64,
) -> f64 {
    setting_text(db, name)
        .await
        .and_then(|v| v.parse::<f64>().ok())
        .unwrap_or(default)
        .clamp(min, max)
}

/// 作品详情页 Hero 磨砂底图（0403）：`{blur, dim}`——海报高斯模糊半径
/// （0~80 px）与遮罩深度（0~0.9）。后台「外观与主题」分区可调，
/// clamp 在 [`setting_num`]，解析失败回落默认值。
pub(crate) async fn work_hero(db: &PgPool) -> Value {
    serde_json::json!({
        "blur": setting_num(db, "work_hero_blur", 28.0, 0.0, 80.0).await,
        "dim": setting_num(db, "work_hero_dim", 0.55, 0.0, 0.9).await,
    })
}

/// SEO（0201）：META 描述/关键词 + 是否允许被收录。
///
/// 0201 之前 metadescription 只有 RSS 消费、metakeywords 零消费，
/// 设置页上是一排「填了没用的框」（四审 L6 假开关族）。
/// `indexable` **缺省 false**：私有站被搜索引擎抓走是事故，不是特性，
/// 要放开得站长显式打开。
pub(crate) async fn seo_block(db: &PgPool) -> Value {
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT name, value FROM site_settings WHERE name IN \
         ('metadescription','metakeywords','seo_indexable')",
    )
    .fetch_all(db)
    .await
    .unwrap_or_default();
    let get = |k: &str| -> Option<String> {
        rows.iter()
            .find(|(n, _)| n == k)
            .map(|(_, v)| v.trim().to_string())
            .filter(|v| !v.is_empty())
    };
    let mut seo = Map::new();
    if let Some(v) = get("metadescription") {
        seo.insert("description".into(), Value::String(v));
    }
    if let Some(v) = get("metakeywords") {
        seo.insert("keywords".into(), Value::String(v));
    }
    seo.insert(
        "indexable".into(),
        Value::Bool(get("seo_indexable").as_deref() == Some("yes")),
    );
    Value::Object(seo)
}

/// 术语表（0205 / 四审 L7）：`[{canonical, replacement}]`，只下发启用中的规则。
///
/// 前端 `apply-terms.ts` 拿它在字典出口做一次改写；后端错误信封走
/// `crate::terms::apply` 同一份规则。**零规则下发空数组**，前端据此走恒等快速路径
/// （不改写、不重新分配）。
pub(crate) async fn terms(db: &PgPool) -> Value {
    let rows = sqlx::query_as::<_, (String, String)>(
        "SELECT canonical, replacement FROM site_terms \
         WHERE enabled ORDER BY length(canonical) DESC, sort, canonical \
         LIMIT $1",
    )
    .bind(crate::terms::MAX_RULES)
    .fetch_all(db)
    .await
    .unwrap_or_default();
    Value::Array(
        rows.into_iter()
            .map(|(canonical, replacement)| {
                serde_json::json!({
                    "canonical": canonical,
                    "replacement": replacement,
                })
            })
            .collect(),
    )
}

/// 站点 / 登录页背景图（0445）：URL 空 = 不启用；不透明度 0~100。
pub(crate) async fn backgrounds(db: &PgPool) -> Value {
    serde_json::json!({
        "site": {
            "url": setting_text(db, "site_bg_url").await,
            "opacity": setting_num(db, "site_bg_opacity", 25.0, 0.0, 100.0)
                .await,
            // 0584：透出上限 k（%），壳垫/左栏纱按它自适应；默认 3.5 为安全值
            "clarity": setting_num(db, "site_bg_clarity", 3.5, 0.5, 100.0)
                .await,
        },
        "login": {
            "url": setting_text(db, "login_bg_url").await,
            "opacity": setting_num(db, "login_bg_opacity", 50.0, 0.0, 100.0)
                .await,
        },
        "loginPage": {
            "url": setting_text(db, "login_page_bg_url").await,
            "opacity": setting_num(
                db, "login_page_bg_opacity", 40.0, 0.0, 100.0,
            )
            .await,
        },
    })
}

/// 板块磨砂玻璃（0448）：不透明度 0~100（100 = 关闭）+ 磨砂半径 0~30px。
/// 0585 增不透明度下限 floor 0~100（默认 94 = 主题 --glass-floor 安全值）：
/// 主题下限会把站长调低的 alpha 钳回 94%，floor 让站长可下调该下限使卡片
/// 更透底图。
///
/// 前端 `lib/site-glass.ts` 把这些值变成 `--glass-alpha` / `--glass-blur`
/// （floor 非默认时再写 `--glass-floor`）内联变量并挂 `data-glass`；样式在
/// `app/styles/glass.css`。之所以由后端夹紧：`settings_meta` 的 min/max 只在
/// **保存时**校验，直接改库或内容包导入都能留下越界值，而这里读出来的值会
/// 直接进 CSS calc()。
pub(crate) async fn glass(db: &PgPool) -> Value {
    serde_json::json!({
        "alpha": setting_num(db, "glass_alpha", 88.0, 0.0, 100.0).await,
        "blur": setting_num(db, "glass_blur", 12.0, 0.0, 30.0).await,
        "floor": setting_num(db, "glass_floor", 94.0, 0.0, 100.0).await,
    })
}

/// 维护模式（0462，NP site_online / Unit3D down 同口径）：
/// `on` = maintenance_mode 为 yes；`message` 空串 / `until` null = 未设置
/// （前端回落字典默认文案 / 不显示倒计时——不造假 ETA）。
/// until 只收 RFC3339 解析得通的值，站长手滑填别的格式时宁可
/// 不显示倒计时也不能渲染出一段错乱时间。
pub(crate) async fn maintenance(db: &PgPool) -> Value {
    let until_raw = setting_text(db, "maintenance_until").await;
    // Some(Some(s)) = 合法 RFC3339 → 字符串；None（未设置/非法）→ null
    let until_valid = until_raw
        .as_deref()
        .and_then(|v| chrono::DateTime::parse_from_rfc3339(v).ok())
        .map(|_| until_raw.clone());
    let mode_on = setting_text(db, "maintenance_mode").await;
    serde_json::json!({
        "on": mode_on.as_deref() == Some("yes"),
        "message": setting_text(db, "maintenance_message").await
            .unwrap_or_default(),
        "until": until_valid.unwrap_or_default(),
    })
}

/// 主题令牌（0189 R4.6）：有值才下发，前端注入 `:root` 覆盖默认色。
/// 只收 `#rrggbb`——这是站长能写进 CSS 的唯一入口，放开了就是注入面。
pub(crate) async fn theme_tokens(db: &PgPool) -> Value {
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT name, value FROM site_settings \
         WHERE name LIKE 'theme_token_%'",
    )
    .fetch_all(db)
    .await
    .unwrap_or_default();
    let mut out = Map::new();
    for (name, value) in rows {
        let v = value.trim();
        let b = v.as_bytes();
        if b.len() == 7
            && b[0] == b'#'
            && b[1..].iter().all(|c| c.is_ascii_hexdigit())
        {
            out.insert(name, Value::String(v.to_string()));
        }
    }
    Value::Object(out)
}
