#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""字符串续行门禁：Rust 字符串里写的是字面量 `\\\\`（两个反斜杠）而不是续行符。

Rust 的字符串续行是**单个** `\\` + 换行；写成 `\\\\` 时它是转义后的「一个
反斜杠字符」，换行照常留在串里 ⇒ 拼出来的 SQL 带着一个 `\\` ⇒ Postgres
报 `syntax error at or near "\\"`。编译器不报错、测试不覆盖就一路潜伏。

2026-12-09 实测（各等级链路审计）：同一批次 4 个文件 30 行全中——
  admin_p3_http/auto_rules.rs   过审自动促销规则 增/查/改 全 500
  admin_p3_http/fun_polls.rs    新建趣味投票 500
  worker jobs/arcade_week_prize 周榜派奖：奖励流水写入恒失败，且被
                                unwrap_or_default / let _ 吞掉 ⇒ 作业显示成功
  worker jobs/contest_settle    竞赛奖励通知恒写不进去（SQL 与文案各占一份）

口径（零误报优先，与 sql_comment_guard 同族）：
  · 看**跨行的** Rust 字符串字面量（原始串 r#"…"# 与常规串 "…"）——SQL
    续行和长文案续行都该是单个 `\\`，行尾 `\\\\` 在两类里都是错的；
  · 命中条件 = 串内某一行**以恰好两个反斜杠结尾**（行尾空白之后）。
    行尾的 `\\\\` 没有任何合法用途——LIKE/正则里的字面量反斜杠不会刚好
    落在行尾；连续 4 个是「两个字面量反斜杠」也照样是错的，一并拦。
用法：python3 scripts/sql_continuation_guard.py [roots…]（默认 apps；exit 1 = 违规）
红测口径：在任一 SQL 串某行末尾把 `\\` 改成 `\\\\` 必须被拦。
"""
import os
import re
import sys

# 行尾两个及以上反斜杠（前面不是反斜杠：排除 3 个以上奇数串的边界噪声）
TAIL = re.compile(r"(?<!\\)(\\\\)+\s*$")


def literals(text):
    """返回 (起始行号, 字符串内容)——**只含真正跨行的**字符串。

    两类都看：
      · 原始串 r#"…"#"（sqlx 多行 SQL 的写法）；
      · 常规串 "…"。
    只保留串体内含换行的：续行只可能出现在跨行串里。单行串里的 `\\\\` 是
    「一个反斜杠字符」的转义写法（`"/\\"`、`r"\\\\"`），与续行无关——而且
    简易正则会被 `'\\\\'` 字符字面量里的引号带偏，把两个不相干的片段拼成
    「一个跨行串」而误报，按跨行收窄正好一并躲开。
    不按「首词是不是 SQL 关键字」收窄：长文案的续行（format! 通知模板）
    同样会写坏，也要受管。
    """
    for m in re.finditer(r'r#"(.*?)"#', text, re.S):
        if "\n" in m.group(1):
            yield text[:m.start()].count("\n") + 1, m.group(1)
    for m in re.finditer(r'"((?:[^"\\]|\\.)*)"', text, re.S):
        if "\n" in m.group(1):
            yield text[:m.start()].count("\n") + 1, m.group(1)


def scan(root):
    hits = []
    for dirpath, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs
                   if d not in ("target", "node_modules", ".git", ".next")]
        for fn in files:
            if not fn.endswith(".rs"):
                continue
            p = os.path.join(dirpath, fn)
            try:
                text = open(p, encoding="utf-8").read()
            except Exception:
                continue
            for start, body in literals(text):
                for off, ln in enumerate(body.split("\n")):
                    if TAIL.search(ln):
                        hits.append((p, start + off, ln.strip()))
    return hits


if __name__ == "__main__":
    roots = sys.argv[1:] or ["apps"]
    out = sorted({h for rt in roots for h in scan(rt)})
    for p, line, sn in out:
        print("FAIL %s:%d  %s" % (p, line, sn[:110]))
    print("== 字符串内字面量反斜杠续行：%d 处" % len(out))
    if out:
        print("   修法：行尾改成**单个**反斜杠；若下一行以关键字开头，"
              "在反斜杠前留一个空格（反斜杠续行会吞掉行首空白）。")
    sys.exit(1 if out else 0)
