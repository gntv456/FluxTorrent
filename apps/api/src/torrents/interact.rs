//! 种子互动（M03）：评论/感谢/收藏。
//! 从 torrents.rs 按域拆出。

use sqlx::PgPool;

use crate::errors::{DomainError, DomainResult};

/// 种子编辑（NP takeedit.php 作者口径）：name/small_descr/descr/anonymous/category/medium/grade/edition
/// 普通作者修改后回退到待审核（approval_status=0），走审核流重新过审；
/// 0170 例外：staff 管理通道（编辑他人）与 ≥ 免审等级的作者本人
/// （upload_auto_approve_class，缺省 92 论坛版主）编辑后保持原审核状态
/// ——「版主以上免审核」同样覆盖编辑口。返回 true = 编辑后未回退待审。
pub struct TorrentEdit<'a> {
    pub name: Option<&'a str>,
    pub small_descr: Option<&'a str>,
    pub descr: Option<&'a str>,
    pub anonymous: Option<bool>,
    pub category_id: Option<i32>,
    pub medium_id: Option<i32>,
    pub grade_id: Option<i32>,
    pub edition_id: Option<i32>,
    /// IMDB id（0150：后台/编辑表单直填；TT+7~8 位数字，空串清空）
    pub imdb_id: Option<&'a str>,
    /// 封面外链（0173 编辑同步发布能力）：None=不动，Some("")=清除，Some(url)=写入
    pub poster: Option<&'a str>,
    /// MediaInfo 全文（0173 编辑同步发布能力）：None=不动，Some("")=清除，Some(text)=写入
    pub mediainfo: Option<&'a str>,
    /// NFO 全文：此前只有发布口能写（nfo 列），传错只能删重发。
    /// 三态同 poster/mediainfo：None=不动，Some("")=清除，Some(text)=写入
    pub nfo: Option<&'a str>,
}

pub async fn edit_torrent(
    db: &PgPool,
    torrent_id: i64,
    editor: (i64, i16), // (user_id, class_id)
    e: &TorrentEdit<'_>,
) -> DomainResult<bool> {
    let owner: Option<i64> =
        sqlx::query_scalar("SELECT owner_id FROM torrents WHERE id = $1")
            .bind(torrent_id)
            .fetch_optional(db)
            .await
            .map_err(|err| DomainError::Internal(err.into()))?
            .flatten();
    let Some(owner_id) = owner else {
        return Err(DomainError::NotFound(torrent_id));
    };
    // 0159 阈值化：作者本人恒可编辑自己的；管他人的按站点设定
    // torrent_edit_class（缺省 94 管理员）
    if owner_id != editor.0 {
        let threshold = super::manage_perm::edit_threshold(db).await;
        if editor.1 < threshold {
            return Err(DomainError::Forbidden);
        }
    }
    // 0170：编辑他人（staff 管理通道，能走到这里即已过阈值校验）或
    // 作者本人等级 ≥ 免审阈值 → 保持原审核状态；其余回退待审。
    // 被拒（2）种子被高权限编辑时保持 2 —— 状态流转统一走审核台 approve/reject。
    let keep_status = if owner_id != editor.0 {
        true
    } else {
        editor.1 >= super::manage_perm::auto_approve_threshold(db).await
    };
    // 回退待审时同步清 approved_at（P1-1 对齐）：过审时间戳只属于
    // approval_status=1 的行，否则 worker 的泄露检测会拿旧时间戳
    // 对新一轮审核周期误判。
    //
    // 这段 SQL 里不许出现 Rust 风格的 `//`：Postgres 把 `//` 当整除
    // 运算符，整条 UPDATE 直接 syntax error —— 2026-10-10 实测种子编辑
    // 口 PUT /torrents/{id} 100% 500（注释被粘进 r#"…"# 内部）。
    // 串内注释一律用 `--`，或干脆提到 Rust 侧。
    let n = sqlx::query(
        r#"
        UPDATE torrents SET
            name = COALESCE($2, name),
            small_descr = COALESCE($3, small_descr),
            descr = COALESCE($4, descr),
            anonymous = COALESCE($5, anonymous),
            category_id = COALESCE($6, category_id),
            medium_id = COALESCE($7, medium_id),
            grade_id = COALESCE($8, grade_id),
            edition_id = COALESCE($9, edition_id),
            -- $10 是 IMDb 三态：NULL=不动，''=清空，其余=写入。
            -- 用 COALESCE 的话空串清不掉（'' 非 NULL 会被直接写入），
            -- 所以清空要落回 NULL。
            imdb_id = CASE WHEN $10::text IS NULL THEN imdb_id
                           ELSE NULLIF($10::text, '') END,
            approval_status = CASE WHEN $11::bool
                THEN approval_status ELSE 0 END,
            approved_at = CASE WHEN $11::bool OR approval_status <> 1
                THEN approved_at ELSE NULL END,
            -- 基值必须先归一为对象：JSON null/字符串/数字是「标量」，
            -- COALESCE(标量,'{}') 不生效（JSON null 不是 SQL NULL），合并/摘键
            -- 会撞「cannot delete from scalar」或拼成数组写坏列（2026-12-08 实测）。
            media_info = CASE
                WHEN $12::text IS NULL AND $13::text IS NULL THEN media_info
                ELSE (CASE WHEN jsonb_typeof(media_info) = 'object'
                           THEN media_info ELSE '{}'::jsonb END)
                     || CASE WHEN $12::text IS NULL THEN '{}'::jsonb
                             WHEN $12::text = ''
                                 THEN jsonb_build_object('poster', NULL)
                             ELSE jsonb_build_object('poster', $12::text) END
                     || CASE WHEN $13::text IS NULL THEN '{}'::jsonb
                             WHEN $13::text = ''
                                 THEN jsonb_build_object('mediainfo', NULL)
                             ELSE jsonb_build_object('mediainfo', $13::text) END
            END,
            -- $14 = NFO 三态（NULL 不动 / '' 清空 / 其余写入）
            nfo = COALESCE($14, nfo),
            mtime = now()
        WHERE id = $1
        "#,
    )
    .bind(torrent_id)
    .bind(e.name)
    .bind(e.small_descr)
    .bind(e.descr)
    .bind(e.anonymous)
    .bind(e.category_id)
    .bind(e.medium_id)
    .bind(e.grade_id)
    .bind(e.edition_id)
    .bind(e.imdb_id)
    .bind(keep_status)
    .bind(e.poster)
    .bind(e.mediainfo)
    .bind(e.nfo)
    .execute(db)
    .await
    .map_err(|err| crate::errors::db_to_domain(err, "分类/媒介/学段/版本"))?
    .rows_affected();
    if n == 0 {
        return Err(DomainError::NotFound(torrent_id));
    }
    // 管理通道改他人种子必须逐种留痕（0285）：staff 编辑保持原审核状态（0170 口径），
    // 而此前只写 audit_log、不写 torrent_operation_logs —— 在线种子的标题/描述/分类
    // 被改写后，审核台与 /admin/torrent-ops 两端都看不出发生过什么。
    if owner_id != editor.0 {
        let _ = sqlx::query(
            "INSERT INTO torrent_operation_logs \
             (torrent_id, operator_id, action, detail) \
             VALUES ($1, $2, 'staff_edit_keep_approved', $3)",
        )
        .bind(torrent_id)
        .bind(editor.0)
        .bind(serde_json::json!({
            "owner_id": owner_id,
            "editor_class": editor.1,
        }))
        .execute(db)
        .await;
    }
    Ok(keep_status)
}

/// 种子软删除（NP delete.php 口径）：staff 或作者本人（未过审的可直接删；已过审的作者删除需 staff）
pub async fn delete_torrent(
    db: &PgPool,
    torrent_id: i64,
    actor: (i64, i16),
) -> DomainResult<()> {
    let row: Option<(Option<i64>, i16)> = sqlx::query_as(
        "SELECT owner_id, approval_status FROM torrents WHERE id = $1",
    )
    .bind(torrent_id)
    .fetch_optional(db)
    .await
    .map_err(|err| DomainError::Internal(err.into()))?;
    let Some((owner_id, approval)) = row else {
        return Err(DomainError::NotFound(torrent_id));
    };
    let is_owner = owner_id == Some(actor.0);
    // 0159 阈值化：删他人的按站点设定 torrent_delete_class（缺省 94 管理员）；
    // 作者只能删自己未过审（pending/rejected）的种子
    let can_manage = super::manage_perm::delete_threshold(db).await;
    let staff_ok = actor.1 >= can_manage;
    if !staff_ok && !(is_owner && approval != 1) {
        return Err(DomainError::Forbidden);
    }
    // 软删 + 清理关联促销（审计修复：促销残留会被计费/H&R 豁免回查误命中）
    let mut tx = db
        .begin()
        .await
        .map_err(|err| DomainError::Internal(err.into()))?;
    sqlx::query(
        "UPDATE torrents SET approval_status = 3, mtime = now() WHERE id = $1",
    )
    .bind(torrent_id)
    .execute(&mut *tx)
    .await
    .map_err(|err| DomainError::Internal(err.into()))?;
    sqlx::query("DELETE FROM promotions WHERE torrent_id = $1")
        .bind(torrent_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| DomainError::Internal(err.into()))?;
    tx.commit()
        .await
        .map_err(|err| DomainError::Internal(err.into()))?;
    Ok(())
}

/// 恢复软删种子（approval_status 3 → 0 待审）：此前误删后只能直连数据库手工修数。
pub async fn restore_torrent(db: &PgPool, torrent_id: i64) -> DomainResult<()> {
    let n = sqlx::query(
        "UPDATE torrents SET approval_status = 0, \
         deny_reason_id = NULL, deny_note = NULL, \
         mtime = now() WHERE id = $1 AND approval_status = 3",
    )
    .bind(torrent_id)
    .execute(db)
    .await
    .map_err(|err| DomainError::Internal(err.into()))?
    .rows_affected();
    if n == 0 {
        return Err(DomainError::NotFound(torrent_id));
    }
    Ok(())
}

/// 豆瓣/TMDB 条目落库（编辑对齐发布页 metaIds 2026-11-20 批）：
/// 与发种 `publish_http::upload_ids::persist` 同形状——`jsonb ||` 顶层合并
/// （jsonb_set 中间层不存在会静默不建，0328 事故教训）；TMDB 有链接存原
/// 链接（作品页精确跳转），裸编号落 movie 路径兜底。
/// 三态（与 imdb_id 同口径）：None = 不动；Some("") = 清空（显式摘键）；
/// Some(值) = 写入。两栏全 None 不白跑。
pub async fn edit_meta_ids(
    db: &PgPool,
    torrent_id: i64,
    douban_id: Option<&str>,
    tmdb_id: Option<&str>,
    tmdb_url: Option<&str>,
) -> DomainResult<()> {
    if douban_id.is_none() && tmdb_id.is_none() {
        return Ok(());
    }
    // ⚠ 清空必须显式摘键：旧写法「空串滤成 NULL → strip_nulls 让键消失」
    // 只是让**待合并的对象**里没有这个键，`旧值 || {}` 等于什么都没做——
    // 用户在编辑页清空豆瓣，保存回 200，库里旧编号原样留着（2026-12-08
    // 编辑保存回归实测）。
    let clear_douban = douban_id == Some("");
    let clear_tmdb = tmdb_id == Some("");
    sqlx::query(
        // 禁用 Rust `\` 续行：反斜杠会把行首缩进空格一并吞掉，
        // 拼出 `SETmedia_info` 这种语法错（2026-12-07 实测编辑口
        // PUT /torrents/{id} 100% 500）。SQL 串内折行一律写满整行。
        "UPDATE torrents SET \
         media_info = ((CASE WHEN jsonb_typeof(media_info) = 'object' \
                              THEN media_info ELSE '{}'::jsonb END) \
           - CASE WHEN $5::bool THEN ARRAY['douban_id'] \
                  ELSE ARRAY[]::text[] END \
           - CASE WHEN $6::bool THEN ARRAY['tmdb_id', 'tmdb_url'] \
                  ELSE ARRAY[]::text[] END) \
           || jsonb_strip_nulls(jsonb_build_object(\
             'douban_id', $2::text,\
             'tmdb_id', $3::text,\
             'tmdb_url', $4::text)), \
         mtime = now() WHERE id = $1",
    )
    .bind(torrent_id)
    .bind(douban_id.filter(|s| !s.is_empty()))
    .bind(tmdb_id.filter(|s| !s.is_empty()))
    .bind(tmdb_url.filter(|s| !s.is_empty()))
    .bind(clear_douban)
    .bind(clear_tmdb)
    .execute(db)
    .await
    .map_err(|err| DomainError::Internal(err.into()))?;
    Ok(())
}

/// 发布者 H&R 分成开关（0424 单向 opt-in 的编辑补口）：false = 只摘
/// publisher_enabled 键（回站点缺省），true = 写入。只动该键，不动
/// hr_policy 其余键（enabled/days/seed_hours 是执法配置）。
pub async fn edit_hr_punish(
    db: &PgPool,
    torrent_id: i64,
    on: bool,
) -> DomainResult<()> {
    let q = if on {
        // 同 edit_meta_ids：`\` 续行吞空格，折行处必须带行尾空格兜住词界
        "UPDATE torrents SET hr_policy = \
         (CASE WHEN jsonb_typeof(hr_policy) = 'object' \
               THEN hr_policy ELSE '{}'::jsonb END) || \
         jsonb_build_object('publisher_enabled', true), \
         mtime = now() WHERE id = $1"
    } else {
        "UPDATE torrents SET hr_policy = \
         (CASE WHEN jsonb_typeof(hr_policy) = 'object' \
               THEN hr_policy ELSE '{}'::jsonb END) - 'publisher_enabled', \
         mtime = now() WHERE id = $1"
    };
    sqlx::query(q)
        .bind(torrent_id)
        .execute(db)
        .await
        .map_err(|err| DomainError::Internal(err.into()))?;
    Ok(())
}
