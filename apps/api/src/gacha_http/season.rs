//! 抽卡赛季键：`site_settings.gacha_season_key`（0540）。
//!
//! 换赛季是运营动作，不该改代码重发（口径同 0247 `arcade_season_key`）。
//! 键只决定**限次归属**——兑换限次落在 `gacha_exchanges` 的
//! UNIQUE(user_id, card_id, season_key) 上，换 key 即对全体重置一次，
//! 旧赛季行原样留着可追溯；不换卡池、不发券。
//!
//! 读取放在事务内（兑换写口）：与限次判定同快照，避免「读到旧 key 却按
//! 新 key 落地」的窗口。

use crate::errors::{DomainError, DomainResult};

const FALLBACK: &str = "all";

/// 归一化：只收 `[A-Za-z0-9_-]{1,16}`，其余回落 `all`。
///
/// 写侧已由 settings 引擎的 `season_key` 规则拦脏值，这里是纵深防御——
/// 站点包导入、直接改库都不经过写侧。回落而不是报错，是因为券商/兑换
/// 属于资金路径：一个手抖写进去的空格不该让全站兑换瘫痪。
fn sanitize(raw: &str) -> String {
    let t = raw.trim();
    let ok = !t.is_empty()
        && t.len() <= 16
        && t.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    if ok {
        t.to_string()
    } else {
        FALLBACK.to_string()
    }
}

async fn read<'e, E>(ex: E) -> DomainResult<String>
where
    E: sqlx::Executor<'e, Database = sqlx::Postgres>,
{
    let v: Option<String> = sqlx::query_scalar(
        "SELECT value FROM site_settings WHERE name = 'gacha_season_key'",
    )
    .fetch_optional(ex)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(sanitize(v.as_deref().unwrap_or(FALLBACK)))
}

/// 读侧（`/gacha/me` 等）用连接池。
pub(super) async fn current(db: &sqlx::PgPool) -> DomainResult<String> {
    read(db).await
}

/// 写侧（兑换）用事务，与限次判定同快照。
pub(super) async fn current_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
) -> DomainResult<String> {
    read(&mut **tx).await
}

#[cfg(test)]
mod tests {
    use super::sanitize;

    #[test]
    fn keeps_clean_keys() {
        assert_eq!(sanitize(" S1 "), "S1");
        assert_eq!(sanitize("2026s3"), "2026s3");
        assert_eq!(sanitize("s_2-x"), "s_2-x");
    }

    #[test]
    fn falls_back_on_junk() {
        assert_eq!(sanitize(""), "all");
        assert_eq!(sanitize("   "), "all");
        assert_eq!(sanitize("S 1"), "all");
        assert_eq!(sanitize("赛季一"), "all");
        assert_eq!(sanitize("' OR 1=1--"), "all");
        // 16 字符是上限，17 就回落
        assert_eq!(sanitize("aaaaaaaaaaaaaaaa"), "aaaaaaaaaaaaaaaa");
        assert_eq!(sanitize("aaaaaaaaaaaaaaaaa"), "all");
    }
}
