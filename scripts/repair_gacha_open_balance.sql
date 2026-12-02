-- 抽卡券/碎片：给「只在快照里、流水里没有」的余额补一条期初行（幂等）。
--
-- 症状：`gacha_ticket_balance.balance` 与 `sum(gacha_ticket_ledger.delta)`
-- 不相等且 **net < balance**。这不是「漂移」，是流水**缺行**——早期有人
-- 直接 UPDATE 余额表（或从旧库搬数），余额从没经过账本，账本净额因此
-- 比余额小一截（本地 root -211 vs 790，线上 root 503 vs 1253）。
--
-- 反方向（net > balance）**不要**用本脚本：那是快照落后于流水，属
-- `job:reconcile_gacha` 的正常收敛范围（它按流水回写快照）。本脚本只处理
-- 「账本缺期初」这一种，且只补差额、不改快照、不动任何历史行。
--
-- 为什么余额算权威：快照是玩家实际消费过的数（扣券就扣它），历史无法重建；
-- 补一条 `open_balance` 期初行是唯一能同时满足「余额不变」与
-- 「sum(delta) == balance」的做法。`balance_after` 写当前余额而非累加值——
-- 期初行本来就不在链上（链在它之前就断了），写余额才能让
-- `ORDER BY id DESC LIMIT 1` 的读法与快照一致。
--
-- 幂等：`idempotency_key = 'repair:open_ticket:{uid}'` 撞唯一键即跳过，
-- 重复执行不会重复补。执行后跑 `job:reconcile_gacha` 应无漂移告警。

BEGIN;

INSERT INTO gacha_ticket_ledger
    (user_id, delta, kind, ref_type, idempotency_key, balance_after)
SELECT b.user_id,
       b.balance - COALESCE(n.net, 0),
       'open_balance',
       'repair',
       'repair:open_ticket:' || b.user_id,
       b.balance
  FROM gacha_ticket_balance b
  LEFT JOIN (SELECT user_id, sum(delta) AS net
               FROM gacha_ticket_ledger GROUP BY user_id) n
         ON n.user_id = b.user_id
 WHERE COALESCE(n.net, 0) < b.balance
ON CONFLICT (idempotency_key) DO NOTHING;

INSERT INTO gacha_shard_ledger
    (user_id, delta, kind, ref_type, idempotency_key, balance_after)
SELECT b.user_id,
       b.balance - COALESCE(n.net, 0),
       'open_balance',
       'repair',
       'repair:open_shard:' || b.user_id,
       b.balance
  FROM gacha_shard_balance b
  LEFT JOIN (SELECT user_id, sum(delta) AS net
               FROM gacha_shard_ledger GROUP BY user_id) n
         ON n.user_id = b.user_id
 WHERE COALESCE(n.net, 0) < b.balance
ON CONFLICT (idempotency_key) DO NOTHING;

COMMIT;

-- 复核：两张表都应 0 行（net < balance 的账户已清零）
SELECT 'ticket' AS tbl, b.user_id, b.balance,
       COALESCE((SELECT sum(delta) FROM gacha_ticket_ledger l
                  WHERE l.user_id = b.user_id), 0) AS net
  FROM gacha_ticket_balance b
 WHERE COALESCE((SELECT sum(delta) FROM gacha_ticket_ledger l
                  WHERE l.user_id = b.user_id), 0) <> b.balance
UNION ALL
SELECT 'shard', b.user_id, b.balance,
       COALESCE((SELECT sum(delta) FROM gacha_shard_ledger l
                  WHERE l.user_id = b.user_id), 0)
  FROM gacha_shard_balance b
 WHERE COALESCE((SELECT sum(delta) FROM gacha_shard_ledger l
                  WHERE l.user_id = b.user_id), 0) <> b.balance;
