-- 0560 活期利率改年化 1%（2026-12-08 站长拍板）
--
-- 年化 1% ≈ 0.273bp/日，整数万分比无法精确表示 ⇒ 列从 INT 放宽为
-- NUMERIC(10,4)，随迁把存量账户（含列默认）钉到 0.27。
-- 与存款定期封顶 4%（0554/0555）、贷款年化 18% 同一批利率改革。
-- 值域仍是「日利率万分比」，只是允许小数；worker 结息 SQL
-- (balance * daily_rate_bp * days / 10000)::bigint 对 numeric 原生兼容。

ALTER TABLE bank_demand_accounts
  ALTER COLUMN daily_rate_bp TYPE numeric(10,4),
  ALTER COLUMN daily_rate_bp SET DEFAULT 0.27;

UPDATE bank_demand_accounts SET daily_rate_bp = 0.27 WHERE daily_rate_bp = 1;

-- 站点设置（后台展示值）同步；API 侧 bank_settings 解析 f64，小数串原样兼容
UPDATE site_settings SET value = '0.27', updated_at = now()
 WHERE name = 'bank_demand_rate_bp' AND value = '1';

UPDATE settings_meta SET
  label_zh = '活期日利率（万分比，支持小数；0.27 ≈ 年化 1%）',
  label_en = 'Demand daily rate bp (decimals ok; 0.27 ≈ 1% p.a.)'
 WHERE name = 'bank_demand_rate_bp';
