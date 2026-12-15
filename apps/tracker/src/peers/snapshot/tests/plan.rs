//! 落点决策（`plan_round`）与内存预估（`fits`）的纯函数测试：不需要
//! Redis，CI 也跑。
use super::super::write::fits;
use super::*;

/// 读 `cur` 失败 ⇒ 本轮放弃。这是「不清掉正在服务的空间」的那条线。
#[test]
fn plan_round_aborts_when_cur_read_fails() {
    assert!(
        plan_round(Err(())).is_none(),
        "读失败必须放弃本轮，不能回落成空串"
    );
}

const MB: u64 = 1024 * 1024;

/// 主站现规模（13.8 万 peer）：单份 60MB，两份 120MB，在 512MB 里宽裕。
#[test]
fn fits_at_main_site_scale() {
    let max = 512 * MB;
    // used 已含旧份（60MB）
    assert_eq!(fits(Some(60 * MB), Some(max), 138_004), Some(true));
    // 加上流积压峰值（主站实测 used_memory 峰值 139MB）仍装得下
    assert_eq!(fits(Some(139 * MB), Some(max), 138_004), Some(true));
}

/// 80 万 peer：单份 335MB，两份共存 670MB ⇒ 装不下，必须拒绝。
/// 这是五轮复查抓到的那条线——不做闸的话目标空间写到一半 OOM，
/// 连同库的事件流一起被拒。
#[test]
fn refuses_800k_peers_on_a_512mb_redis() {
    let max = 512 * MB;
    // used = 旧份 335MB
    assert_eq!(fits(Some(335 * MB), Some(max), 800_000), Some(false));
}

/// 阈值落在 48 万附近：used（含旧份）+ 新份 + 64MB 余量 ≤ 512MB。
#[test]
fn fits_boundary_is_near_480k_peers() {
    let max = 512 * MB;
    // 40 万：单份 ≈ 183MB（按 480B 估），两份 366MB + 64MB = 430MB ⇒ 装得下
    assert_eq!(fits(Some(183 * MB), Some(max), 400_000), Some(true));
    // 50 万：单份 ≈ 229MB，两份 458MB + 64MB = 522MB ⇒ 装不下
    assert_eq!(fits(Some(229 * MB), Some(max), 500_000), Some(false));
}

/// `maxmemory` 为 0 = Redis 没配上限 ⇒ 不替人做决定，按装得下处理。
/// INFO 读不到同理。
#[test]
fn missing_budget_info_never_blocks_the_snapshot() {
    assert_eq!(fits(Some(10 * MB), None, 800_000), None);
    assert_eq!(fits(None, Some(512 * MB), 800_000), None);
    assert_eq!(fits(None, None, 800_000), None);
    // maxmemory=0（Redis 语义：无上限）解析出来是 Some(0)，同样放行
    assert_eq!(fits(Some(10 * MB), Some(0), 800_000), None);
}

/// 空表永远装得下（哪怕 Redis 快满了）：空快照合法，且只占一个 cur。
#[test]
fn empty_table_always_fits() {
    assert_eq!(fits(Some(511 * MB), Some(512 * MB), 0), Some(true));
}

#[test]
fn plan_round_picks_the_other_slot_and_names_the_old_one() {
    use RoundPlan as P;
    assert_eq!(
        plan_round(Ok(None)),
        Some(P {
            target: "a",
            old: None
        }),
        "首轮（无 cur）：写 a，没有确定的旧空间可清"
    );
    assert_eq!(
        plan_round(Ok(Some("a".into()))),
        Some(P {
            target: "b",
            old: Some("a")
        })
    );
    assert_eq!(
        plan_round(Ok(Some("b".into()))),
        Some(P {
            target: "a",
            old: Some("b")
        })
    );
    // 脏值：当作没有 cur（写 a），且不清任何空间——脏 cur 不代表 a/b 里哪个在用
    assert_eq!(
        plan_round(Ok(Some("garbage".into()))),
        Some(P {
            target: "a",
            old: None
        })
    );
    assert_eq!(
        plan_round(Ok(Some(String::new()))),
        Some(P {
            target: "a",
            old: None
        })
    );
}
