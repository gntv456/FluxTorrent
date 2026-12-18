# -*- coding: utf-8 -*-
"""常驻闸门：死种复活任务不得「列表说能领、点下去必回 400」（P-457）。

形状：`resurrections_torrent_id_key` 是**全表** UNIQUE(torrent_id)——一个资源
一辈子只有一条任务行，`done`/`expired` 这些终态行照样占位；而列表的排除谓词
此前只看 `status = 'open'`。于是「曾被人救活过」或「救过没成」的死种仍然出现
在 /resurrections 的可领列表里（0284 P1-5 起还带 required_hours /
reward_sparks），点下去 claim 的 `ON CONFLICT (torrent_id) DO NOTHING` 吃掉
写入、回 400，文案却写「该种子已有进行中的复活任务」——根本没有进行中的任务。
组队侧（social_http/team.rs）同一句谎话。

这是站方 360384f0（种主打开自己的死种仍显示「认领复活任务」）同族的另一半：
同一形状，换了触发条件。修法（b73c81e6）：列表口径与约束口径对齐（有任何
任务行就不露出），冲突分支回查占用行的真实状态，分五种说真话。

判据分层：
  V0 正控   FIX^ 的列表 SQL 带着 status 限定、冲突分支只有一句谎话
  V1        静态：列表排除谓词不再限定状态；两处冲突分支都有 open/done 臂，
            且 done 臂的文案不含「进行中」（一律剥注释后判）
  V2        SQL 层 A/B：同一份事务夹具上，旧列表 SQL 命中探针种（缺陷本体红证）
            而新列表 SQL 不命中；同款 ON CONFLICT 形状写不进（=点了必失败）
  V3        夹具零残留（ROLLBACK 后回读）
  V4        现网账面：resurrections 状态分布（空表＝本批零行为变化）
跑法：PYTHONIOENCODING=utf-8 python -u scripts/pt_audit_resurrection_claim.py
      负控：同加 --selftest
"""
import io
import os
import re
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
from pt_audit_lib import ok, summary  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RS = "apps/api/src/ops_http/resurrections.rs"
TM = "apps/api/src/social_http/team.rs"
# 现网工作树的路径：2026-12-18 模块化重组（批二/批四）平移到 features/。
# 修前的两个路径只用于 `FIX^` 取旧形状——历史提交里只有旧路径，不随搬家改。
RS_NOW = "apps/api/src/features/resurrections/http.rs"
TM_NOW = "apps/api/src/features/social/http/team.rs"
# 现网列表 SQL 的落点：上面那个 http.rs 只剩路由与冲突分支，字面 SQL 在
# 同目录的 res_list_sql.rs（行数门禁拆件）。list_sql() 的锚点只在这里能命中；
# FIX^ 取旧形状仍走历史提交里的旧路径 RS，不受搬家影响。
RS_LIST_NOW = "apps/api/src/features/resurrections/http/res_list_sql.rs"
# P-457 的修复提交。原先写的是 b73c81e6——那个 SHA 在本仓历史里不存在
# （2026-12-18 实测 `git cat-file -e` 报 malformed），V0 取文一直拿空串。
# f7844066 才是入库的那一笔：其父提交列表 SQL 带 1 处 status='open'、
# 谎话文案 1 处、无 done 臂；本提交之后限定消失、出现 done 臂。
FIX = "f7844066"
PSQL = ["docker", "exec", "-i", "flux-postgres",
        "psql", "-U", "flux", "-q", "-d", "fluxtorrent", "-tA", "-v",
         "ON_ERROR_STOP=1", "-F", "|",
        "-f", "-"]
ANCHOR = "SELECT t.id AS torrent_id"
STATUS_OLD = "AND r.status = 'open'"
PICK = ("SELECT t.id FROM torrents t WHERE t.approval_status = 1 "
        "AND NOT EXISTS (SELECT 1 FROM snatches s WHERE s.torrent_id = t.id) "
        "AND NOT EXISTS (SELECT 1 FROM resurrections r WHERE "
        "r.torrent_id = t.id) ORDER BY t.id DESC LIMIT 1;")


def read(rel, ref=None):
    if ref:
        return subprocess.run(["git", "show", "%s:%s" % (ref, rel)],
                              capture_output=True, text=True,
                              encoding="utf-8", errors="replace").stdout
    return io.open(os.path.join(ROOT, rel), encoding="utf-8",
                   errors="replace").read().replace("\r\n", "\n")


def strip_comments(text):
    t = re.sub(r"/\*[\s\S]*?\*/", " ", text)
    return re.sub(r"(?<!:)//[^\n]*", " ", t)


def list_sql(rel, ref=None):
    """从源码切出那段字面列表 SQL（不手抄），拼回 Rust 的续行。"""
    src = read(rel, ref)
    i = src.index(ANCHOR)
    lit = src[src.rindex('"', 0, i) + 1: src.index('",', i)]
    return re.sub(r"\\\s*\n\s*", "", lit)


def _rust_str_after(src, needle):
    """取 `needle` 之后第一段 Rust 字符串字面量的正文（拼回续行）。

    只认「开引号 → 下一个闭引号」：常量体以 `";` 收尾、函数体（表达式返回）
    后面没有分号，两种写法都要取得到。
    """
    i = src.index(needle)
    j = src.index('"', i)
    return re.sub(r"\\\s*\n\s*", "", src[j + 1: src.index('"', j + 1)]).strip()


def default_sort_expr():
    """sort_of(None) 缺省支的 ORDER BY 表达式（从源码取，不手抄）。

    缺省支是 sort_of 的 `_ =>` 臂、也是该函数里最后一个 format! 字面量：
    取 `fn sort_of` 到 `fn list_sql` 之间最后一个 `"…"`。
    """
    src = read(RS_LIST_NOW)
    body = src[src.index("fn sort_of"): src.index("fn list_sql")]
    j = body.rindex('"', 0, body.rindex('"'))
    return re.sub(r"\\\s*\n\s*", "", body[j + 1: body.rindex('"')]).strip()


def instantiate(sql):
    """把列表 SQL 模板里的占位符按**生产取值**填成可跑的 SQL。

    2026-11-29 列表 SQL 从 resurrections.rs 拆到 res_list_sql.rs 时改成了
    format! 模板（{dead}/{ekind}/{eends}/{sort} + 绑定参数 $1/$2）。本尺要
    在同一份事务夹具上跑「旧列表 vs 新列表」的 A/B，必须拿到与线上完全
    同一句 SQL——所以四个片段都从源码字面量里取，不手抄（手抄过一次：
    {sort} 抄成了无方向的 COALESCE，生产补 DESC 后尺子就与线上分叉）：
      {dead}  ← http.rs 的 DEAD_TORRENT_CLAUSE
      {ekind} ← promo.rs col_kind()   {eends} ← promo.rs col_ends()
      {sort}  ← default_sort_expr()
    旧列表（FIX^）没有占位符，这一步对它是空操作。$1/$2 是 psql 变量，
    夹具里换成线上缺省页（每页 50、第 1 页）的字面量。
    """
    http = read(RS_NOW)
    promo = read("apps/api/src/torrents/promo.rs")
    vals = {
        "{dead}": _rust_str_after(http, "DEAD_TORRENT_CLAUSE: &str ="),
        "{ekind}": _rust_str_after(promo, "fn col_kind()"),
        "{eends}": _rust_str_after(promo, "fn col_ends()"),
        "{sort}": default_sort_expr(),
    }
    for k, v in vals.items():
        sql = sql.replace(k, v)
    return sql


def psql(sql):
    p = subprocess.run(PSQL, input=sql, capture_output=True, text=True,
                       encoding="utf-8", errors="replace", cwd=ROOT)
    if p.returncode != 0:
        raise RuntimeError("psql 失败：%s" % ((p.stderr or "")[:240]))
    return (p.stdout or "").strip()


def cells_of(text):
    out = {}
    for ln in text.split("\n"):
        if "|" in ln:
            k, v = ln.split("|", 1)
            out[k.strip()] = v.strip()
    return out


def main():
    old_list = list_sql(RS, FIX + "^")
    old_src = read(RS, FIX + "^")
    # ---------- V0 正控 ----------
    ok("V0 正控：FIX^ 列表 SQL 带「只排 open」限定、冲突分支只有一句"
       "「已有进行中」且没有 done 臂",
       STATUS_OLD in old_list and old_list.count(STATUS_OLD) == 1
       and old_src.count("该种子已有进行中的复活任务") == 1
       and 'if st == "done"' not in old_src,
       "旧形状不在＝这条尺看的已经不是这批修复")
    # ---------- V1 静态口径 ----------
    new_list = list_sql(RS_LIST_NOW)
    body = strip_comments(read(RS_NOW))
    team_body = strip_comments(read(TM_NOW))
    ok("V1a 列表排除谓词不再限定状态、且「有任何行就排除」在册",
       STATUS_OLD not in new_list
       and "NOT EXISTS (SELECT 1 FROM resurrections r WHERE "
       "r.torrent_id = t.id)" in new_list,
       "列表又回到「看 open」＝终态行还会被当可领露出来")
    names = [a or b for a, b in re.findall(
        r'if st == "(\w+)"|Some\("(\w+)"\)', body + team_body)]
    ok("V1b 两处冲突分支都有 open / done 两条臂（抓到 %s）"
       % sorted(set(names)),
       names.count("open") >= 2 and names.count("done") >= 2,
       "少一条臂＝某种占用又开始被说成「进行中」")
    lies = []
    for src, name in ((body, "claim"), (team_body, "team")):
        for m in re.finditer(r'"done"', src):
            if "进行中" in src[m.end():m.end() + 160]:
                lies.append(name)
    ok("V1c done 臂的文案不含「进行中」（违例 %s）" % (lies or "无"),
       not lies, "说成「进行中」＝用户会等一个永远不会来的空位")
    # 缺省排序方向：文档口径是「最近有活动倒序」。2026-11-29 改白名单时
    # 缺省支漏了 DESC（纯 COALESCE = 升序 = 最老的排最前），新死种沉到
    # 尾页——P2 修掉的老毛病回潮，负控 S1 抓不到探针种才暴露。
    ds = default_sort_expr()
    ok("V1d 缺省排序是「最近有活动」倒序（…%s）" % ds[-44:],
       ds.rstrip().upper().endswith(" DESC"),
       "缺省支没有 DESC＝列表按最老有活动升序，新死种排不进首页")
    # ---------- V2/V3 事务夹具 A/B ----------
    # 夹具里两条列表 SQL 都当子查询跑：新列表是带绑定参数的模板，先按生产
    # 取值实例化，再把 $1/$2 换成线上缺省页（每页 50、第 1 页）的字面量。
    new_run = instantiate(new_list).replace("$1", "50").replace("$2", "0")
    old_run = instantiate(old_list)
    # 夹具前基线：V3 的「零残留」口径是**回读 == 事前行数**。原判据写死
    # 「回读 == 0」是空表时期的假设——表里一有真实任务行（现网 done:4 /
    # open:2）就恒红，红的是尺不是账。
    before = psql("SELECT count(*)::text FROM resurrections;")
    tid = psql(PICK).split("\n")[0].strip()
    uids = psql("SELECT string_agg(id::text, ',') FROM (SELECT id FROM "
                "users ORDER BY id LIMIT 3) t;").split(",")
    fixture = """
\\set ON_ERROR_STOP on
BEGIN;
UPDATE torrents SET approval_status = 1, seeders = 0, owner_id = %(owner)s
 WHERE id = %(tid)s;
INSERT INTO resurrections (torrent_id, user_id, required_hours,
                           reward_sparks, status, finished_at)
VALUES (%(tid)s, %(prev)s, 1, 5000, 'done', now() - interval '1 day');
SELECT 'OLDROWS|' || count(*)::text FROM (%(old)s) x;
SELECT 'OLDHIT|' || count(*) FILTER (WHERE x.torrent_id = %(tid)s)::text
FROM (%(old)s) x;
SELECT 'NEWROWS|' || count(*)::text FROM (%(new)s) x;
SELECT 'NEWHIT|' || count(*) FILTER (WHERE x.torrent_id = %(tid)s)::text
FROM (%(new)s) x;
WITH ins AS (
  INSERT INTO resurrections (torrent_id, user_id, required_hours,
                             reward_sparks)
  SELECT %(tid)s, %(mine)s, 1, 5000
  ON CONFLICT (torrent_id) DO NOTHING RETURNING 1)
SELECT 'CLAIM|' || count(*)::text FROM ins;
ROLLBACK;
SELECT 'RESIDUE|' || count(*)::text FROM resurrections;
""" % {"tid": tid, "owner": uids[0], "prev": uids[1], "mine": uids[2],
       "old": old_run, "new": new_run}
    c, err = {}, None
    try:
        c = cells_of(psql(fixture))
    except Exception as ex:  # noqa: BLE001
        err = str(ex)[:240]
    ok("V2 夹具（死种 + 一行 status=done）：旧列表 rows=%s hit=%s、"
       "新列表 rows=%s hit=%s、claim 写入=%s（探针种 id=%s）"
       % (c.get("OLDROWS"), c.get("OLDHIT"), c.get("NEWROWS"),
          c.get("NEWHIT"), c.get("CLAIM"), tid),
       not err and c.get("OLDHIT") == "1" and c.get("NEWHIT") == "0"
       and c.get("CLAIM") == "0",
       "旧列表不 hit＝夹具没造出缺陷条件（红的是尺）；新列表还 hit＝口径"
       "又漏回 open；err=%s" % (err or "无"))
    ok("V3 夹具零残留（resurrections 回读=%s，事前=%s）"
       % (c.get("RESIDUE"), before),
       c.get("RESIDUE") is not None and c.get("RESIDUE") == before,
       "回读多于事前＝夹具漏了 ROLLBACK，演示站会挂着假的复活任务")
    # ---------- V4 现网账面 ----------
    dist = psql("SELECT COALESCE(string_agg(status || ':' || c::text, "
                "', '), '表空') FROM (SELECT status, count(*) c FROM "
                "resurrections GROUP BY status) t;")
    ok("V4 账面自证：现网 resurrections 分布读数取到（=%s；空表＝本批对现网"
       "零行为变化，非空须逐状态重新定性）" % dist, dist not in ("", "?"),
       "读不到分布＝库连接或表名变了")
    if "--selftest" in sys.argv:
        selftest(tid)
    summary()


def selftest(tid):
    """把列表排除谓词翻回「只排 open」⇒ V1a/V2 必然红；按字节还原。

    排除谓词在 res_list_sql.rs 的列表 SQL 与 count_sql() 里各出现一次
    （原文带 `\\` 续行）；这里只翻**第一处**（列表 SQL 在前）。
    """
    p = os.path.join(ROOT, RS_LIST_NOW)
    snap = io.open(p, "rb").read()
    txt = snap.decode("utf-8").replace("\r\n", "\n")
    a = ("NOT EXISTS (SELECT 1 FROM resurrections r \\\n"
         "                WHERE r.torrent_id = t.id)")
    b = ("NOT EXISTS (SELECT 1 FROM resurrections r \\\n"
         "                WHERE r.torrent_id = t.id AND r.status = 'open')")
    if txt.count(a) != 2:
        ok("S0 负控锚点在册（命中 %d，应为 2：列表 + 计数）" % txt.count(a),
           False, "锚点搬家了，先去看 res_list_sql.rs 现在长什么样")
        return
    try:
        io.open(p, "wb").write(txt.replace(a, b, 1).encode("utf-8"))
        flipped = instantiate(
            list_sql(RS_LIST_NOW)).replace("$1", "50").replace("$2", "0")
        uids = psql("SELECT string_agg(id::text, ',') FROM (SELECT id FROM "
                    "users ORDER BY id LIMIT 3) t;").split(",")
        probe = ("\\set ON_ERROR_STOP on\nBEGIN;\n"
                 "UPDATE torrents SET approval_status = 1, seeders = 0, "
                 "owner_id = %(owner)s WHERE id = %(tid)s;\n"
                 "INSERT INTO resurrections (torrent_id, user_id, "
                 "required_hours, reward_sparks, status, finished_at) VALUES "
                 "(%(tid)s, %(prev)s, 1, 5000, 'done', now());\n"
                 "SELECT 'HIT|' || count(*) FILTER (WHERE x.torrent_id = "
                 "%(tid)s)::text FROM (%(flipped)s) x;\nROLLBACK;"
                 % {"owner": uids[0], "prev": uids[1], "tid": tid,
                    "flipped": flipped})
        hit = cells_of(psql(probe)).get("HIT")
        ok("S1 负控：翻回旧口径后判据抓到 status 限定（抓到=%s，终态行重新"
           "被当可领 hit=%s）" % (STATUS_OLD in flipped, hit),
           STATUS_OLD in flipped and hit == "1", "翻红了没抓到＝判据不承重")
    finally:
        io.open(p, "wb").write(snap)
    back = io.open(p, "rb").read() == snap
    ok("S2 负控还原：按字节回到翻转前（%s）且正向复跑无 status 限定（%s）"
       % (back, STATUS_OLD not in list_sql(RS_LIST_NOW)),
       back and STATUS_OLD not in list_sql(RS_LIST_NOW),
       "还原不干净＝把翻转态留在了工作树")


if __name__ == "__main__":
    main()
