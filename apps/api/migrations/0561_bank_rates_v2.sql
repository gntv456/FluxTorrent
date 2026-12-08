-- 0561 银行利率二次调整（2026-12-08 站长拍板）
--
-- 三件事：
-- ① 活期改「年化万分比」口径（annual_rate_bp，100 = 1%/年）。
--    背景：年化 1% = 0.273bp/日，整数日利率无法表达；当日曾直接把
--    bank_demand_accounts.daily_rate_bp 改成 NUMERIC（库改了、代码没改），
--    Rust 侧 i32 解码 NUMERIC 报错，/bank/overview 500 约 3 小时后回滚。
--    正确做法是新增整数年化列、代码全链路读它；daily_rate_bp 降为兼容列。
-- ② 定期阶梯改 0.5/0.8/1.2/2/3%（封顶 3%）：在存定期按新阶梯重算「到期应计利息」。
--    只调 bank_deposits.interest，**不动任何已发利息、不产生资金流水**
--    （干跑：220 笔到期利息下调合计 853,158，365 笔不变，0 笔需补发）。
-- ========== ③ 违约贷款：罚息停计 bug 的数据面收口 ==========
-- bug（worker 侧已修）：bank_overdue_penalty 只捞 status='active'，而同一条语句
-- 会把严重逾期的行翻成 'defaulted' ⇒ 翻转后罚息停计。现网 #15 冻结 32 天。
--
-- 处置：修 bug，历史 32 天**不追溯**（实施者判断，站长可改为补计）。
-- 若按口径一次性补 39,534（欠款 247,083 → 286,617），等于让用户为系统漏计
-- 买单——该用户余额仅 3,448，欠款已滚到放款额 50,422 的 4.9 倍。
-- 此处把游标推到今天：修复上线当晚起正常计罚息，漏计的 32 天一笔勾销。
-- 如需改为补计：把下面这条 UPDATE 换成按
--   (remaining*penalty_rate_bp*(CURRENT_DATE-COALESCE(last_interest_date,due_at::date))+9999)/10000
-- 并入 remaining 并补写一条 kind='loan_penalty' 的 bank_interest_records。
UPDATE bank_loans
   SET last_interest_date = CURRENT_DATE
 WHERE status = 'defaulted'
   AND due_at::date <= CURRENT_DATE
   AND (last_interest_date IS NULL OR last_interest_date < CURRENT_DATE);

-- ========== ① 活期年化列 ==========
-- 兜底：0560 把 daily_rate_bp 改成了 NUMERIC，而 Rust 侧是 i32（解码即 500）。
-- 这里无条件拉回 INTEGER（已是 INTEGER 则空操作），使本迁移在两种前态下都收敛，
-- 不依赖「目标库有没有被手工修过」。
-- 0560 文件本身不能改：已在两站记账，sqlx 校验 checksum。
ALTER TABLE bank_demand_accounts
  ALTER COLUMN daily_rate_bp TYPE INT USING (daily_rate_bp::int),
  ALTER COLUMN daily_rate_bp SET DEFAULT 1;
UPDATE bank_demand_accounts SET daily_rate_bp = 1 WHERE daily_rate_bp <> 1;

ALTER TABLE bank_demand_accounts
  ADD COLUMN IF NOT EXISTS annual_rate_bp INT NOT NULL DEFAULT 100;

-- 存量账户统一钉到 1%/年
UPDATE bank_demand_accounts SET annual_rate_bp = 100 WHERE annual_rate_bp <> 100;

-- 0560 把站点设置写成了小数 '0.27'（按旧键语义是日 bp）；本迁移后旧键不再被读取，
-- 但留着小数会误导，拉回整数与其「日利率万分比」语义自洽。
UPDATE site_settings SET value = '1'
 WHERE name = 'bank_demand_rate_bp' AND value <> '1';

-- 站点设置：新键 + 后台展示元数据
INSERT INTO site_settings (name, value, descr, grp) VALUES
  ('bank_demand_annual_bp', '100', '活期年化利率（万分比，100 = 1%/年）', 'economy')
ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, descr = EXCLUDED.descr;

INSERT INTO settings_meta (name, type, label_zh, label_en, group_key, card_order, visible, min_class) VALUES
  ('bank_demand_annual_bp', 'number', '活期年化利率（万分比，100 = 1%）',
   'Demand annual rate bp (100 = 1%)', 'economy', 57, true, 60)
ON CONFLICT (name) DO UPDATE
  SET type = EXCLUDED.type, label_zh = EXCLUDED.label_zh, label_en = EXCLUDED.label_en,
      group_key = EXCLUDED.group_key, card_order = EXCLUDED.card_order,
      visible = EXCLUDED.visible, min_class = EXCLUDED.min_class;

-- 旧日利率键：下架。API/worker 自本迁移起只读 annual_rate_bp 列（种子值取
-- bank_demand_annual_bp），全仓已无任何代码读 bank_demand_rate_bp——
-- 后台可写但无人读 = 假开关（fake_switch 门禁），所以从面板摘掉它，
-- 而不是只隐藏（隐藏后接口仍可写，站长改了却不生效，比没有更糟）。
-- 做法/理由同 0527：只删 settings_meta（后台面板不再出现），site_settings
-- 值行保留——它记录了历史口径，留着无害，也不去碰引用 site_settings 的外键。
DELETE FROM settings_meta WHERE name = 'bank_demand_rate_bp';

-- ========== ② 定期阶梯重算（封顶 3%） ==========
-- 新口径下「到期应计利息」 = max(0, 新全期利息 − 已发利息合计)。
-- 已发利息 = bank_interest_records(kind='fixed') 之和（含 0555 的补息）。
-- 已发超过新全期的（老单）保持到期只还本，超出部分不追回。
WITH newrate AS (
  SELECT d.id,
         CASE d.term_days
           WHEN 7 THEN 0.005
           WHEN 30 THEN 0.008
           WHEN 90 THEN 0.012
           WHEN 180 THEN 0.02
           WHEN 365 THEN 0.03
         END AS nr,
         COALESCE((SELECT sum(r.amount)
                     FROM bank_interest_records r
                    WHERE r.kind = 'fixed' AND r.reference_id = d.id), 0) AS paid
    FROM bank_deposits d
   WHERE d.status = 0
),
calc AS (
  SELECT n.id, n.nr, n.paid,
         floor(d.amount * n.nr * d.term_days / 365.0)::bigint AS full_new
    FROM newrate n JOIN bank_deposits d ON d.id = n.id
)
UPDATE bank_deposits d
   SET rate = c.nr,
       interest = GREATEST(0, c.full_new - c.paid)
  FROM calc c
 WHERE d.id = c.id;

-- 定期年化利率公式的后台描述同步新阶梯
UPDATE settings_meta
   SET label_zh = '定期年化利率公式（变量 term_days，空=内置阶梯 7→0.5% 30→0.8% 90→1.2% 180→2% 365→3%）',
       label_en = 'Term rate formula (default ladder 0.5%/0.8%/1.2%/2%/3%)'
 WHERE name = 'rule_bank_term_rate';
