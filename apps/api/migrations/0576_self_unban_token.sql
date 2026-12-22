-- 0576: 自助解封令牌（2026-12-22）——被封账号凭邮件里的一次性链接匿名解封。
--
-- 背景：POST /auth/self-unban 自 0226 起就存在，但两条路都到不了它：
--   1) 登录口 find_user_by_name 过滤 status < 2，被封账号根本拿不到 token；
--   2) require_auth 对 status >= 2 一律 Forbidden，无路径例外。
-- 于是 handler 里「status == 2 → 解封」的分支永不可达；而封禁邮件模板
-- 把用户往 /appeal 引（那条路由还不存在，前端是 /appeals）。
--
-- 做法：照 0369 的申诉令牌同一模式——一次性令牌只存 sha3-256，明文只进
-- 封禁邮件；用户点链接到 /self-unban?token=…（匿名可达），POST 带 token
-- 完成解封。不碰登录口、不碰 require_auth 的封禁拦截（防枚举口径不变）。
--
-- 与申诉令牌（appeal_token_hash）分列不分表：两者生命周期不同
-- （申诉令牌按 appeal_token_days 计，解封令牌只在功能开启且未用过机会时
-- 才签发），互不作废。

ALTER TABLE users ADD COLUMN IF NOT EXISTS self_unban_token_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS self_unban_token_expires_at timestamptz;

-- 到期清理走此索引（与 idx_users_cheat_banned 同口径，worker sweep 用）
CREATE INDEX IF NOT EXISTS idx_users_self_unban_token
  ON users (self_unban_token_expires_at)
  WHERE self_unban_token_expires_at IS NOT NULL;
