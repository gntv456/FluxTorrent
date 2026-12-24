//! 社区模块 HTTP 接口（M14 勋章 + M15 论坛 + M16 短讯/好友）。
//! 按域拆分（300 行门禁）：见各子模块头注释。
//!
//! 2026-12-18 模块化重组：好友 → `features/friends`（批三）。本模块保留它的
//! **re-export 壳**——挂载用的裸名（`friend_add` / `friend_list` /
//! `friend_action_op`）全部零改动。
//!
//! 2026-12-19 模块化重组（批五）：论坛簇 29 件 → `features/forums/http`
//! （路由以 /forums 开头的 22 件 + 关注订阅 2 件 + 只被本簇引用的辅助 5 件）。
//! 同样保留 **re-export 壳**——`mount_community` 按裸名挂载零改动，
//! `crate::community_http::<模块>` 的 glob 旧路径仍可解析。
pub(crate) use crate::features::forums::http::follow_read::*;
pub(crate) use crate::features::forums::http::forums_boards::*;
pub(crate) use crate::features::forums::http::forums_mine::*;
pub(crate) use crate::features::forums::http::forums_side::*;
pub(crate) use crate::features::forums::http::post_topic_delete::*;
pub(crate) use crate::features::friends::http::friend_action::*;
use actix_web::web;
pub(crate) use sport_match_detail::*;
// 名字与模块同名/与既有导出歧义时用别名
pub(crate) use friend_action as friend_action_op;

mod artists;
mod leak_bot;
mod list_prefs;
// ⚠ 必须是 glob：`openapi_http/open_api.rs` 的 #[openapi(paths(…))] 里按
// `crate::community_http::lottery_draw` 引用的是 **handler 函数**（与同列表的
// bounty_award / forum_feed / poll_close 并列），不是模块。只引模块名能让
// 编译通过，但那个路径会解析到模块而非函数——语义悄悄变了。
// 主 bin 里没有别的调用点取这个函数名，编译器因此记一条 unused_imports。
#[allow(unused_imports)]
pub(crate) use crate::features::forums::http::lottery_draw::*;
pub(crate) use crate::features::forums::http::lottery_verify::*;
// 勋章（2026-12-17 归位 features/medals/http）：旧路径保留 re-export 壳，
// 路由按裸名挂载（.service(medal_buy)）零改动
pub(crate) use crate::features::medals::http::medal_progress::*;
mod message;
mod message_box;
mod message_compose;
mod message_folders;
mod message_send;
mod message_stream;
mod message_thread;
mod my_tickets;
mod network_subs;
mod networks;
mod notice;
mod seasonal;
mod site_activity;
mod sport_match_detail;
mod sport_matches;
mod staff_answer;
mod staff_write;
mod staffbox;
mod subs_calendar;
mod ticket;
mod ticket_note;

// 浏览器装站链（安装闸门 × CSRF 双提交）的回归测试，拆件见该文件头注释。
#[cfg(test)]
mod setup_chain_tests;

pub use crate::features::forums::http::bounty::*;
pub use crate::features::forums::http::embed_rules::*;
pub use crate::features::forums::http::feed::*;
pub use crate::features::forums::http::follow::*;
pub use crate::features::forums::http::forum_perm::*;
pub use crate::features::forums::http::forum_util::*;
pub use crate::features::forums::http::forums::*;
pub use artists::*;
// 好友：见上方 mod 声明处的归位说明
pub use crate::features::forums::http::interact::*;
pub use crate::features::forums::http::like::*;
pub use crate::features::forums::http::lottery::*;
pub use crate::features::friends::http::friend::*;
pub use leak_bot::*;
pub use list_prefs::*;
// 勋章：见上方 mod 声明处的归位说明
pub use crate::features::forums::http::post_edit::*;
pub use crate::features::forums::http::post_pin::*;
pub use crate::features::forums::http::post_read::*;
pub use crate::features::forums::http::post_write::*;
pub use crate::features::medals::http::medal;
pub use crate::features::medals::http::medal::*;
pub use crate::features::medals::http::medal_buy::*;
pub use crate::features::medals::http::medal_gift::*;
pub use message::*;
pub use message_box::*;
pub use message_folders::*;
pub use message_send::*;
pub use message_stream::*;
pub use message_thread::*;
pub use my_tickets::*;
pub use network_subs::*;
pub use networks::*;
pub use notice::*;
pub use seasonal::*;
// 聊天室：批四（12-18）归位 features/shoutbox，旧路径保留壳
pub use crate::features::forums::http::tip::*;
pub use crate::features::forums::http::topic::*;
pub use crate::features::forums::http::topic_admin::*;
pub use crate::features::forums::http::topic_create::*;
pub use crate::features::forums::http::topic_title_edit::*;
pub use crate::features::shoutbox::http::shoutbox::*;
pub use site_activity::*;
pub use sport_matches::*;
pub use staff_answer::*;
pub use staffbox::*;
pub use subs_calendar::*;
pub use ticket::*;
pub use ticket_note::*;

pub fn mount_community(scope: actix_web::Scope) -> actix_web::Scope {
    scope
        // 艺人实体（0327 music）：列表/艺人页/榜单
        .service(artists_list)
        .service(artists_top)
        .service(artist_detail)
        // 出品方聚合页（0330 documentary 专项 P1）：厂牌列表/厂牌页/榜单
        .service(networks_list)
        .service(networks_top)
        .service(network_detail)
        // 厂牌订阅（0332 收官）：订新片 + 我的订阅
        .service(network_subscribe)
        .service(network_unsubscribe)
        .service(my_network_subscriptions)
        // 追更中心（0328 剧集批）：我的订阅进度 + 日历
        .service(my_group_subscriptions)
        .service(my_subscription_calendar)
        // 当季新番（0334 anime 批）：按播出季浏览
        .service(seasonal_anime)
        // 体育对阵（0330 sports 批）
        .service(matches_list)
        .service(match_detail)
        .service(admin_match_create)
        .service(admin_match_score)
        // M14 勋章
        .service(medal_rarities)
        .service(medal_list)
        .service(medal_buy)
        .service(medal_gift)
        .service(medal_wear)
        .service(my_medals)
        // 0382 自动成就进度（我的「还差多少」）
        .service(my_medal_progress)
        .service(notice_prefs_get)
        .service(notice_prefs_set)
        .service(list_prefs_get)
        .service(list_prefs_set)
        .service(pool_honor)
        // M15 论坛
        .service(forum_list)
        .service(forum_boards)
        .service(forum_side)
        .service(forum_mine)
        .service(forum_search)
        .service(forum_recent)
        .service(topic_create)
        .service(topic_title_edit)
        .service(topic_list)
        .service(topic_detail)
        .service(post_reply)
        .service(post_edit)
        .service(post_pin)
        .service(post_unpin)
        .service(post_delete)
        .service(topic_delete)
        .service(topic_manage)
        .service(topic_manage_batch)
        // M15 论坛互动（0116 点赞/收藏）
        .service(post_like)
        .service(post_unlike)
        .service(topic_favorite)
        .service(topic_unfavorite)
        // M15 论坛关注订阅（0121 用户/版块/主题 + 关注流）
        .service(follow_create)
        .service(follow_delete)
        .service(follow_status)
        .service(follow_mine)
        .service(forum_feed)
        // M15 论坛标签（0123：词表复用 tag_dict，只建 topic_tags 关联）
        .service(forum_tags_dict)
        // 论坛视频内嵌 V1（0189）：白名单 embed 规则只读端点
        .service(forum_embed_rules)
        // M15 论坛悬赏（0124：发帖冻结 → 楼主采纳发放，复用求种悬赏范式）
        .service(bounty_award)
        // M15 论坛投票（0125：发帖定选项 → 一人一票 → 楼主可截止，范式照 fun_polls）
        .service(poll_vote)
        .service(poll_close)
        // M15 论坛抽奖（0126：发帖冻结奖金池 → 付费/免费参与 → 到点或手动开奖，jgg 经济范式）
        .service(lottery_join)
        .service(lottery_draw)
        // 0382 抽奖公平性验证页（不需登录——验证必须对所有人开放）
        .service(lottery_fairness)
        // M15 论坛打赏（0127：楼层打赏 = spend/earn 同额对冲，不抽税）
        .service(post_tip)
        // M16 短讯与好友
        .service(message_send)
        .service(message_markread)
        .service(message_delete)
        .service(message_move)
        .service(message_boxes)
        .service(message_box_upsert)
        .service(contact_staff)
        .service(staff_messages)
        .service(my_staff_messages)
        .service(my_ticket_confirm)
        .service(my_ticket_note)
        .service(my_ticket_notes)
        .service(staff_ticket_notes)
        .service(staff_answer)
        .service(staff_mark)
        .service(staff_delete)
        .service(staff_alerts_archive)
        .service(shoutbox_list)
        .service(shoutbox_send)
        .service(shoutbox_delete)
        .service(shoutbox_clear)
        .service(site_activity::site_activity_list)
        .service(shoutbox_bot_help)
        .service(shoutbox_bot_exec)
        .service(ticket_list)
        .service(ticket_update)
        .service(leak_list)
        .service(leak_resolve)
        .service(message_inbox)
        .service(message_sent)
        .service(message_staff)
        // IA v2.5：会员私信会话（threads / with）
        .service(message_threads)
        .service(message_with)
        // 未读数 SSE 流（EventSource 走 Cookie 鉴权，首帧即推 + 15s 轮询）
        .service(message_stream)
        .service(friend_add)
        .service(friend_list)
        .service(friend_action_op)
}

/// 主配置：主 scope + 安装向导 + 经济路由 + 社区路由（单一 /api/v1 scope）
mod routes;
pub use routes::configure;

#[cfg(test)]
mod scope_tree_tests {
    use actix_web::{test, web, App};

    /// 真实装配链的冒烟：configure 插在链尾之后，
    /// 链上其它域的路由是否还活着。
    ///
    /// 本批踩过的坑就是「只有 csrf 通、其余全 404」——
    /// 编译、单测、路由清单三样都绿，只有真打一次才看得见。
    #[actix_web::test]
    async fn csrf_scope_does_not_eat_the_chain() {
        let app =
            test::init_service(App::new().configure(super::configure)).await;
        for p in [
            "/api/v1/ready",
            "/api/v1/health",
            "/api/v1/setup/status",
            "/api/v1/me/csrf",
            // 辅种三端点（lookup/dl/iyuu）：路由注册漏一条就是 404，
            // 而 route_manifest_guard 只数条数、不验可达。
            "/api/v1/crossseed/iyuu/site",
        ] {
            let r = test::call_service(
                &app,
                test::TestRequest::get().uri(p).to_request(),
            )
            .await;
            assert_ne!(
                r.status().as_u16(),
                404,
                "{} 404 —— csrf 的 configure 把整条链吃掉了",
                p
            );
        }
    }
}
