-- 0565：补齐单向好友行（2026-12-08 第三轮实测整改 F1）
--
-- 背景：friendships 以 (user_id, friend_id) 为主键，一段好友关系需要**两行**
-- （A→B、B→A）；好友列表 /friends 只查 user_id=我 的行。
-- 「直接回加」这条接受路径（POST /friends，对方先申请、我再加对方）原先只把
-- 对方那一行 UPDATE 成 friend，从不补「我→对方」⇒ 接受方的好友列表里永远
-- 没有对方。生产主站实测：33 条 friend 行**全部**是这种单向行。
--
-- 本迁移把存量补齐：每条 friend 行若缺反向行，就补一条 friend。
-- 幂等：ON CONFLICT DO NOTHING，重复执行无副作用。
-- 反向行若已存在但是别的状态（black / pending），**不动**——那是用户的显式意愿
-- （拉黑了对方 / 还没收申请），不能被一条数据修复悄悄改掉。
INSERT INTO friendships (user_id, friend_id, list)
SELECT f.friend_id, f.user_id, 'friend'
FROM friendships f
WHERE f.list = 'friend'
  AND NOT EXISTS (
    SELECT 1 FROM friendships g
    WHERE g.user_id = f.friend_id AND g.friend_id = f.user_id
  )
ON CONFLICT (user_id, friend_id) DO NOTHING;
