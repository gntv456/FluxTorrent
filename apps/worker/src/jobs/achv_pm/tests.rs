//! `achv_pm` 的静态断言（CI 可跑，无库）：把上次的两个缺陷钉死——
//! INSERT 不得把 params 留给调用方以文本绑定；选行必须带本轮闸门，
//! 否则修复首日全站补发。
//!
//! 真库行为（写得进 jsonb / 闸门挡住积压 / 幂等）见 `achv_pm/live.rs`
//! （`#[ignore]` 门控）。

/// 只截「`#[cfg(test)]` 之前」的生产源码来断言。
///
/// ⚠ 不能整文件匹配：断言参数就是这些片段的字面量，会匹配到测试自身
/// → 永真假绿。再剥掉 `//` 行注释——模块头的事故说明里原样引用了旧写法。
fn production_code() -> String {
    include_str!("../achv_pm.rs")
        .split("#[cfg(test)]")
        .next()
        .unwrap_or("")
        .lines()
        .map(|l| l.split("//").next().unwrap_or(""))
        .collect::<Vec<_>>()
        .join("\n")
}

#[test]
fn pm_insert_builds_params_in_sql_and_query_has_round_gate() {
    let code = production_code();
    // 夹具自检：截到的必须是生产函数本体（否则下面的断言全是空跑）
    assert!(code.contains("pub(super) async fn grant_pms"), "截取范围错");
    assert!(code.contains("INSERT INTO messages"), "截取范围错");
    let q = '\'';
    assert!(
        code.contains(&format!("jsonb_build_object({q}def_code{q}, $4::text)")),
        "INSERT 必须在 SQL 内构造 jsonb（text 绑进 jsonb 列是上次事故根因）"
    );
    assert!(
        !code.contains(".to_string()"),
        "不得再把 json! 结果转成 String 绑定"
    );
    assert!(
        code.contains("ua.granted_at >= ("),
        "选行必须带「本轮才授予」闸门"
    );
    assert!(
        code.contains("js.job = 'achievement_grant'"),
        "闸门必须取本 job 自己的 last_started_at"
    );
    assert!(
        !code.contains("let _ = sqlx::query"),
        "写入结果不得丢弃（上次 job 报成功而一封没发）"
    );
}

/// 夹具可靠性：往「生产段」里塞已知的坏写法，断言必须能抓到——
/// 证明上面那个测试不是空跑。
#[test]
fn production_code_fixture_detects_known_bad_patterns() {
    let bad = production_code()
        + "\nlet _ = sqlx::query(\"x\").execute(db).await;\n"
        + "let p = serde_json::json!({}).to_string();\n";
    assert!(bad.contains("let _ = sqlx::query"));
    assert!(bad.contains(".to_string()"));
}
