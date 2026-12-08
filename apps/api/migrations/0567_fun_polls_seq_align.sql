-- 0567：修复 fun_polls 主键序列落后（2026-12-09 第四轮各等级链路实测）
--
-- 背景：0016 建表后用「显式 id」播种了两道趣味题（id=1、2），但没有推进
-- fun_polls_id_seq——序列停在 1，表里却已有 id=2。于是后台「新建趣味投票」
-- 第一次 INSERT 取到 nextval=2，直接撞主键：
--   ERROR: duplicate key value violates unique constraint "fun_polls_pkey"
-- 这个口此前一直报 500，但真因被另一处挡在前面——INSERT 语句的 SQL 续行被写成
-- 字面量反斜杠（PG 语法错），所以主键冲突从未有机会暴露。续行修好之后
-- 真实请求一打，才轮到它。
--
-- 修法：把序列的「下一个值」对齐到 max(id)+1。三个性质：
--   • 幂等：对齐到同一个值，再跑一次结果不变；
--   • 空表安全：表里没有行时设成 1（下次 nextval 发 1，不撞）；
--   • 只升不降：取「表需要的下一个值」与「序列自己的下一个值」的较大者，
--     不会把一个本来就超前的序列拨回去（比如站长已正常建过投票、序列走到
--     10 的库）。⚠ 序列自己的下一个值要按 is_called 折算：is_called=true 时
--     last_value 是「已发出的最后一个」，下一个是 last_value + 1；直接拿
--     last_value 当下一个值会让下一个值重复发最后一个已用的 id（首版实测：
--     序列已发到 10、表内 max=3 时被拨回「下一个发 10」，撞主键）。
--     is_called 只有直接查序列关系才有（pg_sequences 视图不暴露它）。
--
-- 全库同类扫描（160 张序列主键表）：仅 fun_polls 一张真落后，其余「落后」
-- 均为空表（序列未被调用过，last_value 为 NULL）或测试数据的大号段 id。
SELECT setval(
  'fun_polls_id_seq',
  GREATEST(
    COALESCE((SELECT max(id) FROM fun_polls), 0) + 1,
    COALESCE((
      SELECT s.last_value + CASE WHEN s.is_called THEN 1 ELSE 0 END
      FROM fun_polls_id_seq s
    ), 1)
  ),
  false
);
