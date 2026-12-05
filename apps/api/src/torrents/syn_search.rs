//! 同义词检索（E9）：site_terms 替换词 → 规范词的搜索扩展。
//! 模式字符白名单（字母数字/CJK/空白），其余字符整条丢弃——LIKE 通配与
//! 引号不可能进入 SQL；上限 5 条防规则库撑爆查询。无命中时零改动。

use sqlx::PgPool;

/// 搜索词（或其前缀）命中 site_terms.replacement 时，返回对应 canonical 的
/// LIKE 模式。
pub(super) async fn synonym_patterns(
    db: &PgPool,
    search: Option<&str>,
    exact: bool,
) -> Vec<String> {
    let Some(q) = search.map(str::trim).filter(|s| !s.is_empty()) else {
        return Vec::new();
    };
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT canonical, replacement FROM site_terms \
         WHERE enabled LIMIT 200",
    )
    .fetch_all(db)
    .await
    .unwrap_or_default();
    let safe = |s: &str| {
        !s.is_empty()
            && s.chars().all(|c| c.is_alphanumeric() || c.is_whitespace())
    };
    let mut out: Vec<String> = Vec::new();
    for (canonical, replacement) in rows {
        // 命中：搜索词包含整条替换词，或替换词以 ≥2 字符的搜索词为前缀
        let hit = q.contains(&replacement)
            || (replacement.len() > 2
                && replacement.starts_with(q)
                && q.len() >= 2);
        if !hit || !safe(&canonical) || canonical == q {
            continue;
        }
        let pat = if exact {
            canonical.clone()
        } else {
            format!("%{}%", canonical)
        };
        if !out.contains(&pat) {
            out.push(pat);
        }
        if out.len() >= 5 {
            break;
        }
    }
    out
}

/// 把同义词模式拼成 OR 段（无模式返回空串）。模式经白名单，可安全内联。
/// `short`（0476 分层搜索）：pg_trgm 三字索引对 <3 字符 pattern 不可用——
/// 短词（常见中文 2 字词）只搜标题+副标题（12MB，毫秒级）；≥3 字符走全字段
/// （trgm GIN 覆盖 descr）。**逐 pattern 判长短**（2026-12-05 修）：旧版按
/// 「首个 pattern」一刀切，同义词长、主词短时主词被拖进全字段分支。
pub(super) fn build_syn_pred(
    pats: &[String],
    search_area: Option<i32>,
    esc: &str,
    _short: bool,
) -> String {
    if pats.is_empty() {
        return String::new();
    }
    let likes: Vec<String> = pats
        .iter()
        .flat_map(|p| {
            let short = p.trim_matches('%').chars().count() < 3;
            let cols: &[&str] = if short {
                &["t.name", "t.small_descr"]
            } else {
                match search_area.unwrap_or(0) {
                    1 | 4 => &["t.small_descr", "t.descr"],
                    _ => &["t.name", "t.small_descr", "t.descr"],
                }
            };
            cols.iter()
                .map(move |c| format!("{c} ILIKE '{p}'{esc}"))
                .collect::<Vec<_>>()
        })
        .collect();
    format!(" OR ({})", likes.join(" OR "))
}

/// 搜索词可见字符数（去掉 LIKE 通配后）< 3 即短词。
pub(super) fn is_short_search(search: Option<&str>) -> bool {
    search
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|q| q.trim_matches('%').chars().count() < 3)
        .unwrap_or(false)
}

/// 标签命中谓词（0497：tag 参与搜索）。⚠️ 必须以**集合成员**形态出现，
/// 不能作为 OR 链里的 EXISTS 项——见 `semi_join_pred`。
fn tag_hits(esc: &str) -> String {
    format!(
        "SELECT tg.torrent_id FROM tags tg \
         JOIN tag_dict td ON td.id = tg.tag_id \
         WHERE td.name ILIKE $6{esc}"
    )
}

/// 「文本列命中 ∪ 标签命中」的半连接谓词，保持 `AND (...)` 片段形态
/// 以便与其它维度谓词并列。
///
/// ⚠️ 为什么不是 OR 链（2026-12-05 发版后复查修正）：上一版把 files 子查询
/// 摘走后，仍把 tags 的 EXISTS 留在 OR 链里，并据「tag_dict 只有个位数行、
/// 只花 1 个缓冲页」判断它无害——**判断错了**。OR 链里只要有任何子查询，
/// PG 就无法把整组 OR 转成 BitmapOr，name/small_descr/descr 三个 trgm
/// 索引全部作废、退化为 torrents 全表扫（主站实测 `冰川时代` 28,657 缓冲页
/// / 2.0s）。改成 `t.id IN (文本命中 UNION 标签命中)` 后各分支独立走索引
/// （同词 237 页 / 1.8ms），结果集经主站比对逐 id 零差异。
/// 内层子查询沿用别名 `t`（遮蔽外层），使同义词段 `{syn_pred}` 的 `t.` 引用
/// 无需改写即落到内层。
fn semi_join_pred(cols: &[&str], syn_pred: &str, esc: &str) -> String {
    let text = cols
        .iter()
        .map(|c| format!("{c} ILIKE $6{esc}"))
        .collect::<Vec<_>>()
        .join(" OR ");
    format!(
        "AND ($6::text IS NULL OR t.id IN \
           (SELECT t.id FROM torrents t WHERE {text}{syn_pred} \
            UNION {tags}))",
        tags = tag_hits(esc)
    )
}

/// 主搜索谓词 + 同义词扩展段（E9 合成出口）：无同义词命中时输出与
/// 原谓词逐字节一致，零行为变化。返回 (谓词, 是否短词模式)。
///
/// 搜索范围（2026-12-05 三阶段 P0-2）：默认 0 = 标题/副标/简介 + 标签；
/// 文件名（files 383 万行）仅 `search_area=5` 显式搜索。文本列与标签各自
/// 走索引后再合并，见 `semi_join_pred`。
pub(crate) async fn search_pred_with_syn(
    db: &PgPool,
    search: Option<&str>,
    search_area: Option<i32>,
    exact: bool,
    esc: &str,
) -> (String, bool) {
    let pats = synonym_patterns(db, search, exact).await;
    let short = is_short_search(search);
    let syn_pred = build_syn_pred(&pats, search_area, esc, short);
    let pred = match search_area.unwrap_or(0) {
        1 => format!(
            "AND ($6::text IS NULL OR t.small_descr ILIKE $6{esc} \
             OR t.descr ILIKE $6{esc}){syn_pred}"
        ),
        3 => format!("AND ($6::text IS NULL OR u.username ILIKE $6{esc})"),
        5 => format!(
            // 文件名单区（显式）：files.path 子查询只在这里出现
            "AND ($6::text IS NULL OR t.id IN \
               (SELECT torrent_id FROM files \
                WHERE path ILIKE $6{esc})){syn_pred}"
        ),
        4 => format!(
            // P-436（批二百一十一）：搜索的 IMDb 分支原先读 `media_info->>'imdb'`，
            // 而写入口（upload_ids.rs:125 `jsonb_build_object('imdb_id', …)`）塞的
            // 是 `imdb_id` 键——**现网 `media_info->>'imdb'` 零行**，等于拿一把不存
            // 在的钥匙开锁；`imdb_id` 列（interact.rs:87 编辑口写的）也没有读者。
            // 站内其它读处早就是规范形：works_sql.rs:36
            // `COALESCE(NULLIF(t.imdb_id,''), media_info->>'imdb_id')`。这里向它看齐，
            // 并把旧的 `imdb` 键留在末尾做历史兼容。属 P-426 同族：同一字段多处落库、
            // 只有一处有读者。
            "AND ($6::text IS NULL OR \
             COALESCE(NULLIF(t.imdb_id, ''), t.media_info->>'imdb_id', \
             t.media_info->>'imdb') ILIKE $6{esc} \
             OR t.descr ILIKE $6{esc}){syn_pred}"
        ),
        _ if short => {
            semi_join_pred(&["t.name", "t.small_descr"], &syn_pred, esc)
        }
        // 0497 tag 入搜索（产品体检 A5：tag 不参与命中——用户打的知识维度
        // 标签搜不到）。标签命中以集合成员并入，见 semi_join_pred。
        // files.path 子查询已摘到 search_area=5（见函数头注释）。
        _ => semi_join_pred(
            &["t.name", "t.small_descr", "t.descr"],
            &syn_pred,
            esc,
        ),
    };
    (pred, short)
}

#[cfg(test)]
mod tests {
    use super::build_syn_pred;

    /// 拼装形状：默认范围三列 OR、整体带 OR 前缀（样例须 ≥3 字符才进全字段）
    #[test]
    fn syn_pred_shape() {
        let p = build_syn_pred(&["%种子大全%".into()], None, "", false);
        assert!(p.contains("t.name ILIKE '%种子大全%'"));
        assert!(p.contains("t.small_descr ILIKE '%种子大全%'"));
        assert!(p.contains("t.descr ILIKE '%种子大全%'"));
        assert!(p.starts_with(" OR ("));
    }

    /// 范围 1（副题/简介）不搜标题
    #[test]
    fn syn_pred_area1_skips_name() {
        let p = build_syn_pred(&["%xyz%".into()], Some(1), "", false);
        assert!(!p.contains("t.name"));
    }

    #[test]
    fn empty_patterns_empty_pred() {
        assert_eq!(build_syn_pred(&[], None, "", false), "");
    }

    /// 0476 分层：短词只搜标题+副标题（descr 是 700MB 全表扫的元凶）
    #[test]
    fn syn_pred_short_skips_descr() {
        let p = build_syn_pred(&["%数学%".into()], None, "", true);
        assert!(p.contains("t.name ILIKE '%数学%'"));
        assert!(!p.contains("t.descr"));
        let long = build_syn_pred(&["%新概念英语%".into()], None, "", false);
        assert!(long.contains("t.descr"));
    }

    /// 逐 pattern 判长短：同义词长、主词短时短词不进 descr
    #[test]
    fn syn_pred_short_is_per_pattern() {
        let p = build_syn_pred(
            &["%数学%".into(), "%新概念英语%".into()],
            None,
            "",
            false,
        );
        assert!(!p.contains("t.descr ILIKE '%数学%'"));
        assert!(p.contains("t.descr ILIKE '%新概念英语%'"));
    }

    /// 2026-12-05 P0-2：短词判定看搜索词本身，不依赖同义词命中
    #[test]
    fn short_search_judged_by_query_not_synonyms() {
        assert!(super::is_short_search(Some("耀眼")));
        assert!(super::is_short_search(Some(" %耀眼% ")));
        assert!(!super::is_short_search(Some("万事顺利")));
        assert!(!super::is_short_search(None));
        assert!(!super::is_short_search(Some("   ")));
    }

    /// 发版后复查修正：标签命中必须是集合成员，OR 链里不得有任何子查询
    /// （有则 trgm 索引全部作废、全表扫）
    #[test]
    fn semi_join_keeps_subqueries_out_of_or_chain() {
        let full = super::semi_join_pred(
            &["t.name", "t.small_descr", "t.descr"],
            "",
            " ESCAPE chr(92)",
        );
        let short = super::semi_join_pred(&["t.name", "t.small_descr"], "", "");
        for p in [&full, &short] {
            assert!(p.starts_with("AND ($6::text IS NULL OR t.id IN ("));
            assert!(p.contains(" UNION SELECT tg.torrent_id FROM tags tg"));
            assert!(!p.contains("EXISTS"));
            // 文本列的 OR 组不含子查询：tag 子查询只出现在 UNION 之后
            let (text, _) = p.split_once(" UNION ").expect("union");
            assert!(!text.contains("SELECT tg."));
        }
        // 列集：全字段三列 / 短词两列
        assert!(full.contains("t.descr ILIKE $6"));
        assert!(!short.contains("t.descr"));
    }

    /// 同义词段挂在文本列 OR 组之后，仍在内层子查询里
    #[test]
    fn semi_join_places_syn_pred_inside_text_arm() {
        let p = super::semi_join_pred(
            &["t.name", "t.small_descr", "t.descr"],
            " OR (t.name ILIKE '%x%')",
            "",
        );
        let syn = p.find("OR (t.name ILIKE '%x%')").expect("syn");
        let uni = p.find(" UNION ").expect("union");
        assert!(syn < uni, "同义词段必须在 UNION 之前（文本分支内）");
    }
}
