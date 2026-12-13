//! `day_is_free` 的纯逻辑测试（不连库）。测的是生产代码调用的同一个函数。
//!
//! 契约由 PG 的真实行为决定（本地 PG 16 实测）：default 里**有行落在要建的
//! 范围内**才拒绝；范围外有再晚的行也不拒。所以判据是「那一天有没有数据」。

use super::day_is_free;
use chrono::{DateTime, NaiveDate, Utc};

fn day(y: i32, m: u32, d: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(y, m, d).unwrap()
}

#[test]
fn empty_default_every_day_is_free() {
    assert!(day_is_free(day(2026, 12, 13), &[]));
    assert!(day_is_free(day(2026, 12, 14), &[]));
}

#[test]
fn production_shape_builds_tomorrow_and_day_after() {
    // 生产现状：default 里是近 4 天的行（12-09 ~ 12-12），今天是 12-12
    // ⇒ 明天 12-13、后天 12-14 没有数据，都可建
    let busy = [
        day(2026, 12, 9),
        day(2026, 12, 10),
        day(2026, 12, 11),
        day(2026, 12, 12),
    ];
    assert!(day_is_free(day(2026, 12, 13), &busy));
    assert!(day_is_free(day(2026, 12, 14), &busy));
    // 今天自己有数据 ⇒ 不可建（所以候选从明天起）
    assert!(!day_is_free(day(2026, 12, 12), &busy));
}

#[test]
fn day_with_data_is_blocked_even_if_surrounded_by_free_days() {
    let busy = [day(2026, 12, 13), day(2026, 12, 15)];
    assert!(!day_is_free(day(2026, 12, 13), &busy));
    assert!(!day_is_free(day(2026, 12, 15), &busy));
    assert!(day_is_free(day(2026, 12, 14), &busy), "空着的那天可建");
}

/// 回归（2026-12-12）：我先后写错过两个判据——「最早行 ≥ 起点」和「最晚行 ≥
/// 起点」。两者都是把「充分条件」当成了正确条件。本例钉住真实行为：default
/// 里有 12-09 的旧行、也有 12-14 的新行，中间的 12-13 **可以**建——按「最晚行」
/// 判会把它误挡掉，白白多等一天。
#[test]
fn regression_gap_day_is_buildable_between_older_and_newer_rows() {
    let busy = [day(2026, 12, 9), day(2026, 12, 14)];
    assert!(
        day_is_free(day(2026, 12, 13), &busy),
        "12-13 在 default 里没有数据，必须判为可建"
    );
    assert!(!day_is_free(day(2026, 12, 14), &busy));
}

/// 时区口径：库里取的是 `DISTINCT (seen_at AT TIME ZONE 'UTC')::date`，分区名
/// 用 `Utc::now().date_naive()`。「北京 12-13 07:00」= 「UTC 12-12 23:00」，
/// 必须算作 12-12 那天的数据——不能让 UTC+8 的墙钟把行划到 12-13。
#[test]
fn busy_days_are_utc_dates_not_local() {
    let bj = DateTime::parse_from_rfc3339("2026-12-13T07:00:00+08:00")
        .unwrap()
        .with_timezone(&Utc)
        .date_naive();
    assert_eq!(bj, day(2026, 12, 12));
    let busy = [bj];
    assert!(!day_is_free(day(2026, 12, 12), &busy), "UTC 12-12 有数据");
    assert!(day_is_free(day(2026, 12, 13), &busy), "UTC 12-13 没有");
}
