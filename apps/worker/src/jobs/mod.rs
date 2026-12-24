//! 定时与消费任务。
//! 按域拆分（300 行门禁）：回填 backfill.rs / announce 消费 announce.rs+announce2.rs /
//! 促销保种 promos.rs+preserve.rs / 做种 seeding.rs / announce 主链 announce_main.rs +
//! 周期结算 settle_periodic/hr/class_adj/sweep/achv_dormant / 维护 maintain.rs / 绩效 jixiao.rs /
//! 审计对账 audit.rs / 尾段结算 settle.rs / 总调度 run.rs。

mod achv_dormant;
mod achv_pm;
mod announce;
mod announce_batch;
mod announce_flush;
mod announce_handle;
mod announce_main;
mod arcade_week_prize;
pub(crate) mod audit;
mod audit_retain;
mod audit_webhook;
mod auto_review;
mod auto_review_digest;
mod backfill;
mod billing;
mod billing_mults;
mod catalog;
mod cheat_enforce;
mod class_adj;
mod collusion;
mod collusion_deal;
mod contest_settle;
pub(crate) use arcade_week_prize::arcade_week_prize;
pub(crate) use contest_settle::contest_settle;
mod contract;
mod daily_jobs;
mod dormant;
mod game_coupons;
pub(crate) mod group;
mod group_housekeeping;
mod group_parse;
mod hr;
mod hr_mail;
mod hr_resolve;
mod hr_snapshot;
mod hr_warn_ladder;
mod hr_warn_mail;
mod onboarding_followup;
pub(crate) use onboarding_followup::lifecycle_touch;
pub(crate) use onboarding_followup::onboarding_followup;
// 0487：IYUU 辅种查重定时批量刷新
mod class_demote;
mod fixed_lottery;
mod fixed_lottery_claim_expire;
mod fixed_lottery_fulfill;
mod fixed_lottery_grant_effect;
mod fixed_lottery_repo;
mod iyuu_orphan_sweep;
mod iyuu_refresh;
mod jixiao;
mod jixiao_loop;
#[cfg(test)]
mod jixiao_metrics_contract;
mod jixiao_pay;
#[cfg(test)]
mod jixiao_pay_contract;
mod jixiao_snap;
mod ledger_guard;
mod locks;
mod lottery;
pub(crate) mod mail_out;
pub(crate) mod mail_outbox;
mod maintain;
mod manual;
mod medal_achv;
mod merkle;
mod partition_retire;
mod peer_counts;
mod preserve;
mod process_event;
mod promo_audit;
mod promos;
mod reconcile;
mod reg_cleanup;
mod request_expire;
mod risk_backtest;
mod risk_retire;
mod risk_score;
mod run;
mod run_tick_groups;
mod torrent_cache;
// hour_jobs：小时批任务清单（run.rs 448→313 行拆出，见行数门禁）
mod hour_jobs;
mod sanction_sweep;
mod seeding;
// 0354 邀请分润：seeding.rs 主结算后直接 super:: 调用，不对外 re-export
mod catalog_jobs;
mod catalog_jobs_slow;
mod seeding_referral;
mod settle;
mod settle_periodic;
mod staff_alert;
mod subtitle_cert;
mod subtitle_flow;
mod sweep;
mod traffic_reward;
mod xreport;

mod shop_fulfill;
mod social_team;
mod social_team_expire;
mod usage_stats;

/// worker 批处理任务的每轮批量上限（结算/结息/到期扫行等 LIMIT）：
/// 控制单轮事务时长与锁持有时间，剩余行靠下一轮 tick 补跑。
pub(crate) const JOB_BATCH: i64 = 500;

pub(crate) use announce::*;
pub(crate) use catalog::*;
pub(crate) use contract::*;
pub(crate) use fixed_lottery::*;
pub(crate) use fixed_lottery_claim_expire::*;
pub(crate) use iyuu_orphan_sweep::*;
pub(crate) use iyuu_refresh::*;
pub(crate) use locks::*;
pub(crate) use lottery::*;
pub(crate) use traffic_reward::traffic_reward;
// medal_achv / shop_fulfill 是 0382 / 0383 的新域，其入口经 run.rs
// 的 spawn_lock! 路径直接引用，无需在此再导出。

pub(crate) use manual::*;
pub(crate) use request_expire::*;

pub(crate) use reconcile::*;
pub(crate) use reg_cleanup::*;
// risk_backtest 不全量 re-export：backtest 由 manual.rs 显式路径分派，
// drain_pending_backtests 只被 risk_score_tick 内部调用。
pub(crate) use risk_score::*;
pub(crate) use social_team::*;
pub(crate) use social_team_expire::*;

pub(crate) use achv_dormant::*;
pub(crate) use announce_main::*;
pub(crate) use audit::*;
pub(crate) use audit_retain::*;
pub(crate) use backfill::*;
pub(crate) use cheat_enforce::*;
pub(crate) use class_adj::*;
pub(crate) use collusion::*;
pub(crate) use dormant::*;
pub(crate) use game_coupons::*;
pub(crate) use hr::*;
pub(crate) use jixiao::*;
pub(crate) use maintain::*;
pub(crate) use merkle::*;
pub(crate) use partition_retire::*;
pub(crate) use preserve::*;
pub(crate) use promos::*;
pub(crate) use run::*;
pub(crate) use seeding::*;
pub(crate) use settle::*;
pub(crate) use settle_periodic::*;
pub(crate) use subtitle_cert::*;
pub(crate) use subtitle_flow::*;
pub(crate) use sweep::*;
pub(crate) use usage_stats::*;
pub(crate) use xreport::*;

#[cfg(test)]
mod tests;
