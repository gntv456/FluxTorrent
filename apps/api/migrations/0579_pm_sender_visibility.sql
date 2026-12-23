-- 0579: pm_sender_visibility —— 发出的私信对发件人可见（IA v2.5 2026-12-23）
--
-- 背景：users.save_pm（0024）默认 FALSE，「保存短讯至发件箱」关着的人
-- 发出的每条私信 saved=0，而发件箱读侧按 saved=1 过滤 ⇒ 现网「已发送」
-- 对 99% 的用户是空的（主站 2026-12-23 实测：4704 用户里 4652 个
-- save_pm=false；4046 条 saved=0 的私信里只有 1 条的发件人开着 save_pm，
-- 其余都不是「用户删的」，而是「没保存」）。
--
-- 信箱会话视图（IA v2.5）把这个问题变成阻塞：对话里看不到自己说的话，
-- 时间线就是残缺的。口径修正为：**发出的信对自己始终可见，除非自己删**。
-- save_pm 这列不再决定可见性（发送接口停止读它；用户设置页的开关保留，
-- 只是从此不再有实际作用——见 me_settings_kv 的注释）。
--
-- 回填规则：
--   · 发件人 save_pm=false 的 saved=0 **私信** → saved=1。这些人从未有过
--     「保存到发件箱」这回事，他们的 saved=0 只可能是「没保存」。
--   · 只回填私信：`kind IS NULL`（本站私信的 kind 为空；`user_pm` / `mass_pm`
--     / `system` / `report_resolved` 等是员工触发的通知与广播，它们的 saved=0
--     可能是发件人在发件箱里真删的——主站实测 3234 条 12-07 的 system
--     广播若被回填，发群发的员工的会话列表会被自己的广播副本淹没）。
--   · 排除自发自收（sender_id = receiver_id，早期脏数据，发送侧现已禁止）。
--   · 发件人 save_pm=true 的不动：他们的 saved=0 是真删（发件箱里删过）。
--   · 系统通知（sender_id IS NULL）不碰：saved 对它们没有意义。
--
-- 幂等：UPDATE 本身可重跑；不新增列，无默认值变更。

UPDATE messages m
   SET saved = 1
 WHERE m.sender_id IS NOT NULL
   AND m.kind IS NULL
   AND m.receiver_id <> m.sender_id
   AND m.saved = 0
   AND EXISTS (
     SELECT 1 FROM users u
      WHERE u.id = m.sender_id AND u.save_pm = false
   );
