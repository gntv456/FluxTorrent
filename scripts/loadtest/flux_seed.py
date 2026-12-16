#!/usr/bin/env python3
"""压测造数 / 清数 / 清单（自 flux_load.py 拆出，500 行门禁）。

三个模式，输出都是写到 stdout 的文本，由调用方喂给 psql / 落盘：
  seed-sql     --peers N --secret S [--mark lt_]      造 N 个 peer 对应的用户与种子
  cleanup-sql  … --cleanup-phase audit|delete          只读盘点 / 按前缀精确删除
  manifest     … [--manifest FILE]                    身份清单（JSON）

身份公式在 flux_ident.py（与发压端共用）。发压（fill / steady）见 flux_load.py。

标记：用户名 `<mark><序号>`、种子名 `<mark><序号>`、种子 `approval_status=0`
（待审）且 `owner_id IS NULL`。标记默认 `lt_`，`--mark` 可改——同一个库里要
并存两份计划（两份 `--secret`）时必须给第二份换标记，否则用户名/种子名
撞唯一索引（2026-12-16 在百灵上实测：第二份种子 SQL 直接撞第一份的 `lt_1`）。
三个决定各自的原因：
  · 待审 = 对外不可见：不进百灵的种子列表/首页/搜索；tracker 白名单是
    `approval_status IN (0, 1)`，照常接受 announce。
  · 无主 + `announce_pending_policy=self_seed_only`：非发布者的 announce
    被接受、peer 照常落表、事件照常进流，只是**响应里的 peer 列表被隐藏**。
    被短路的只有「编码 ≤50 个 peer × 6 字节」这一段（微秒级）。
    这个偏差要在结果里注明。
  · 不动 `users.id` 序列之外的任何真实行；清理只按前缀删。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys

# 三个 flux_*.py 同目录平铺挂进容器；`python -I` 不把脚本目录放进 sys.path。
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from flux_ident import (  # noqa: E402
    build_plan, info_hash_of, passkey_of, size_of,
)

LT_MARK = "lt_"  # --mark 的默认值

_MARK_RE = r"[a-z]{1,6}_"


def _lt_like(mark: str) -> tuple[str, str]:
    """清数 SQL 里按前缀取 id 的两条子查询 (users 的, torrents 的)。单引号写成
    SQL 的 `quote_literal(...)` 形式，这样整段能放进 DO 块的字符串字面量里。"""
    def one(table: str, col: str) -> str:
        # 先拼表名/列名，最后才拼 LIKE 模式：模式里有字面的 `%`，不能进 % 格式化
        return ("'SELECT id FROM " + table + " WHERE " + col
                + " LIKE ' || quote_literal('" + mark + "%')")

    return one("users", "username"), one("torrents", "name")


def _emit_manifest(args, n_users, n_torrents, passkeys) -> None:
    users = [{"u": u, "passkey": passkeys[u]} for u in range(1, n_users + 1)]
    manifest = {
        "secret": args.secret,
        "seed": args.seed,
        "peers": args.peers,
        "users": n_users,
        "torrents": n_torrents,
        "user_rows": users,
        "torrent_hashes": [info_hash_of(t, args.secret)
                           for t in range(1, n_torrents + 1)],
    }
    out = sys.stdout
    if args.manifest and args.manifest != "-":
        out = open(args.manifest, "w", encoding="utf-8")
    json.dump(manifest, out, ensure_ascii=False)
    out.write("\n")
    if out is not sys.stdout:
        out.close()


def _emit_seed_sql(args, n_users, n_torrents, passkeys) -> None:
    """造数 SQL。

    两段都是「COPY 进临时表 → INSERT … SELECT」而不是直接 COPY 目标表：
    COPY 的数据行里**不能写表达式**（`now() - N` 会被当成 timestamptz 字面量
    解析，报 "time zone displacement out of range"——在真 schema 上试出来的）。
    时间列因此只能在 INSERT … SELECT 里算。

    本模式**不负责清数**：清数走 `cleanup-sql --phase delete`（它按外键动态
    找依赖）。这里只造，重复执行会撞唯一索引——这是有意的保护。
    """
    w = sys.stdout.write
    w("-- FluxTorrent 压测造数\nBEGIN;\n")
    w("CREATE TEMP TABLE lt_u (username citext, email citext, "
      "passkey bpchar(32), age_secs bigint) ON COMMIT DROP;\n")
    w("CREATE TEMP TABLE lt_t (info_hash text, name text, category_id int, "
      "size bigint, numfiles int) ON COMMIT DROP;\n\n")
    w("COPY lt_u (username, email, passkey, age_secs) FROM stdin;\n")
    day = 86400
    for u in range(1, n_users + 1):
        # 注册时长往前推 400 天：过任何「注册满 N 天」的门槛
        w(f"{args.mark}{u}\t{args.mark}{u}@loadtest.invalid\t{passkeys[u]}\t"
          f"{400 * day + u}\n")
    w("\\.\n")
    w("COPY lt_t (info_hash, name, category_id, size, numfiles) FROM stdin;\n")
    for t in range(1, n_torrents + 1):
        # size 与发压端同一条公式（size_of），1 MiB ~ 8 GiB
        size = size_of(t)
        w(f"{info_hash_of(t, args.secret)}\t{args.mark}{t}\t{1 + t % 8}\t"
          f"{size}\t1\n")
    w("\\.\n\n")
    # class_id=1（百灵的「听客」= 最低正常等级，min_ratio=0）。不用 0：
    # 0 是「禁声」——封禁态等级，百灵真实用户里一个都没有，不该拿它当基线。
    w("INSERT INTO users (username, email, pass_hash, passkey, "
      "class_id, created_at)\n"
      "SELECT username, email, '!', passkey, 1, "
      "now() - make_interval(secs => age_secs)\n"
      "FROM lt_u;\n\n")
    # 待审 + 无主：对外不可见，tracker 照常接受 announce（见模块注释）
    w("INSERT INTO torrents (info_hash, name, category_id, size, numfiles, "
      "approval_status, created_at, mtime)\n"
      "SELECT info_hash, name, category_id, size, numfiles, 0, now(), now()\n"
      "FROM lt_t;\n\nCOMMIT;\n")


# 清数的「发现查询」：返回所有 (表, 列, 'users'|'torrents') 三元组，audit 与
# delete 共用这一份，保证两者看到的范围一致。
#
# 两类并集——只按外键找会漏掉压测写得最多的表：
#   ① 有外键指向 users/torrents 的列；
#   ② 列名是 user_id / torrent_id 等约定名、但**没有**对应外键的列。百灵库里
#      announce_ips / announce_seen（含所有日分区）/ traffic_ledger（含分区）/
#      cheat_events / spark_ledger / xreport 系都故意不建外键（高频流水，FK
#      拖慢写入）——只按 ① 清理会留下几十万行孤儿流水，毒害 6h 对账任务。
#      （在真 schema 上实测：按 ① 的 audit 漏掉了刚插进去的 announce_ips 行。）
# 排除 `_bak_%`（别人留的备份快照）与临时表；分区表只删叶子（对父表 DELETE
# 会走所有分区，慢且无必要）。
_LT_DISCOVER = (
    "\n  WITH fk AS (\n    SELECT c.conrelid::regclass::text AS t, a.attname "
    "AS col,\n           c.confrelid::regclass::text AS p\n      FROM "
    "pg_constraint c\n      JOIN pg_attribute a ON a.attrelid = c.conrelid AND"
    " a.attnum = ANY (c.conkey)\n     WHERE c.contype = 'f'\n       AND "
    "c.confrelid IN ('users'::regclass, 'torrents'::regclass)\n  ), byname AS "
    "(\n    SELECT c.relname AS t, a.attname AS col,\n           CASE WHEN "
    "a.attname IN ('torrent_id') THEN 'torrents' ELSE 'users' END AS p\n      "
    "FROM pg_class c\n      JOIN pg_namespace n ON n.oid = c.relnamespace AND "
    "n.nspname = 'public'\n      JOIN pg_attribute a ON a.attrelid = c.oid AND"
    " a.attnum > 0\n       AND NOT a.attisdropped\n     WHERE c.relkind IN "
    "('r', 'p')\n       AND c.relname NOT LIKE '\\_bak\\_%'\n       AND "
    "c.relname NOT LIKE 'lt\\_%'\n       AND a.attname IN ('user_id', "
    "'torrent_id', 'uploader_id', 'owner_id',\n                         "
    "'leecher', 'operator_id')\n       AND NOT EXISTS (\n             SELECT 1"
    " FROM pg_constraint k\n              WHERE k.conrelid = c.oid AND "
    "k.contype = 'f' AND a.attnum = ANY (k.conkey))\n  )\n  SELECT t, col, p "
    "FROM fk\n  UNION\n  SELECT t, col, p FROM byname\n"
)

# audit 阶段的 DO 块。`{uid}` / `{tid}` 是 _lt_like 给的两条取 id 子查询。
# SQL 文本与拆分前逐字节相同（清库语句不做「语义等价」的改写）；超 80 列的
# SQL 行用相邻字面量在空格处断开，空格留在行尾。
_AUDIT_DO = """
DO $$
DECLARE r record; n bigint; q text;
  uid text := {uid};
  tid text := {tid};
BEGIN
  CREATE TEMP TABLE lt_audit (tbl text, col text, ref text, rows bigint) """ \
    """ON COMMIT DROP;
  FOR r IN SELECT t, col, p FROM lt_discover LOOP
    BEGIN
      q := format('INSERT INTO lt_audit SELECT %L, %L, %L, count(*) """ \
    """FROM %s WHERE %I IN (%s)',
                  r.t, r.col, r.p, r.t, r.col,
                  CASE WHEN r.p = 'users' THEN uid ELSE tid END);
      EXECUTE q;
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO lt_audit VALUES (r.t, r.col, r.p, NULL);  -- 查不了的记 NULL
    END;
  END LOOP;
END $$;
SELECT * FROM lt_audit WHERE rows IS DISTINCT FROM 0 ORDER BY rows """ \
    """DESC NULLS LAST;
{summary}
ROLLBACK;
"""

_SUMMARY_SQL = (
    "SELECT 'users({m})' AS what, count(*) FROM users "
    "WHERE username LIKE '{mk}'\n"
    "UNION ALL SELECT 'torrents({m})', count(*) FROM torrents "
    "WHERE name LIKE '{mk}';")

# delete 阶段的 DO 块：先删引用方（多遍直到删不动），torrents/users 在外面删。
_DELETE_DO = """
DO $$
DECLARE r record; uid text; tid text; q text; n bigint; total bigint; """ \
    """pass int := 0;
BEGIN
  uid := {uid};
  tid := {tid};
  LOOP
    total := 0; pass := pass + 1;
    FOR r IN SELECT t, col, p FROM lt_discover
              WHERE t NOT IN ('users', 'torrents') LOOP
      BEGIN
        q := format('WITH d AS (DELETE FROM %s WHERE %I IN (%s) """ \
    """RETURNING 1) SELECT count(*) FROM d',
                    r.t, r.col, CASE WHEN r.p = 'users' THEN uid ELSE tid END);
        EXECUTE q INTO n; total := total + COALESCE(n, 0);
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'lt 清数跳过 %.% : %', r.t, r.col, SQLERRM;
      END;
    END LOOP;
    EXIT WHEN total = 0 OR pass >= 6;
  END LOOP;
END $$;
"""

# 按外键/列名发现不到的一类：种子级审计事件挂在「用户 0」名下
# （`cheat_events.user_id = 0`，`agent = 'torrent:<种子 id>'`）。它不指向
# 任何用户 ⇒ 两类发现都抓不到。13 万档实测留下 368 行 `torrent_gap_audit`。
# 在测试种子被删掉**之前**按种子 id 范围删。
_AUDIT_BY_TORRENT = (
    "DELETE FROM cheat_events WHERE user_id = 0 AND agent ~ "
    "'^torrent:[0-9]+$'\n"
    "  AND substring(agent from 9)::bigint IN (SELECT id FROM torrents "
    "WHERE name LIKE '{mk}');\n")

# 再清一遍**孤儿**审计行（2026-12-15 实测漏了 4,483 行）：上面那条与
# `torrent_gap_audit` 作业有竞态——清库事务跑的几分钟里 worker 还在消费
# 积压事件、作业基于当时仍在表的测试种子又写了一批。此时种子已删，改按
# 「种子里已不存在」判定，不依赖名字前缀。真实种子的审计行不受影响。
_AUDIT_ORPHANS = (
    "DELETE FROM cheat_events WHERE user_id = 0 "
    "AND reason = 'torrent_gap_audit'\n"
    "  AND agent ~ '^torrent:[0-9]+$'\n"
    "  AND NOT EXISTS (SELECT 1 FROM torrents t\n"
    "                  WHERE t.id = substring(cheat_events.agent "
    "from 9)::bigint);\n")


def _emit_cleanup_sql(args, mark: str) -> None:
    """清数分两步。

    `--phase audit`（只读）：对发现查询里的每个 (表, 列)，数一遍测试行的数量。
      看完输出、确认每张表的行数都说得通，再跑 delete。

    `--phase delete`：每张表一条 `DELETE … WHERE <列> IN (SELECT id FROM … WHERE
      <前缀>)`。没有测试行的表该语句删 0 行，等价于跳过；有行的被精确删除。
      **不靠 ON DELETE CASCADE**（百灵库多数 FK 是 NO ACTION/RESTRICT）。
      引用方之间互相引用的，多跑几遍直到删不动（幂等）。
    """
    phase = args.cleanup_phase
    w = sys.stdout.write
    mk = mark + "%"
    uid, tid = _lt_like(mark)
    w(f"-- FluxTorrent 压测清数 · {phase}\n")
    discover = ("CREATE TEMP TABLE lt_discover (t text, col text, p text) "
                "ON COMMIT DROP;\n"
                f"INSERT INTO lt_discover{_LT_DISCOVER};\n")
    if phase == "audit":
        w("-- 只读：逐表数测试行的引用数（只列出 ≠ 0 的；NULL = 该表查不了）。\n"
          "-- 包在 BEGIN … ROLLBACK 里：① 保证 absolutely 只读；② ON COMMIT DROP\n"
          "-- 的临时表在自动提交模式下活不过创建它的那条语句。\n")
        w("BEGIN;\n")
        w(discover)
        w(_AUDIT_DO.format(
            uid=uid, tid=tid,
            summary=_SUMMARY_SQL.format(m=mark, mk=mk)))
        return
    # delete
    w("BEGIN;\n")
    w(discover)
    w(_DELETE_DO.format(uid=uid, tid=tid))
    w(_AUDIT_BY_TORRENT.format(mk=mk))
    w(f"DELETE FROM torrents WHERE name LIKE '{mk}';\n")
    w(_AUDIT_ORPHANS)
    w(f"DELETE FROM users    WHERE username LIKE '{mk}';\n")
    w("COMMIT;\n")


def main() -> None:
    ap = argparse.ArgumentParser(
        description="FluxTorrent 压测造数 / 清数 / 清单（发压见 flux_load.py）")
    ap.add_argument("--mode", choices=["seed-sql", "cleanup-sql", "manifest"],
                    required=True)
    ap.add_argument("--peers", type=int, required=True,
                    help="模拟 peer 总数（决定用户数 ≈N/71 与种子数 ≈N/5.5）")
    ap.add_argument("--secret", required=True,
                    help="身份派生密钥（passkey/info_hash 由它 + 序号哈希出来）")
    ap.add_argument("--seed", type=int, default=20261215)
    ap.add_argument("--manifest", default="-",
                    help="manifest 模式输出路径；'-'+默认为 stdout")
    ap.add_argument("--cleanup-phase", choices=["audit", "delete"],
                    default="audit",
                    help="cleanup-sql 模式：audit=只读逐表数引用；delete=动态删")
    ap.add_argument("--mark", default=LT_MARK,
                    help="造数/清数的用户名、种子名前缀（默认 lt_）。同库并存两份"
                         "计划时第二份必须换前缀，否则撞唯一索引。要像 SQL 的 "
                         "LIKE 'mark%' 一样安全，只允许小写字母加下划线")
    args = ap.parse_args()
    if args.peers < 1:
        ap.error("--peers 必须 ≥ 1")
    # 前缀会拼进 LIKE 模式：引号、反斜杠会改变 SQL 结构，必须拒绝。
    # 下划线在 LIKE 里本身就是单字符通配（'lt_%' 也匹配 'ltx1'），旧行为如此。
    if not re.fullmatch(_MARK_RE, args.mark):
        ap.error("--mark 只能是 1~6 个小写字母加下划线，例如 lb_")
    # 这三个模式只要用户数与种子数，不建 peer 对象（150 万个要 ~400MB）。
    n_users, n_torrents, _peers = build_plan(
        args.peers, args.secret, args.seed, shard=0, shards=1)
    passkeys = {u: passkey_of(u, args.secret) for u in range(1, n_users + 1)}
    if args.mode == "manifest":
        _emit_manifest(args, n_users, n_torrents, passkeys)
    elif args.mode == "seed-sql":
        _emit_seed_sql(args, n_users, n_torrents, passkeys)
    else:
        _emit_cleanup_sql(args, args.mark)


if __name__ == "__main__":
    main()
