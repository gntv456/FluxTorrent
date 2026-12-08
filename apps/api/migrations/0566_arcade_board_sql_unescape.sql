-- 0566：修复周榜榜单 SQL 里的字面量反斜杠（2026-12-09 第四轮各等级链路实测）
--
-- 背景：0507 给 arcade_board_kinds 播种的两行 board_sql 是照 Rust 字符串的
-- 写法排的——每行行尾一个 `\` 当续行。但 PostgreSQL 的标准字符串里 `\` 不是
-- 续行符（standard_conforming_strings=on 时它就是个普通字符），存进库的
-- 文本于是带着 9 个字面量反斜杠 + 换行，任何一条都执行不了：
--   ERROR:  syntax error at or near "\"
-- 周榜派奖作业（arcade_week_prize）每轮都拿这条 SQL 取榜，失败后被
-- unwrap_or_default 吞成「空榜」⇒ 作业显示成功、欧皇/渔王奖励从未发出。
--
-- 修法：把「反斜杠 + 换行 + 下一行行首空白」折成一个空格——正是续行符本该
-- 有的语义，得到的 SQL 与 0507 注释里「与原硬编码逐字同义」的本意一致。
-- 幂等：只替换确实含「反斜杠+换行」的行；再跑一次没有可替换内容，零改动。
-- 不碰站长自建的品类：WHERE 限定 kind IN ('lucky','fishing')，且只改这两种
-- 由本仓播种的行。已执行过本迁移、或数据本就正确的库，UPDATE 0 行。
--
-- ⚠ LIKE 的默认转义符就是反斜杠：'%\%' 会被读成「任意 + 字面量 %」，
--   一行都匹配不上（本迁移首版就栽在这里，实跑 UPDATE 0）。要匹配字面量
--   反斜杠必须写 '%\\%'。
UPDATE arcade_board_kinds
SET board_sql = regexp_replace(
      board_sql,
      -- 正则里 \\ 匹配一个字面量反斜杠；\s* 吃掉换行与行首空白
      '\\[[:space:]]*',
      ' ',
      'g'
    )
WHERE kind IN ('lucky', 'fishing')
  AND board_sql LIKE '%\\%';
