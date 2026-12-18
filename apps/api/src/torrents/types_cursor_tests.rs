//! 列表游标（`ListCursor`）单元测试。
//! 2026-12-18 从 torrents/types.rs 拆出：rustfmt 要求 `TorrentRow` 的两处
//! `#[sqlx(default)]` 字段各占一行，而 line_limit 基线不许变长——按仓库
//! 纪律「超限文件拆件、不抬基线」把测试归位；用例与断言逐字未变。

use super::ListCursor;

/// 编解码 round-trip：排序键值（含中文/冒号/等号）不能丢，id 不能丢。
#[test]
fn encode_parse_roundtrip() {
    for val in [
        "5",
        "2026-09-22T04:00:00.123456+00:00",
        "物理 实验",
        "a=b:c",
    ] {
        let c = ListCursor::encode(Some(val), 42);
        assert!(c.contains('~'), "新格式必须带分隔符: {c}");
        let back = ListCursor::parse(&c).expect("解析失败");
        assert_eq!(
            back,
            ListCursor {
                id: 42,
                val: Some(val.to_string())
            }
        );
    }
}

/// 旧格式（纯数字 id，历史链接/书签）兼容解析为 val=None，不得报错。
#[test]
fn legacy_cursor_parses_to_none_val() {
    let c = ListCursor::parse("98765").expect("旧格式解析失败");
    assert_eq!(
        c,
        ListCursor {
            id: 98765,
            val: None
        }
    );
}

/// 非法输入一律 None（handler 转成 400），空键值不算合法游标。
#[test]
fn invalid_inputs_rejected() {
    assert!(ListCursor::parse("abc").is_none());
    assert!(ListCursor::parse("~12").is_none(), "空键值应拒绝");
    assert!(ListCursor::parse("6162~notanumber").is_none());
    assert!(ListCursor::parse("zz~12").is_none(), "非十六进制应拒绝");
}

/// keyset 语义自检：编码值按字典序（hex）不可直接比大小不重要——
/// 谓词在 SQL 侧按列 cast 比较，这里只锁「同值同码」的确定性。
#[test]
fn encoding_is_deterministic() {
    let a = ListCursor::encode(Some("5"), 1);
    let b = ListCursor::encode(Some("5"), 1);
    assert_eq!(a, b);
    assert_ne!(
        ListCursor::encode(Some("5"), 1),
        ListCursor::encode(Some("6"), 1)
    );
}
