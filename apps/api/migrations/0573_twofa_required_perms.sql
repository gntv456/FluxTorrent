-- 0573: 新键 twofa_required_perms（安全加固 V-08：高危权限强制两步验证）。
--
-- 背景：管理组两步验证覆盖率极低（2026-12-16 实测主站 ≥90 级 39 人仅 3 人开 TOTP、
-- 百灵 2 人 0 开）。持有「改站点设置 / 发钱 / 改等级 / 建用户 / 重置他人密码」这类
-- 权限的账号一旦密码泄露即全站沦陷，而这类账号恰恰最该有第二因素。
--
-- 口径：按**权限**而不是按等级号强制——等级号各站不同（91 在本站是发布员，动不了
-- 设置也动不了钱），而权限键表达的是「这个账号能做什么」，跨站一致。
-- 值 = 逗号分隔的权限键；用户持有其中任意一个且未开 TOTP 时，登录后进入受限会话
-- （只放行两步验证设置、登出、自身信息——与「临时密码强制改密」同一套自救口径），
-- 开启 TOTP 后立即恢复。留空 = 不强制。
--
-- 为什么是「受限会话」而不是「拒绝登录」：拒绝登录会把真实主人也挡在设置页外面，
-- 账号永远开不了 TOTP（死锁）；受限会话既不让被盗密码造成破坏，又留出自救通道。
--
-- 默认值覆盖最高危的五个权限：
--   settings.manage       站点设置（含本键自己、限流、注册口径）
--   user.adjust           调整用户资产 / 发券
--   user.amountbonus      火花加减
--   user.class            改用户等级（可把自己升到站长）
--   user.resetpass        重置他人密码
-- 默认值下的命中范围（2026-12-16 用同一条判定在线上实查）：主站 6 人
-- （94 级 2 / 98 级 3 / 99 级 1）、百灵 2 人（98 / 99 级各 1），均未开 TOTP。
-- 注意范围比「98/99 级」大：user.class 与 user.resetpass 授到了 94 级、
-- user.adjust 授到了 93 级 —— 这些账号能改等级、重置他人密码，本就该在范围内。
--
-- min_class 显式 99：谁能改这个键。强制范围本身是最高风险的安全参数，不能让被它
-- 约束的 98 级自己关掉（与 0514/0517/0521 同教训：不写该列会落成站长只读）。

INSERT INTO site_settings (name, value, descr, grp) VALUES
('twofa_required_perms',
 'settings.manage,user.adjust,user.amountbonus,user.class,user.resetpass',
 '持有这些权限的用户必须开启两步验证（逗号分隔权限键，留空不强制）', 'security')
ON CONFLICT (name) DO NOTHING;

INSERT INTO settings_meta (name, type, label_zh, label_en, unit, min, max,
                           step, hint, min_class, group_key, card_order) VALUES
('twofa_required_perms', 'text',
 '强制两步验证的权限', 'Permissions requiring 2FA', '', NULL, NULL, NULL,
 '逗号分隔的权限键。持有其中任意权限且未开启两步验证的用户，登录后只能进入两步验证设置、'
 || '登出和查看自身信息，开启后立即恢复。留空 = 不强制。建议至少保留 settings.manage。',
 99, '登录安全', 10)
ON CONFLICT (name) DO UPDATE
  SET type = EXCLUDED.type, label_zh = EXCLUDED.label_zh,
      label_en = EXCLUDED.label_en, unit = EXCLUDED.unit,
      min = EXCLUDED.min, max = EXCLUDED.max, step = EXCLUDED.step,
      hint = EXCLUDED.hint, min_class = EXCLUDED.min_class,
      group_key = EXCLUDED.group_key, card_order = EXCLUDED.card_order;
