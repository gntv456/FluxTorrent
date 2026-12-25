use super::*;

async fn create_frame(db: &PgPool, price: i32) -> (i32, i64) {
    let fid: i32 = sqlx::query_scalar(
        "INSERT INTO avatar_frames (name, css, price) \
         VALUES ('frame test', '', $1) RETURNING id",
    )
    .bind(price)
    .fetch_one(db)
    .await
    .unwrap();
    let item = sqlx::query_scalar(
        "SELECT item_id FROM avatar_frame_items WHERE frame_id = $1",
    )
    .bind(fid)
    .fetch_one(db)
    .await
    .unwrap();
    (fid, item)
}

async fn current_frame(db: &PgPool, uid: i64) -> Option<i32> {
    sqlx::query_scalar("SELECT id FROM worn_avatar_frames WHERE user_id = $1")
        .bind(uid)
        .fetch_optional(db)
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "requires a disposable migrated local PostgreSQL database"]
async fn avatar_frame_checkout_and_wear() {
    let url = std::env::var("AVATAR_FRAME_TEST_DATABASE_URL").unwrap();
    let db = PgPool::connect(&url).await.unwrap();
    let name = format!("frame-{}", uuid::Uuid::new_v4().simple());
    let uid: i64 = sqlx::query_scalar(
        "INSERT INTO users \
         (username, email, pass_hash, passkey, spark_balance) \
         VALUES ($1, $1 || '@test.invalid', 'x', \
                 gen_random_uuid()::text::char(32), 500) RETURNING id",
    )
    .bind(name)
    .fetch_one(&db)
    .await
    .unwrap();

    let (a, sku_a) = create_frame(&db, 100).await;
    let (b, sku_b) = create_frame(&db, 125).await;
    let (c, sku_c) = create_frame(&db, 400).await;
    let (free, _) = create_frame(&db, 0).await;
    sqlx::query("UPDATE shop_items SET stock_quota = 1 WHERE id = $1")
        .bind(sku_c)
        .execute(&db)
        .await
        .unwrap();
    assert!(equip(&db, uid, Some(a)).await.is_ok());
    let key_a = format!("shop:{uid}:a");
    assert!(buy(&db, uid, sku_a, &key_a).await.is_err());
    assert_eq!(current_frame(&db, uid).await, Some(a));

    let key_b = format!("shop:{uid}:b");
    let (equip_b, _) =
        tokio::join!(equip(&db, uid, Some(b)), buy(&db, uid, sku_b, &key_b),);
    equip_b.unwrap();
    assert_eq!(current_frame(&db, uid).await, Some(b));
    let mut tx = db.begin().await.unwrap();
    lock_user(&mut tx, uid).await.unwrap();
    take_off(&mut tx, uid, sku_a, Some(a)).await.unwrap();
    tx.commit().await.unwrap();
    assert_eq!(current_frame(&db, uid).await, Some(b));

    assert!(matches!(
        equip(&db, uid, Some(c)).await,
        Err(DomainError::InsufficientSpark)
    ));
    let used: i64 =
        sqlx::query_scalar("SELECT stock_used FROM shop_items WHERE id = $1")
            .bind(sku_c)
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(used, 0);
    assert_eq!(current_frame(&db, uid).await, Some(b));
    equip(&db, uid, Some(free)).await.unwrap();
    assert_eq!(current_frame(&db, uid).await, Some(free));
    equip(&db, uid, None).await.unwrap();
    assert_eq!(current_frame(&db, uid).await, None);
    equip(&db, uid, Some(b)).await.unwrap();

    let ledger: Vec<i64> = sqlx::query_scalar(
        "SELECT amount FROM spark_ledger WHERE user_id = $1 ORDER BY amount",
    )
    .bind(uid)
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(ledger, [-125, -100, 0]);
    let orders: Vec<i64> = sqlx::query_scalar(
        "SELECT o.price FROM shop_orders o \
         JOIN shop_freezes f ON f.order_id = o.id \
         WHERE o.user_id = $1 AND o.fulfill_state = 'done' \
           AND o.effect_applied AND f.state = 'consumed' \
           AND f.amount = o.price \
         ORDER BY o.price",
    )
    .bind(uid)
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(orders, [0, 100, 125]);

    sqlx::query(
        "UPDATE user_dressups SET expires_at = now() - interval '1 day' \
         WHERE user_id = $1 AND item_id = $2",
    )
    .bind(uid)
    .bind(sku_b)
    .execute(&db)
    .await
    .unwrap();
    assert_eq!(current_frame(&db, uid).await, None);

    sqlx::query("UPDATE avatar_frames SET price = 10 WHERE id = $1")
        .bind(c)
        .execute(&db)
        .await
        .unwrap();
    let key_c = format!("shop:{uid}:replay");
    let bought = buy(&db, uid, sku_c, &key_c).await.unwrap();
    assert_eq!(bought["price"], 10);
    let replay = buy(&db, uid, sku_c, &key_c).await.unwrap();
    assert_eq!(replay["replayed"], true);
    assert!(buy(&db, uid, sku_b, &key_c).await.is_err());
    assert_eq!(current_frame(&db, uid).await, None);
}

#[tokio::test]
#[ignore = "requires a disposable migrated local PostgreSQL database"]
async fn avatar_frame_delete_guard_rejects_unworn_live_entitlement() {
    let url = std::env::var("AVATAR_FRAME_TEST_DATABASE_URL").unwrap();
    let db = PgPool::connect(&url).await.unwrap();
    let (fid, sku) = create_frame(&db, 100).await;
    let name = format!("guard-{}", uuid::Uuid::new_v4().simple());
    let uid: i64 = sqlx::query_scalar(
        "INSERT INTO users \
         (username, email, pass_hash, passkey, spark_balance) \
         VALUES ($1, $1 || '@test.invalid', 'x', \
                 gen_random_uuid()::text::char(32), 500) RETURNING id",
    )
    .bind(&name)
    .fetch_one(&db)
    .await
    .unwrap();
    let key = format!("shop:{uid}:guard");
    buy(&db, uid, sku, &key).await.unwrap();
    let wearing: bool = sqlx::query_scalar(
        "SELECT wearing FROM user_dressups WHERE user_id = $1 AND item_id = $2",
    )
    .bind(uid)
    .bind(sku)
    .fetch_one(&db)
    .await
    .unwrap();
    assert!(!wearing, "未佩戴的权益也必须拦住删除");

    let mut tx = db.begin().await.unwrap();
    let err = super::delete_guard::delete_frame(&mut tx, fid)
        .await
        .unwrap_err();
    assert!(err.to_string().contains(&fid.to_string()));
    tx.rollback().await.unwrap();
    let alive: i64 =
        sqlx::query_scalar("SELECT count(*) FROM avatar_frames WHERE id = $1")
            .bind(fid)
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(alive, 1, "拒绝必须不改框也不清权益");

    sqlx::query(
        "UPDATE user_dressups SET expires_at = now() - interval '1 minute' \
         WHERE user_id = $1 AND item_id = $2",
    )
    .bind(uid)
    .bind(sku)
    .execute(&db)
    .await
    .unwrap();
    let mut tx = db.begin().await.unwrap();
    super::delete_guard::delete_frame(&mut tx, fid)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    let alive: i64 =
        sqlx::query_scalar("SELECT count(*) FROM avatar_frames WHERE id = $1")
            .bind(fid)
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(alive, 0, "过期权益不应阻止清理旧框");
}

#[tokio::test]
#[ignore = "requires a disposable migrated local PostgreSQL database"]
async fn avatar_frame_pack_delete_guard_rejects_owned_frame() {
    let url = std::env::var("AVATAR_FRAME_TEST_DATABASE_URL").unwrap();
    let db = PgPool::connect(&url).await.unwrap();
    let (victim, sku) = create_frame(&db, 100).await;
    let keep: Vec<i32> = sqlx::query_scalar(
        "SELECT id FROM avatar_frames WHERE id <> $1 ORDER BY id",
    )
    .bind(victim)
    .fetch_all(&db)
    .await
    .unwrap();
    let name = format!("packguard-{}", uuid::Uuid::new_v4().simple());
    let uid: i64 = sqlx::query_scalar(
        "INSERT INTO users \
         (username, email, pass_hash, passkey, spark_balance) \
         VALUES ($1, $1 || '@test.invalid', 'x', \
                 gen_random_uuid()::text::char(32), 500) RETURNING id",
    )
    .bind(&name)
    .fetch_one(&db)
    .await
    .unwrap();
    buy(&db, uid, sku, &format!("shop:{uid}:packguard"))
        .await
        .unwrap();
    let mut tx = db.begin().await.unwrap();
    let err = super::delete_guard::delete_absent_frames(&mut tx, &keep)
        .await
        .unwrap_err();
    assert!(err.to_string().contains(&victim.to_string()));
    tx.rollback().await.unwrap();
    let alive: i64 =
        sqlx::query_scalar("SELECT count(*) FROM avatar_frames WHERE id = $1")
            .bind(victim)
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(alive, 1, "素材包拒绝时不得删掉拥有中的框");
}
