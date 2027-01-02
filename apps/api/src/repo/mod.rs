//! 仓储层：sqlx 参数化查询（§8.3.1）；分层做实（2026-09-20）单文件 → 目录。
use crate::domain::{new_passkey, UserAccount};
use crate::errors::{DomainError, DomainResult};
use sqlx::PgPool;

pub struct Repo {
    pub db: PgPool,
    /// 只读池（0230 G31-D2）：DATABASE_REPLICA_URL 未配置时与主池同一句柄
    /// （Arc 克隆，零开销零行为变化）；配置后热点读走副本。
    /// ⚠️ 写后立读路径（发布跳转/支付状态/刚写完的实体）必须用 db，
    /// 复制延迟会让用户看到旧数据——钉主库清单见配方文档 §8。
    pub read_db: PgPool,
}

#[derive(sqlx::FromRow)]
struct UserRow {
    id: i64,
    username: String,
    pass_hash: String,
    passkey: String,
    class_id: i32,
    must_reset_password: bool,
    dormant_at: Option<chrono::DateTime<chrono::Utc>>,
    archived: bool,
}

impl From<UserRow> for UserAccount {
    fn from(r: UserRow) -> Self {
        UserAccount {
            id: r.id,
            username: r.username,
            pass_hash: r.pass_hash,
            passkey: r.passkey,
            class_id: r.class_id,
            must_reset_password: r.must_reset_password,
            dormant_at: r.dormant_at,
            archived: r.archived,
        }
    }
}

impl Repo {
    /// 同步构造（测试用）：read_db = 主池克隆。
    /// 读并回落（审查 P1-10）：副本运行期故障时热点读降级主库而非 500。
    /// 用法：repo.read_fallback(|db| query...fetch_one(db)).await
    pub async fn read_fallback<T, E, F, Fut>(&self, f: F) -> Result<T, E>
    where
        F: Fn(&PgPool) -> Fut,
        Fut: std::future::Future<Output = Result<T, E>>,
    {
        match f(&self.read_db).await {
            Ok(v) => Ok(v),
            Err(e) => {
                // 只对连接类错误回落（业务错误照常返回）——E 无类型细节，
                // 简化：全部回落（业务错误重试一次代价可接受且幂等）
                tracing::warn!("read_db 查询失败，回落主库");
                f(&self.db).await.or(Err(e))
            }
        }
    }

    #[allow(dead_code)]
    pub fn new(db: PgPool) -> Self {
        Self {
            read_db: db.clone(),
            db,
        }
    }

    /// 副本池构造：None / 连接失败时退化为主池克隆（启动不因副本故障失败）。
    pub async fn with_replica(db: PgPool, replica_url: Option<&str>) -> Self {
        let read_db = match replica_url {
            Some(url) if !url.is_empty() => {
                match sqlx::postgres::PgPoolOptions::new()
                    .max_connections(8)
                    .acquire_timeout(std::time::Duration::from_secs(3))
                    .connect(url)
                    .await
                {
                    Ok(p) => {
                        tracing::info!("读写分离已启用：热点读走只读副本");
                        p
                    }
                    Err(e) => {
                        tracing::warn!(
                            ?e,
                            "只读副本连接失败，read_db 退化为主池"
                        );
                        db.clone()
                    }
                }
            }
            _ => db.clone(),
        };
        Self { db, read_db }
    }

    pub async fn find_user_by_name(
        &self,
        username: &str,
    ) -> DomainResult<Option<UserAccount>> {
        let row = sqlx::query_as::<_, UserRow>(
            "SELECT id, username, pass_hash, passkey, class_id, must_reset_password, dormant_at, archived \
             FROM users WHERE username = $1 AND status < 2",
        )
        .bind(username)
        .fetch_optional(&self.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
        Ok(row.map(Into::into))
    }

    pub async fn find_user_by_id(
        &self,
        id: i64,
    ) -> DomainResult<Option<UserAccount>> {
        let row = sqlx::query_as::<_, UserRow>(
            "SELECT id, username, pass_hash, passkey, class_id, must_reset_password, dormant_at, archived \
             FROM users WHERE id = $1 AND status < 2",
        )
        .bind(id)
        .fetch_optional(&self.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
        Ok(row.map(Into::into))
    }

    pub async fn audit(
        &self,
        actor_id: Option<i64>,
        action: &str,
        ref_id: Option<i64>,
    ) {
        self.audit_detail(actor_id, action, ref_id, None, None)
            .await;
    }
    /// 带理由与附加现场的审计（0285）。
    /// 旧版 `ref` 只存 `{"id": 目标}`，叠加读模型根本不选 ref，
    /// 于是「谁把这名用户的余额改成多少、为什么」无法回答——版主交接与纠纷仲裁
    /// 全靠这三问。`reason` 按字符边界截断（多字节 UA/文案曾按字节切片 panic，ZT81 同因）。
    pub async fn audit_detail(
        &self,
        actor_id: Option<i64>,
        action: &str,
        ref_id: Option<i64>,
        reason: Option<&str>,
        extra: Option<serde_json::Value>,
    ) {
        let mut v = serde_json::Map::new();
        if let Some(id) = ref_id {
            v.insert("id".to_string(), serde_json::json!(id));
        }
        if let Some(r) = reason.map(str::trim).filter(|s| !s.is_empty()) {
            v.insert(
                "reason".to_string(),
                serde_json::json!(r.chars().take(200).collect::<String>()),
            );
        }
        if let Some(serde_json::Value::Object(m)) = extra {
            v.extend(m);
        }
        let payload = if v.is_empty() {
            None
        } else {
            Some(serde_json::Value::Object(v).to_string())
        };
        // 审计日志失败不阻塞业务，但必须记录（§5.7）
        let audit = sqlx::query(
            "INSERT INTO audit_log (id, actor_id, action, ref) \
             VALUES (nextval('audit_log_id_seq'), $1, $2, $3::jsonb)",
        )
        .bind(actor_id)
        .bind(action)
        .bind(payload)
        .execute(&self.db)
        .await;
        if let Err(e) = &audit {
            tracing::error!(?e, "审计日志写入失败（§5.7 要求必记）");
        }
    }
}
pub mod account;
pub mod admin_ai;
pub mod admin_ai_actions;
pub mod admin_ai_insights;
pub mod admin_metrics;
pub use crate::features::attendance::repo::attendance;
pub mod auth;
pub use crate::features::bank::repo::bank;
pub mod categories;
pub mod cheat_accuracy;
pub mod cheat_appeals;
pub mod cheat_reverse;
pub mod cheat_ruleset;
pub mod community;
pub mod email_domains;
pub mod fixed_lottery;
pub mod fixed_lottery_admin;
pub mod fixed_lottery_read;
pub mod forum;
pub use crate::features::gacha::repo::gacha_cards;
pub use crate::features::gacha::repo::gacha_draw;
pub use crate::features::gacha::repo::gacha_series;
pub mod game_rounds;
pub mod hr;
pub mod login_events;
pub mod lottery_draw;
pub mod lottery_fair;
pub mod magnet;
pub use crate::features::medals::repo::medal_auto;
pub use crate::features::offers::repo::offers;
pub mod message_box;
pub mod message_flood;
pub mod pack_catalog;
pub mod passkey;
pub mod pmboxes;
pub mod reg_quiz;
pub mod register_gates;
pub mod rss;
pub mod seedbox;
pub mod self_unban;
pub mod settings;
pub mod staff_note;
pub mod staff_pm;
pub mod staff_ticket;
pub mod staff_ticket_list;
pub use crate::features::shop::repo::shop;
pub mod spark_ledger;
pub mod terms_gov;
pub mod torrent;
pub mod twofa;
pub mod user_prefs;
pub mod user_privacy;
pub mod user_stats;
pub mod user_traffic;
pub mod webhook;
pub mod works_meta;
pub mod xseed;
