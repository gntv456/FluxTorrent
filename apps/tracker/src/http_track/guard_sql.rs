//! passkey → 用户快照 SQL（从 guard.rs 按域拆出，行数门 300）。
//!
//! ⚠️ 不要改回 `FROM user_by_passkey`（2026-12-05 三阶段复查修正）：
//! 该视图是 `users UNION ALL users(旧钥宽限)`。`users.passkey` 是
//! character(32)（bpchar），Rust 按 String 绑定成 text，PG 把谓词改写为
//! `(passkey)::text = $1`——带转型的条件无法下推进 UNION，于是每条
//! announce 的缓存未命中都把 users 全表扫一遍（主站实测 4,750 缓冲页 /
//! 9ms × 5.5 万次 = PG 执行时间的 15%）。
//! 现写法：手工展开 UNION，**每段各自带 passkey 谓词**并显式转
//! `::bpchar(32)`，两段都走唯一索引（实测 10 页 / 0.16ms）。列类型与
//! bpchar「尾随空格不敏感」的比较语义保持原样（库里有 13 位旧钥与带
//! 尾随空格的行，改列类型会改变它们的匹配结果）。
//! 视图本体不动（0302 的不变式：passkey → 人的判据只此一处）；本常量与
//! 视图定义（0308）必须同步修改。

/// 列序：(id, download_enabled, suspended, class_id, uploaded, downloaded,
/// age_days, in_ratio_watch, min_ratio, min_age_days)——与
/// `resolve_passkey_cached` 的元组类型一一对应。
pub(super) const PASSKEY_LOOKUP_SQL: &str = "\
SELECT * FROM ( \
    SELECT u.id, u.download_enabled, u.suspended, u.class_id, \
           COALESCE(u.uploaded, 0)::bigint AS uploaded, \
           COALESCE(u.downloaded, 0)::bigint AS downloaded, \
           COALESCE( \
             (EXTRACT(EPOCH FROM (now() - u.created_at))::bigint \
                 / 86400)::bigint, -1)::bigint AS age_days, \
           COALESCE(u.ratio_watch_until > now(), FALSE) AS in_watch, \
           COALESCE(uc.min_ratio, 0)::float8 AS min_ratio, \
           COALESCE(uc.min_age_days, 0)::bigint AS min_age_days \
      FROM users u \
      LEFT JOIN user_classes uc ON uc.id = u.class_id \
     WHERE u.passkey = $1::bpchar(32) AND u.status < 2 \
    UNION ALL \
    SELECT u.id, u.download_enabled, u.suspended, u.class_id, \
           COALESCE(u.uploaded, 0)::bigint, \
           COALESCE(u.downloaded, 0)::bigint, \
           COALESCE( \
             (EXTRACT(EPOCH FROM (now() - u.created_at))::bigint \
                 / 86400)::bigint, -1)::bigint, \
           COALESCE(u.ratio_watch_until > now(), FALSE), \
           COALESCE(uc.min_ratio, 0)::float8, \
           COALESCE(uc.min_age_days, 0)::bigint \
      FROM users u \
      LEFT JOIN user_classes uc ON uc.id = u.class_id \
     WHERE u.passkey_prev = $1::bpchar(32) \
       AND u.passkey_prev IS NOT NULL \
       AND u.passkey_prev_until IS NOT NULL \
       AND u.passkey_prev_until > now() \
       AND u.status < 2 \
) u";

#[cfg(test)]
mod tests {
    use super::*;

    /// 两段各自带 passkey 谓词且转 bpchar——缺任一项都会退回全表扫
    #[test]
    fn passkey_lookup_pushes_predicate_into_each_union_arm() {
        assert!(PASSKEY_LOOKUP_SQL.contains("u.passkey = $1::bpchar(32)"));
        assert!(PASSKEY_LOOKUP_SQL.contains("u.passkey_prev = $1::bpchar(32)"));
        // 不再经由视图：视图不下推正是本常量存在的原因
        assert!(!PASSKEY_LOOKUP_SQL.contains("user_by_passkey"));
        // 旧钥宽限窗三条件与视图定义（0308）一致
        let until = "u.passkey_prev_until";
        assert!(PASSKEY_LOOKUP_SQL.contains("u.passkey_prev IS NOT NULL"));
        assert!(PASSKEY_LOOKUP_SQL.contains(&format!("{until} IS NOT NULL")));
        assert!(PASSKEY_LOOKUP_SQL.contains(&format!("{until} > now()")));
        // 两段状态过滤一致
        assert_eq!(PASSKEY_LOOKUP_SQL.matches("u.status < 2").count(), 2);
    }
}
