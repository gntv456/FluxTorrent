//! 分类树展开（torrent_http/list.rs 与 works_filter.rs 共用口径下沉）：
//! 给定一组分类 id，递归带出全部子孙 id——列表/作品聚合的筛选语义是
//! 「选中父分类 = 含所有子分类」。H 层不再内联 SQL（分层宪法 ①）。

use serde::Serialize;
use sqlx::PgPool;

/// 站点分类一行（site-profile 下发用）：含稳定包键与父级。
#[derive(Serialize, sqlx::FromRow)]
pub struct ProfileCategory {
    pub id: i32,
    pub name: String,
    pub icon_key: String,
    pub bg_color: Option<String>,
    pub parent_id: Option<i32>,
    pub key: Option<String>,
}

/// 按展示顺序读出当前完整分类（含包键）。
pub async fn profile_all(
    db: &PgPool,
) -> Result<Vec<ProfileCategory>, sqlx::Error> {
    sqlx::query_as(
        "SELECT id, name, icon_key, bg_color, parent_id, key \
         FROM categories ORDER BY sort, id",
    )
    .fetch_all(db)
    .await
}

/// 字典词表一行。
#[derive(Serialize, sqlx::FromRow)]
pub struct DictRow {
    pub id: i32,
    pub name: String,
}

/// 读一张字典表。`table` 只接受代码内字面量（grades / media / editions），
/// 不是用户输入。
pub async fn dict_rows(
    db: &PgPool,
    table: &'static str,
) -> Result<Vec<DictRow>, sqlx::Error> {
    sqlx::query_as(&format!("SELECT id, name FROM {table} ORDER BY id"))
        .fetch_all(db)
        .await
}

/// 展开结果含输入自身；输入空返回 None（= 不筛选）。
pub async fn expand_with_children(db: &PgPool, ids: &[i32]) -> Vec<i32> {
    if ids.is_empty() {
        return Vec::new();
    }
    let rows: Vec<i32> = sqlx::query_scalar(
        "WITH RECURSIVE sub AS ( \
         SELECT id FROM categories WHERE id = ANY($1) UNION \
         SELECT c.id FROM categories c JOIN sub s ON c.parent_id = s.id \
         ) SELECT id FROM sub",
    )
    .bind(ids)
    .fetch_all(db)
    .await
    .unwrap_or_default();
    let mut all = ids.to_vec();
    for r in rows {
        if !all.contains(&r) {
            all.push(r);
        }
    }
    all
}
