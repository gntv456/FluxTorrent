//! 下载计费与站点统计（M02/M05）。
//! 从 torrents.rs 按域拆出。

use sqlx::PgPool;

use crate::errors::{DomainError, DomainResult};

/// 下载资格闸门（P-162 新立的唯一判据）：挂起 / 被停下载的账号不得拿到
/// .torrent，与 tracker 对 `left > 0` 的拦截同口径。
///
/// **必须在 `charge_for_download` 之前调用**。审计实测（批四十二）：原先
/// 只有 `download.php` 先判资格，网页口、临时凭证口、批量口都把扣费排在
/// 前面 —— 付费种 + 被停下载/挂起/封禁账号会先扣走魔力、写好「已购」流水，
/// 再由 `build_torrent_bytes` 拒发。单种是「扣 500 拿不到文件」，批量口
/// 一次最多能把 50 个付费种全扣完再回 404，且已购记录让此后重试直接跳过
/// 扣费段（钱回不来，文件照样拿不到）。
/// `build_torrent_bytes` 内部也走本函数：漏调不会放行，只会把拒单时机
/// 推迟到扣费之后。
///
/// 0369 M3：叠加「作弊停权」闸门（`users.cheat_banned_until`）——停权期间
/// 同挂起口径拒绝下载，到期由 worker `cheat_enforce` 每 10m 清扫自动恢复。
pub async fn ensure_downloadable(
    db: &PgPool,
    user_id: i64,
) -> DomainResult<()> {
    let (download_enabled, suspended, cheat_banned): (bool, bool, bool) =
        sqlx::query_as(
            "SELECT download_enabled, suspended, \
             COALESCE(cheat_banned_until > now(), false) \
             FROM users WHERE id = $1",
        )
        .bind(user_id)
        .fetch_optional(db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?
        .ok_or(DomainError::Unauthorized)?;
    if suspended {
        return Err(DomainError::Forbidden);
    }
    if cheat_banned {
        return Err(DomainError::Forbidden);
    }
    if !download_enabled {
        return Err(DomainError::Validation(
            "您的下载权限已被暂停，请联系管理组".into(),
        ));
    }
    Ok(())
}

/// 付费下载扣费（0086，NP 价格 口径）：下载前调用（资格闸门须已在前面
/// 跑过 —— 见 `ensure_downloadable`）。
/// 免费/发布者本人/已购 → 直接放行；否则原子扣款 → 发布者得 (100-税)% → 税入当月魔法池。
/// 全程单事务，余额不足回 4001/409（`InsufficientSpark`，P-401）。
/// 审计修复（P0 错账）：旧版直接 UPDATE users.spark_balance、不写 spark_ledger ——
/// 买方扣款与发布者入账都被每小时「余额=流水重算」回滚（下载变免费/收益被抹除），
/// 且 /admin/spark-logs 完全看不到这类变动。改为流水驱动（幂等键绑定 torrent+user）。
pub async fn charge_for_download(
    db: &PgPool,
    user_id: i64,
    torrent_id: i64,
    expected_price: Option<i64>,
) -> DomainResult<()> {
    // 审核中种子对发种人本人放行（论坛11 #169）：此前这里 approval_status = 1
    // 硬闸把待审种连同发种人一起 404——请求根本到不了 build_torrent_bytes
    // 的本人豁免。放行条件与 RAW 读取同一口径（owner + 待审）；扣费逻辑
    // 本就对 owner 免扣，待审种也无人可买，风险面为零。
    let mut tx = db
        .begin()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    // 共享锁允许多人同时下载，事务内保持价格、归属、审核状态不变。
    let row: Option<(i64, Option<i64>)> = sqlx::query_as(
        "SELECT price, owner_id FROM torrents WHERE id = $1 AND \
         (approval_status = 1 OR (approval_status = 0 AND owner_id = $2)) \
         FOR SHARE",
    )
    .bind(torrent_id)
    .bind(user_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let Some((price, owner_id)) = row else {
        return Err(DomainError::NotFound(torrent_id));
    };
    if price <= 0 || owner_id == Some(user_id) {
        return Ok(());
    }
    // 同一会员同时下载时，后到的请求须在拿到行锁后重新读取已购状态。
    let balance: i64 = sqlx::query_scalar(
        "SELECT spark_balance FROM users WHERE id = $1 FOR UPDATE",
    )
    .bind(user_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let purchased: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM torrent_purchases WHERE user_id = \
         $1 AND torrent_id = $2)",
    )
    .bind(user_id)
    .bind(torrent_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    if purchased {
        return Ok(());
    }
    if expected_price.is_some_and(|v| v != price) {
        return Err(DomainError::Validation(
            "种子价格已变化，请刷新后重新确认".into(),
        ));
    }
    let tax: i32 = sqlx::query_scalar::<_, i32>(
        "SELECT COALESCE((SELECT value::int FROM site_settings WHERE \
         name = 'upload_price_tax'), 30)",
    )
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?
    .clamp(0, 90);
    let net = price * (100 - tax as i64) / 100;
    let tax_amount = price - net;
    let month = crate::economy::pool_month(chrono::Utc::now());
    // 余额校验（锁行）：不足直接拦下，不发流水
    if balance < price {
        // P-401：这里原先回 `Validation("魔力不足：该种子为付费种子…")` ⇒
        // HTTP 400 + code 1002「参数校验失败」。付费下载是经济操作，全站口径
        // 是 `InsufficientSpark`（HTTP 409 + code 4001，`errors.rs` 的注释就写着
        // 「购买/抽卡/打赏…余额不足」，`spend_spark` 也回这一枚）——回 1002 等于
        // 告诉会员「你请求发错了」，而真实原因是钱不够；前端按 4001 才给得出
        // 充值引导（buy-button/medal-actions 都以 4001 为兜底）。
        // 具体差额由种页与下载按钮先显示（付费种标价），不靠这句文案承载。
        return Err(DomainError::InsufficientSpark);
    }
    // 买方扣款流水（幂等键含 torrent：同一种子只扣一次，重放安全）
    sqlx::query(
        "INSERT INTO spark_ledger (id, user_id, amount, kind, ref_type, ref_id, idempotency_key, balance_after) \
         VALUES (nextval('spark_ledger_id_seq'), $1, $2, 'torrent_buy', 'torrent', $3, $4, $5)",
    )
    .bind(user_id)
    .bind(-price)
    .bind(torrent_id)
    .bind(format!("torrent-buy:{user_id}:{torrent_id}"))
    .bind(balance - price)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    // 余额快照同事务扣减（P1）：只写流水不扣快照，余额校验读到的一直是旧值，
    // 用户可在小时级重算前的窗口内连续超花，重算后快照变负。
    sqlx::query(
        "UPDATE users SET spark_balance = spark_balance - $2 WHERE id = $1",
    )
    .bind(user_id)
    .bind(price)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    // 发布者入账流水（owner_id 经 torrents FK 保证非空语义；净得 = 价 - 税）
    if let Some(owner) = owner_id {
        let obal: i64 = sqlx::query_scalar(
            "SELECT spark_balance FROM users WHERE id = $1 FOR UPDATE",
        )
        .bind(owner)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?
        .unwrap_or(0);
        sqlx::query(
            "INSERT INTO spark_ledger (id, user_id, amount, kind, ref_type, ref_id, idempotency_key, balance_after) \
             VALUES (nextval('spark_ledger_id_seq'), $1, $2, 'torrent_sell', 'torrent', $3, $4, $5)",
        )
        .bind(owner)
        .bind(net)
        .bind(torrent_id)
        .bind(format!("torrent-sell:{user_id}:{torrent_id}"))
        .bind(obal + net)
        .execute(&mut *tx)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
        sqlx::query(
            "UPDATE users SET spark_balance = spark_balance + $2 WHERE id = $1",
        )
        .bind(owner)
        .bind(net)
        .execute(&mut *tx)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    }
    if tax_amount > 0 {
        sqlx::query(
            "INSERT INTO magic_pool (month, donated_total) VALUES ($1, $2) \
             ON CONFLICT (month) DO UPDATE SET donated_total = magic_pool.donated_total + $2",
        )
        .bind(&month)
        .bind(tax_amount)
        .execute(&mut *tx)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    }
    sqlx::query(
        "INSERT INTO torrent_purchases (user_id, torrent_id, price) \
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
    )
    .bind(user_id)
    .bind(torrent_id)
    .bind(price)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    tx.commit()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(())
}

/// 站点统计（M10 概览，旧站首页口径）
pub async fn site_stats(db: &PgPool) -> DomainResult<serde_json::Value> {
    let users: i64 =
        sqlx::query_scalar("SELECT count(*) FROM users WHERE status < 2")
            .fetch_one(db)
            .await
            .unwrap_or(0);
    let torrents: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM torrents WHERE approval_status = 1",
    )
    .fetch_one(db)
    .await
    .unwrap_or(0);
    let dead: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM torrents WHERE approval_status = 1 AND \
         seeders = 0",
    )
    .fetch_one(db)
    .await
    .unwrap_or(0);
    // sum(bigint) 在 PG 返回 numeric —— sqlx 按 i64 解码必失败，曾配合
    // unwrap_or(0) 把「做种总量」静默归零（首页恒 0.0B）。::bigint 显式收口。
    let seed_size: i64 = sqlx::query_scalar(
        "SELECT COALESCE(sum(t.size), 0)::bigint FROM torrents t \
         JOIN (SELECT DISTINCT torrent_id FROM snatches WHERE seeding) s ON s.torrent_id = t.id",
    )
    .fetch_one(db)
    .await
    .unwrap_or_else(|e| {
        // 统计类查询失败不 500，但必须留痕——静默 0 会让「没数据」与「查挂了」不可分
        tracing::warn!(%e, "site_stats seed_size 查询失败");
        0
    });
    // 0425 等级分布直方图（同类站对标 B 批）：class_id → 人数（含等级名）。
    // 失败静默空表（统计增强不能拖垮主口径）。
    let class_rows: Vec<(i32, i64, String)> = sqlx::query_as(
        "SELECT u.class_id, count(*)::bigint, COALESCE(c.name, '?') \
         FROM users u LEFT JOIN user_classes c ON c.id = u.class_id \
         WHERE u.status < 2 GROUP BY u.class_id, c.name ORDER BY u.class_id",
    )
    .fetch_all(db)
    .await
    .unwrap_or_default();
    Ok(serde_json::json!({
        "users": users, "torrents": torrents, "dead": dead, "seed_size": seed_size,
        "class_dist": class_rows.iter().map(|(cid, n, name)| serde_json::json!({
            "class_id": cid, "name": name, "count": n,
        })).collect::<Vec<_>>(),
    }))
}
