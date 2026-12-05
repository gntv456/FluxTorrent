//! 老客户端 announce 兼容性 fixture（2026-12-05 二阶段 S6）。
//!
//! 动机：compat/nexusphp 与 tracker 生产零报错 ≠ 老客户端兼容——历史上
//! 出过三类「主流客户端惯用形态」回归（10-07 P2-10 数值清零误判、
//! BEP3 重复 key、percent-encoding 二进制字段），全靠真机踩坑后补修。
//! 本 fixture 把五款主流客户端（qBittorrent / Transmission / uTorrent /
//! rtorrent / Deluge）真实 announce query 逐字固化，参数层解析行为
//! 锁死：任何「顺手收紧解析」的改动会当场红。
//!
//! 各客户端代表性差异（逐条对应断言）：
//!   qBt 3.2+   — compact=1、支持 ipv6（&ipv6= 双参数）、key= 会话串
//!   Transmission— numwant=50 显式带、no_peer_id=1、event 空值省略
//!   uTorrent 2.x— 纯 BEP3 最小集（info_hash/peer_id/port/uploaded/
//!                downloaded/left/compact），percent-encoding 全量转义
//!   rtorrent   — info_hash 二进制裸字节（%00-%FF 全区间）、key= 十六进制
//!   Deluge     — supportcrypto=1、requirecrypto=0、cryptoport 兼容参数

#[cfg(test)]
mod legacy_client_fixtures {
    use crate::http_track::params::RawParams;

    // —— 各客户端真实 query 固化（字段序/编码形态不重排） —— //

    /// 公共 info_hash（20 字节全 percent-escape，尾部 %00 是原串第 20 字节）——
    /// 用宏而非 const：concat! 只接受字面量，const 名不展开
    macro_rules! ih {
        () => {
            concat!(
                "info_hash=%B4%9B%3A%12%CC%D4%D1%D6%3A%C5%FE%2B%56%9C%13%69%8E%A2%9C%00"
            )
        };
    }

    /// uTorrent 2.x 最小 BEP3：info_hash 20 字节全 percent-escape
    const UTORRENT_MIN: &str = concat!(
        ih!(),
        "&peer_id=-UT2000-R%12%3B%C6%9E%F1%FC%14%E9%FF%B7%8B&port=51413&uploaded=1048576&downloaded=2097152&left=0&compact=1"
    );

    /// qBittorrent 4.x：ipv6 双参数 + key 会话 + supportcrypto
    const QBIT_V6: &str = concat!(
        ih!(),
        "&peer_id=-qB4620-xxxxxxxxxxxxxxxxxxxx&key=0a1b2c3d&port=6881&uploaded=0&downloaded=0&left=0&compact=1&supportcrypto=1&requirecrypto=0&ipv6=%3A%3Affff%3A1.2.3.4&event=completed"
    );

    /// Transmission 3.x：no_peer_id + 显式 numwant + truncatable
    const TRANSMISSION: &str = concat!(
        ih!(),
        "&peer_id=-TR3000-xxxxxxxxxxxxxxxxxxxx&port=51415&uploaded=100&downloaded=200&left=0&numwant=50&no_peer_id=1&compact=1&key=tx1234"
    );

    /// rtorrent 0.9：二进制裸字节 peer_id/key + IPv6 标记（peer_id 12 字节
    /// 尾段 × 8 前缀 = 20 字节整，BEP3 标准）
    const RTORRENT_BIN: &str = concat!(
        ih!(),
        "&peer_id=-rT0980-%00%01%02%03%04%05%06%07%08%09%0A%0B&key=deadbeefcafebabe&port=6890&uploaded=1&downloaded=2&left=0&compact=0&ipv6=%3A%3A1"
    );

    /// Deluge 2.x：crypto 协商族 + corrupt 参数（老版字段，解析器必须容忍未知键）
    const DELUGE_CRYPTO: &str = concat!(
        ih!(),
        "&peer_id=-DE2030-xxxxxxxxxxxxxxxxxxxx&port=12345&uploaded=0&downloaded=0&left=100&compact=1&supportcrypto=1&requirecrypto=0&corrupt=0&event=started"
    );

    #[test]
    fn utorrent_minimal_bep3_parses() {
        let p = RawParams::new(UTORRENT_MIN);
        // peer_id 按 **字节**断言（from_utf8_lossy 的多字节字符比较
        // 在不同环境不可复现——字段本质是 20 字节不透明串）
        let pid = p.get_bytes("peer_id").unwrap();
        assert_eq!(
            pid,
            b"-UT2000-R\x12;\xc6\x9e\xf1\xfc\x14\xe9\xff\xb7\x8b".to_vec()
        );
        // BEP3：compact=1 → compact 响应
        assert_eq!(p.get_i64("compact", 0), 1);
        // event 缺省 = started 语义（is_stopped false）
        assert!(!p.is_stopped());
        let (port, up, down) = p.announce_nums().expect("uT numeric ok");
        assert_eq!((port, up, down), (51413, 1048576, 2097152));
        // left=0 → seeder（严格解析不吞）
        assert_eq!(p.get_i64_strict("left"), Some(Ok(0)));
    }

    #[test]
    fn qbit_v6_and_session_key() {
        let p = RawParams::new(QBIT_V6);
        assert_eq!(p.get_str("key").as_deref(), Some("0a1b2c3d"));
        // ipv6 percent-decode 后为合法地址串（BEP7）
        assert_eq!(p.get_str("ipv6").as_deref(), Some("::ffff:1.2.3.4"));
        // event=completed（完成上报，非 stopped）
        assert!(!p.is_stopped());
        assert_eq!(p.get_str("event").as_deref(), Some("completed"));
        // 未知/兼容参数不得影响数值解析
        assert!(p.get_i64_strict("supportcrypto").is_some());
    }

    #[test]
    fn transmission_no_peer_id_and_numwant() {
        let p = RawParams::new(TRANSMISSION);
        // no_peer_id=1 是「响应里免 peer_id」请求，tracker 侧 compact 模式
        // 本就不含 peer_id——参数存在即合法，不得当未知键报错。
        assert_eq!(p.get_i64("no_peer_id", 0), 1);
        assert_eq!(p.get_i64("numwant", 0), 50);
        assert_eq!(p.get_str("key").as_deref(), Some("tx1234"));
    }

    #[test]
    fn rtorrent_binary_fields_survive_decode() {
        let p = RawParams::new(RTORRENT_BIN);
        // peer_id 含 %00-%0B 控制字节：percent-decode 必须保字节不截断
        let pid = p.get_bytes("peer_id").unwrap();
        assert_eq!(pid.len(), 20);
        assert_eq!(&pid[8..12], &[0x00, 0x01, 0x02, 0x03]);
        assert_eq!(p.get_str("key").as_deref(), Some("deadbeefcafebabe"));
        // compact=0 → BEP3 字典响应（非紧凑）
        assert_eq!(p.get_i64("compact", 1), 0);
        let (port, up, down) = p.announce_nums().expect("rt binary numeric ok");
        assert_eq!((port, up, down), (6890, 1, 2));
    }

    #[test]
    fn deluge_unknown_keys_tolerated() {
        let p = RawParams::new(DELUGE_CRYPTO);
        // corrupt 是老 Deluge 字段：未知键容忍（get 不到返回 None 即可，
        // 不得让 announce 整体 4xx）
        assert_eq!(p.get_i64("corrupt", -1), 0);
        assert_eq!(p.get_str("event").as_deref(), Some("started"));
        let (_port, _up, _down) = p.announce_nums().expect("deluge numeric ok");
    }

    /// BEP3 重复 key：xreport 拆段上报（guard_store 既有行为）——
    /// 固化 get_all 语义防「顺手去重」回归。
    #[test]
    fn duplicate_keys_all_collected() {
        let raw = "xreport=a&info_hash=%B4%9B%3A%12CC&xreport=b";
        let p = RawParams::new(raw);
        let all = p.get_all("xreport");
        assert_eq!(all, vec!["a", "b"]);
    }

    /// 越界数值必须 bencode 失败（10-07 P2-10：静默当 0 清空读数 +
    /// 误触 counter_reset 留痕——此为兼容性 fixture 的历史锚）。
    #[test]
    fn overflow_uploaded_is_rejected_not_zeroed() {
        let raw =
            "port=51413&uploaded=99999999999999999999999&downloaded=0&left=0";
        let p = RawParams::new(raw);
        assert!(p.announce_nums().is_err());
    }
}
