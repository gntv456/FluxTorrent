//! 元数据行（settings_meta ⋈ site_settings）与角色/分组标签助手。
//! 从 settings_http.rs 按域拆出。

use crate::state::AppState;
use actix_web::web;

// 元数据行（settings_meta ⋈ site_settings）
// ============================================================================

#[derive(sqlx::FromRow, Clone)]
pub(super) struct MetaRow {
    pub(super) name: String,
    pub(super) kind: String,
    pub(super) label_zh: Option<String>,
    pub(super) label_en: Option<String>,
    pub(super) hint: Option<String>,
    pub(super) unit: Option<String>,
    pub(super) min: Option<f64>,
    pub(super) max: Option<f64>,
    pub(super) step: Option<f64>,
    pub(super) options: Option<serde_json::Value>,
    pub(super) secret: bool,
    pub(super) readonly: bool,
    pub(super) group_key: Option<String>,
    pub(super) min_class: Option<i32>,
    pub(super) grp: String,
    pub(super) value: String,
    pub(super) updated_at: chrono::DateTime<chrono::Utc>,
}

/// 站点设定默认可写门槛：维护开发员（98）起可写，与 0472 的权限档一致。
/// 字段级可经 settings_meta.min_class 再放宽；admin_http 旧读口也用本常量，
/// 避免「有 settings.manage 却回 editable=false」的两处漂移。
pub(crate) const SETTINGS_WRITE_MIN: i32 = 98;
/// 单次批量保存的字段上限
pub(super) const MAX_BATCH: usize = 500;
pub(super) const META_SELECT: &str = "SELECT s.name, m.type AS kind, m.label_zh, m.label_en, m.hint, m.unit, \
        m.min, m.max, m.step, m.options, \
        COALESCE(m.secret, false) AS secret, COALESCE(m.readonly, false) AS readonly, \
        m.group_key, m.min_class, \
        COALESCE(s.grp, 'misc') AS grp, s.value, s.updated_at \
     FROM site_settings s JOIN settings_meta m ON m.name = s.name";

/// 字段可写门槛（meta.min_class 缺省 = SETTINGS_WRITE_MIN）
pub(super) fn write_min(m: &MetaRow) -> i32 {
    m.min_class.unwrap_or(SETTINGS_WRITE_MIN)
}

pub(super) fn role_of(class_id: i32) -> &'static str {
    if class_id >= 99 {
        "sysop"
    } else if class_id >= 93 {
        "administrator"
    } else {
        "moderator"
    }
}

/// 12 分区中文名（前端可再用 i18n 字典覆盖）
pub(super) fn group_label<'a>(key: &'a str) -> &'a str {
    match key {
        "basic" => "基础设定",
        "main" => "主要设定",
        "smtp" => "SMTP 设定",
        "security" => "安全设定",
        "authority" => "权限设定",
        "tweak" => "次要设定",
        "bonus" => "魔力设定",
        "account" => "账号设定",
        "torrent" => "种子设定",
        "attachment" => "附件设定",
        "advertisement" => "广告设定",
        "misc" => "其他设定",
        // U1/U5 扩展分区（0107/0109/0112 播种；未列入 DEFAULT_GROUP_ORDER 时排在末尾）
        "economy" => "经济参数",
        "anticheat" => "防作弊",
        "module_community" => "模块开关·社区",
        "module_economy" => "模块开关·经济",
        "module_fun" => "模块开关·娱乐",
        "module_ops" => "模块开关·运营",
        "appearance" => "外观与主题",
        // 论坛（0397）：该组此前只有 forum_video_* 等无 meta 行的键，
        // 设置页从不出现；新键 forum_hot_views 进来后补上中文分区名
        "forum" => "论坛",
        // 自动审种（0400）：总开关/规则三要素/词库名单/站型适配均在该组
        "auto_review" => "自动审种",
        // B2（0437）：0107 之后陆续新增的分区补中文名——此前界面显示英文原名
        "publishing" => "发布设定",
        "payment" => "支付网关",
        // AI 助手（0587）：LLM 接入三键，后台「AI 助手」面板消费
        "ai" => "AI 助手",
        "ops" => "运营工具",
        "module" => "模块开关",
        "games" => "娱乐游戏",
        // 0435 起「注册与邀请」是 grp 值本身（中文直接可用）
        "注册与邀请" => "注册与邀请",
        // 0497 首引的邮件频控分区（0499 补标签，此前显示英文原名）
        "mail" => "邮件设定",
        other => other,
    }
}

// B2（0437）：按业务动线重排——建站配置 → 内容发布 → 社区互动 → 经济 →
// 账号/权限/安全 → 基础设施 → 垂直域。旧内置序是 NP 十二分区原样，
// 0107 后新增的分区全部漏登（追加尾部按字母序），本序为全量覆盖。
const DEFAULT_GROUP_ORDER: &[&str] = &[
    "basic",
    "main",
    "注册与邀请",
    "publishing",
    "torrent",
    "attachment",
    "forum",
    "bonus",
    "economy",
    "account",
    "authority",
    "security",
    "smtp",
    "mail",
    "anticheat",
    "auto_review",
    "payment",
    "ai",
    "ops",
    "module",
    "module_fun",
    "module_community",
    "module_economy",
    "games",
    "appearance",
    "advertisement",
    "tweak",
    "misc",
];

/// 分区顺序来自元数据键 settings_group_order；缺失则回退内置顺序
pub(super) async fn group_order(
    state: &web::Data<std::sync::Arc<AppState>>,
) -> Vec<String> {
    let raw: Option<String> = sqlx::query_scalar(
        "SELECT value FROM site_settings WHERE name = 'settings_group_order'",
    )
    .fetch_optional(&state.repo.db)
    .await
    .ok()
    .flatten();
    let parsed: Vec<String> = raw
        .unwrap_or_default()
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if parsed.is_empty() {
        DEFAULT_GROUP_ORDER.iter().map(|s| s.to_string()).collect()
    } else {
        parsed
    }
}

// ============================================================================
