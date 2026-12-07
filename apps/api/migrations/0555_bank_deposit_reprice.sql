-- 0555 存量定期重算 + 补息（2026-12-07 站长拍板）
--
-- 背景（主站实测）：419 笔老站迁来的在存定期（利率 43.8%/36.5%/29.2%）在迁移时被
--   0049 默认置成 settle_mode='maturity'，每日结息自 2026-11-06 起完全停发；且
--   interest 列存的是「单日利息」量级（全期利息的 1/365），到期只按它付款
--   ⇒ 用户实际几乎拿不到利息。
--
-- 处置：全部在存定期（status=0）按新阶梯重算（7→0.5% 30→1% 90→2% 180→3% 365→4%）：
--   full_new = floor(amount × rate × term_days / 365)      -- 新利率全期利息
--   paid     = 已发利息合计（bank_interest_records kind='fixed'）
--   gap_pay  = LEAST(floor(amount × rate × gap_days / 365),
--                    GREATEST(0, full_new - paid))          -- 补 11-07 起欠息，以全期利息封顶
--   interest = GREATEST(0, full_new - paid - gap_pay)       -- 到期尚需支付（替换错值）
--   paid_interest = paid + gap_pay
-- 已按旧高利率领超「4% 全期利息」的部分**不追回**（站长默认口径）。
--
-- 幂等：补息流水 idempotency_key = 'fixed_reprice_gap:{deposit_id}'；重跑整段不会双发
--       （已发记录会被计入 paid，gap_days 归零后 gap_pay=0）。
-- 生产实测预期：补发 64 笔 / 50,023 魔力；到期尚需付 3,181,231；355 笔已领超不追回。

WITH newrate AS (
  SELECT d.id, d.user_id, d.amount, d.term_days,
         CASE d.term_days
           WHEN 7 THEN 0.005
           WHEN 30 THEN 0.01
           WHEN 90 THEN 0.02
           WHEN 180 THEN 0.03
           WHEN 365 THEN 0.04
         END AS nr,
         d.last_interest_date,
         COALESCE((SELECT sum(r.amount)
                     FROM bank_interest_records r
                    WHERE r.kind = 'fixed' AND r.reference_id = d.id), 0) AS paid
    FROM bank_deposits d
   WHERE d.status = 0
),
calc AS (
  SELECT n.id, n.user_id, n.amount, n.term_days, n.nr, n.paid, n.last_interest_date,
         floor(n.amount * n.nr * n.term_days / 365.0)::bigint AS full_new,
         CASE WHEN n.last_interest_date IS NULL THEN 0
              ELSE GREATEST(0, CURRENT_DATE - n.last_interest_date) END AS gap_days
    FROM newrate n
),
plan AS (
  SELECT c.*,
         LEAST(floor(c.amount * c.nr * c.gap_days / 365.0)::bigint,
               GREATEST(0, c.full_new - c.paid)) AS gap_pay
    FROM calc c
),
pay_rows AS (
  SELECT p.id, p.user_id, p.gap_pay,
         u.spark_balance AS base,
         sum(p.gap_pay) OVER (PARTITION BY p.user_id ORDER BY p.id
                              ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running
    FROM plan p
    JOIN users u ON u.id = p.user_id
   WHERE p.gap_pay > 0
),
ins AS (
  INSERT INTO spark_ledger (id, user_id, amount, kind, ref_type, ref_id,
                            idempotency_key, balance_after)
  SELECT nextval('spark_ledger_id_seq'), t.user_id, t.gap_pay, 'bank_fixed_interest',
         'bank', t.id, 'fixed_reprice_gap:' || t.id, t.base + t.running
    FROM pay_rows t
   WHERE NOT EXISTS (SELECT 1 FROM spark_ledger l
                      WHERE l.idempotency_key = 'fixed_reprice_gap:' || t.id)
  RETURNING user_id, amount, ref_id
),
upd_users AS (
  UPDATE users u
     SET spark_balance = u.spark_balance + s.amt
    FROM (SELECT user_id, sum(amount) AS amt FROM ins GROUP BY user_id) s
   WHERE u.id = s.user_id
  RETURNING u.id
),
ins_rec AS (
  INSERT INTO bank_interest_records (user_id, kind, reference_id, amount, rate_bp)
  SELECT i.user_id, 'fixed', i.ref_id, i.amount, 0
    FROM ins i
  RETURNING id
)
UPDATE bank_deposits d
   SET rate = p.nr,
       interest = GREATEST(0, p.full_new - p.paid - p.gap_pay),
       paid_interest = p.paid + p.gap_pay,
       last_interest_date = CASE WHEN p.gap_days > 0 THEN CURRENT_DATE
                                 ELSE d.last_interest_date END
  FROM plan p
 WHERE d.id = p.id;
