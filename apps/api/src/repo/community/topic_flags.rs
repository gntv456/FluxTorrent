//! 主题标记（置顶 / 锁定 / 精华 / 公告 / 已解决 / 官窑 / 技术贴）的写口。
//!
//! 2026-12-14（0572）下沉：此前 H 层（community_http/topic_admin.rs）是
//! 「一个标记一条 UPDATE」，七种标记就是七条几乎相同的 SQL；加官窑 /
//! 技术贴时越过 layer_guard 的存量基线（12 → 14）。这里收成**一条**
//! UPDATE：传了值的列改、没传的保持原值（COALESCE），与批量接口同款。
//! 列集是编译期固定的——不接收列名，只接收值，没有拼接面。

use super::super::Repo;
use crate::errors::{DomainError, DomainResult};

/// 单个主题要改的标记；`None` = 不动这一列。
#[derive(Debug, Default, Clone, Copy)]
pub struct TopicFlags {
    pub sticky: Option<bool>,
    pub locked: Option<bool>,
    pub digest: Option<bool>,
    pub notice: Option<bool>,
    pub solved: Option<bool>,
    /// 官窑 / 技术贴（0572）：版主专属
    pub official: Option<bool>,
    pub tech: Option<bool>,
}

impl TopicFlags {
    /// 一个标记都没给。
    pub fn is_empty(&self) -> bool {
        self.sticky.is_none()
            && self.locked.is_none()
            && self.digest.is_none()
            && self.notice.is_none()
            && self.solved.is_none()
            && self.official.is_none()
            && self.tech.is_none()
    }
}

/// 把给到的标记写到单个主题上；返回受影响行数（主题不存在 = 0）。
pub async fn set_topic_flags(
    repo: &Repo,
    tid: i64,
    flags: &TopicFlags,
) -> DomainResult<u64> {
    if flags.is_empty() {
        return Ok(0);
    }
    Ok(sqlx::query(
        "UPDATE topics SET \
            sticky = COALESCE($2::boolean, sticky), \
            locked = COALESCE($3::boolean, locked), \
            digest = COALESCE($4::boolean, digest), \
            notice = COALESCE($5::boolean, notice), \
            solved = COALESCE($6::boolean, solved), \
            official = COALESCE($7::boolean, official), \
            tech = COALESCE($8::boolean, tech) \
         WHERE id = $1",
    )
    .bind(tid)
    .bind(flags.sticky)
    .bind(flags.locked)
    .bind(flags.digest)
    .bind(flags.notice)
    .bind(flags.solved)
    .bind(flags.official)
    .bind(flags.tech)
    .execute(&repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?
    .rows_affected())
}

/// 主题楼主（判「已解决」楼主本人可标）。None = 主题不存在。
pub async fn topic_owner_id(
    repo: &Repo,
    tid: i64,
) -> DomainResult<Option<i64>> {
    Ok(
        sqlx::query_scalar("SELECT user_id FROM topics WHERE id = $1")
            .bind(tid)
            .fetch_optional(&repo.db)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?,
    )
}

/// 帖子页头部要的主题元信息（GET /forums/topics/{id} 的开头）。
///
/// 2026-12-14（0572）下沉：此前是 H 层里一个 15 元组的 `query_as` + 竖排
/// 解构（33 行），每加一个标记就要同时改类型、SELECT、解构三处。换成
/// 具名结构体后加列只动 SELECT 与本结构体。`forum_id` 取 `t.forum_id`
/// （NOT NULL 列，与下沉前的非空口径一致）；`forum_name` 来自
/// LEFT JOIN，版块行不存在时为 None。
#[derive(sqlx::FromRow)]
pub struct TopicHead {
    pub title: String,
    pub forum_id: i64,
    pub forum_name: Option<String>,
    pub op_id: Option<i64>,
    pub sticky: bool,
    pub locked: bool,
    pub digest: bool,
    pub notice: bool,
    pub topic_type: String,
    pub bounty_spark: i64,
    pub bounty_status: String,
    pub bounty_post_id: Option<i64>,
    pub solved: bool,
    pub official: bool,
    pub tech: bool,
}

/// 读主题头部元信息；None = 主题不存在。
pub async fn topic_head(
    repo: &Repo,
    tid: i64,
) -> DomainResult<Option<TopicHead>> {
    Ok(sqlx::query_as::<_, TopicHead>(
        "SELECT t.title, t.forum_id, f.name AS forum_name, \
                t.user_id AS op_id, \
                t.sticky, t.locked, t.digest, t.notice, \
                t.topic_type, t.bounty_spark, t.bounty_status, \
                t.bounty_post_id, t.solved, t.official, t.tech \
         FROM topics t LEFT JOIN forums f ON f.id = t.forum_id \
        WHERE t.id = $1",
    )
    .bind(tid)
    .fetch_optional(&repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?)
}
