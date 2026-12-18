//! 好友 H 层：friend.rs（申请/列表）+ friend_action.rs（接受/拒绝/拉黑）。
//! 两者是同层兄弟——`friend_action` 用 `super::friend::FriendActionReq`。

pub(crate) mod friend;
pub(crate) mod friend_action;
