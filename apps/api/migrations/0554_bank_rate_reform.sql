-- 0554 银行利率改革（2026-12-07 站长拍板）：贷款改年化 18% + 新规则键
--
-- 背景：旧口径按「日利率万分比」计息（8~22bp/日 = 年化 29.2%~80.3%）。
--       18%/365 = 4.93bp 无法用整数日 bp 精确表示，故整条链路
--       （worker 计息 / API 还款 / 前端展示）改读 annual_rate_bp。
-- 存量定期重算与补息在 0555（单独一笔，便于核对与回滚）。

ALTER TABLE bank_loans
  ADD COLUMN IF NOT EXISTS annual_rate_bp INT;

-- 在贷（active/defaulted）统一改 18%（1800bp）；daily_rate_bp 同步写 5bp，
-- 只为发版窗口内的旧二进制不至于算成 0 息——新二进制一律读 annual_rate_bp。
UPDATE bank_loans
   SET annual_rate_bp = 1800,
       daily_rate_bp = 5
 WHERE status IN ('active', 'defaulted');

-- 已结清历史贷款：按原日利率 × 365 折算留档（不再计息，仅展示）
UPDATE bank_loans
   SET annual_rate_bp = daily_rate_bp * 365
 WHERE annual_rate_bp IS NULL;

ALTER TABLE bank_loans
  ALTER COLUMN annual_rate_bp SET DEFAULT 1800,
  ALTER COLUMN annual_rate_bp SET NOT NULL;

-- 新规则键：贷款年化利率公式（空 = 内置 18%）
INSERT INTO site_settings (name, value, descr, grp) VALUES
  ('rule_bank_loan_annual', '', '贷款年化利率公式（变量 term_days，空=内置 18%）', 'module')
ON CONFLICT (name) DO NOTHING;

INSERT INTO settings_meta (name, type, label_zh, label_en, group_key, card_order, visible, min_class) VALUES
  ('rule_bank_loan_annual', 'text', '贷款年化利率公式（变量 term_days，空=内置 18%）',
   'Loan annual rate formula', 'module', 98, true, 98)
ON CONFLICT (name) DO UPDATE
  SET type = EXCLUDED.type,
      label_zh = EXCLUDED.label_zh,
      label_en = EXCLUDED.label_en,
      group_key = EXCLUDED.group_key,
      card_order = EXCLUDED.card_order,
      visible = EXCLUDED.visible,
      min_class = EXCLUDED.min_class;

-- 旧日利率键标注弃用（键与 lint 映射保留，避免旧内容包导入报错）
UPDATE settings_meta
   SET label_zh = '贷款日利率公式（已弃用，改用「贷款年化利率公式」）',
       label_en = 'Loan daily rate formula (deprecated)'
 WHERE name = 'rule_bank_loan_daily';

-- 定期阶梯描述同步新口径（0.5%/1%/2%/3%/4%，封顶 4%）
UPDATE settings_meta
   SET label_zh = '定期年化利率公式（变量 term_days，空=内置阶梯 7→0.5% 30→1% 90→2% 180→3% 365→4%）',
       label_en = 'Term rate formula (default ladder 0.5%/1%/2%/3%/4%)'
 WHERE name = 'rule_bank_term_rate';
