"""按 tracker 活跃 peer 快照回填 snatches.seeding（2026-11-06 迁站修复）。

背景：迁站后客户端集中 announce，announce 事件洪峰把 Redis 流
（flux:announce）压到 1.7 万条积压，worker 消费速率追不上生产速率 ⇒
用户的 announce 迟迟没被消费 ⇒ `snatches.seeding` 不置真 ⇒ 用户资料页
「做种数」显示 0 / 偏小（uid 10058 显示 0、uid 13482 显示 2）。

tracker 侧是 peer 状态的权威：它周期性把活跃 peer 快照写到 Redis
（peer 表自带 30 分钟 GC）。快照有两种形态，本脚本都认：
  · 2026-12-14 起：分块快照 `flux:tsnap:{a|b}:{info_hash}`（每个 swarm
    一个 Hash），`flux:tsnap:cur` 指向最近一轮完整写入的空间；
  · 更早：单键 `flux:tracker:peers`（TTL 1800s），
    格式 `[[info_hash, [Peer, …]], …]`。
两种形态的 Peer 里都带 `user_id` 与 `left`（left=0 即做种中）。本脚本按快照
直接回填「当前在种」的 (user_id, torrent_id) 对，让做种数立刻恢复，不等
事件流消化。

只做加法（置 seeding=TRUE）；停种的清理由 worker 的 sweep.rs 按
last_seen 超时负责，本脚本不越权改 FALSE，避免把快照未覆盖的历史行误伤。

用法（服务器侧）：
    python3 scripts/resync_seeding_from_tracker.py
    python3 scripts/resync_seeding_from_tracker.py --dry-run
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
from collections import defaultdict

REDIS_CONTAINER = "flux-redis"
PG_CONTAINER = "flux-postgres"
REDIS_KEY = "flux:tracker:peers"
ENV_FILE = "/opt/fluxtorrent/docker/.env"
DB_NAME = "fluxtorrent"
DB_USER = "flux"


def read_env(path: str) -> dict[str, str]:
    out: dict[str, str] = {}
    if not os.path.exists(path):
        return out
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def _run_cli(pw: str, args: list[str], stdin: str | None = None) -> str:
    """跑一次 `docker exec … redis-cli --json`，返回 stdout。

    失败要说人话：密码错 / 没设密码 / 容器不存在，各自是不同的处置，
    不能都变成下游一句莫名其妙的 JSONDecodeError。redis-cli 遇到认证问题
    仍以 0 退出、把 `AUTH failed: …` 打进 stdout，所以必须查输出内容。"""
    proc = subprocess.run(
        ["docker", "exec", "-i", REDIS_CONTAINER,
         "redis-cli", "-a", pw, "--no-auth-warning", "--json", *args],
        input=stdin, capture_output=True, text=True, check=False,
    )
    out = proc.stdout
    err = proc.stderr.strip()
    for blob in (out, err):
        for mark in ("AUTH failed", "NOAUTH", "WRONGPASS"):
            if mark in blob:
                first = next(
                    (ln for ln in blob.splitlines() if mark in ln), mark)
                raise RuntimeError(
                    f"Redis 认证失败：{first.strip()}（检查 .env 的 REDIS_PASSWORD "
                    f"是否与容器 {REDIS_CONTAINER} 一致）")
    if proc.returncode != 0:
        raise RuntimeError(err or out.strip() or "redis-cli failed")
    if err:
        raise RuntimeError(err)
    # redis-cli 遇到命令级错误（WRONGTYPE / OOM / 语法错）**仍以 0 退出**，
    # 把 `error:"…"` 打进 stdout（redis:7-alpine 实测）。不拦的话它会流到
    # 下游变成一句莫名其妙的 JSONDecodeError。逐行查：stdin 批量模式下
    # 一行一个回复，只要有一行是 error 就整批报错——宁可不回填，也不拿着
    # 半份快照去改库。
    for ln in out.splitlines():
        if ln.startswith("error:"):
            raise RuntimeError(
                f"redis-cli 命令出错（未改动任何数据）：{ln.strip()}")
    return out


def redis_cli(pw: str, *args: str) -> str:
    """跑一条 redis-cli，`--json` 输出合法 JSON。

    不要用 `--no-raw`：那不是 JSON，而是 Redis 自己的嵌套列表文本
    （`1) "0"` / `2) 1) "key"`），只有单字符串值的 `GET` 碰巧能当 JSON 解。"""
    return _run_cli(pw, list(args)).strip()


def _parse(raw: str):
    """`--json` 输出的单个值：字符串值若是 JSON 文本（Peer）再解一层。"""
    if not raw or raw == "null":
        return None
    payload = json.loads(raw)
    if isinstance(payload, str):
        try:
            return json.loads(payload)
        except ValueError:
            return payload  # 普通字符串（如 cur 的 "a"）
    return payload


def _hvals_batched(pw: str, keys: list[str], size: int = 400) -> list[list]:
    """一次 docker exec 读一批桶（命令走 stdin），返回与 keys 对齐的结果。

    每桶一次 `docker exec` 在主站是 2.3 万次子进程调用；并批后是几十次。"""
    out: list[list] = []
    for i in range(0, len(keys), size):
        chunk = keys[i:i + size]
        # 键来自 SCAN，形如 flux:tsnap:a:<40 位 hex>，不含引号/空白
        script = "".join(f'HVALS "{k}"\n' for k in chunk)
        stdout = _run_cli(pw, [], stdin=script)
        lines = [ln for ln in stdout.splitlines() if ln.strip()]
        if len(lines) != len(chunk):
            raise RuntimeError(
                f"HVALS 批次回复数不符：发出 {len(chunk)} 条，收到 {len(lines)} 行")
        out.extend(json.loads(ln) for ln in lines)
    return out


def fetch_snapshot(pw: str) -> list | None:
    """读 tracker peer 快照，统一成 `[[info_hash, [Peer, …]], …]`。

    两种形态都认（tracker 2026-12-14 起写分块快照，旧单键只在升级窗口内
    还在）：
      · 分块：`flux:tsnap:cur` 指向最近一轮完整写入的空间（"a"/"b"），
        `flux:tsnap:{空间}:{info_hash}` 是每个 swarm 一个 Hash；
      · 旧单键：`flux:tracker:peers` 一个 JSON 值。

    返回 None = 两种来源都没有（tracker 没写过快照 / Redis 键不对）。
    调用方必须据此报错：本脚本是一次性修复，**静默空跑比失败更糟**——
    旧实现在这里返回 `[]`，`snapshot swarms=0` 之后「成功」退出。
    """
    # 分块快照读两遍才算数：写入方每轮切完 `flux:tsnap:cur` 只给 2 秒宽限
    # 就清旧空间。本函数「GET cur → SCAN → 分批 HVALS」在主站规模下要跑
    # 好几秒——若恰好在切换前后启动，SCAN/HVALS 会在中途读到已被清空的
    # 桶（空数组），那些种子的 seeding 就静默漏回填。读完复查 cur：变了
    # 就说明撞上了切换，重来（最多 3 次；每轮快照 60s，连撞 3 次不可能）。
    for _ in range(3):
        slot = _parse(redis_cli(pw, "GET", "flux:tsnap:cur"))
        if slot not in ("a", "b"):
            break
        snap, changed = _read_slot(pw, slot)
        if not changed:
            return snap
    return _parse(redis_cli(pw, "GET", REDIS_KEY))


def _read_slot(pw: str, slot: str) -> tuple[list, bool]:
    """读一个空间的全部桶。返回 (快照, 读取期间 cur 是否被切走)。"""
    prefix = f"flux:tsnap:{slot}:"
    keys: list[str] = []
    cursor = "0"
    while True:
        # 回复形如 ["<cursor>", ["key", …]]；cursor 是字符串，"0" = 扫完
        cursor, batch = json.loads(
            redis_cli(pw, "SCAN", cursor, "MATCH", prefix + "*",
                      "COUNT", "1000"))
        keys.extend(batch)
        if cursor == "0":
            break
    snap = []
    for key, vals in zip(keys, _hvals_batched(pw, keys)):
        peers = [p for p in (map(_parse, vals)) if p]
        snap.append([key[len(prefix):], peers])
    after = _parse(redis_cli(pw, "GET", "flux:tsnap:cur"))
    return snap, after != slot


def psql(sql: str, pw: str, stdin_data: str | None = None) -> str:
    """跑 SQL（走 stdin，不进命令行——12 万组 VALUES 会撑爆 argv）。
    带 -v ON_ERROR_STOP=1：SQL 报错即非零退出，防止半途错误被吞。"""
    proc = subprocess.run(
        [
            "docker", "exec", "-i", PG_CONTAINER,
            "psql", "-U", DB_USER, "-d", DB_NAME, "-A", "-t",
            "-v", "ON_ERROR_STOP=1",
        ],
        capture_output=True,
        text=True,
        check=False,
        input=stdin_data if stdin_data is not None else sql,
    )
    if proc.returncode != 0 or proc.stderr.strip():
        raise RuntimeError(proc.stderr.strip() or "psql failed")
    return proc.stdout


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument(
        "--with-torrents",
        action="store_true",
        help="同时重算 torrents.seeders（重，默认跳过）",
    )
    args = ap.parse_args()

    env = read_env(ENV_FILE)
    redis_pw = env.get("REDIS_PASSWORD", "")
    snap = fetch_snapshot(redis_pw)
    if snap is None:
        raise SystemExit(
            "Redis 里没有 tracker peer 快照（flux:tsnap:cur 与 "
            f"{REDIS_KEY} 都不存在）：tracker 未启动过一轮快照，或容器/键不对。"
            "未改动任何数据。"
        )
    print(f"snapshot swarms={len(snap)}")

    seeding: dict[str, set[int]] = defaultdict(set)
    total_peers = 0
    for entry in snap:
        if not isinstance(entry, list) or len(entry) < 2:
            continue
        ih, peers = entry[0], entry[1]
        if not isinstance(peers, list):
            continue
        for p in peers:
            if not isinstance(p, dict):
                continue
            total_peers += 1
            uid = p.get("user_id") or 0
            left = p.get("left")
            if uid and (left is None or left == 0):
                seeding[ih].add(int(uid))
    pairs = sum(len(v) for v in seeding.values())
    print(f"peers={total_peers} seeding_pairs={pairs} hashes={len(seeding)}")

    if args.dry_run:
        return

    # info_hash(hex) → torrent_id
    hash_rows = psql(
        "SELECT raw_info_hash || ':' || id FROM torrents "
        "WHERE raw_info_hash IS NOT NULL",
        redis_pw,
    )
    mapping = {}
    for line in hash_rows.splitlines():
        if ":" not in line:
            continue
        h, tid = line.rsplit(":", 1)
        mapping[h.strip()] = int(tid.strip())
    print(f"torrent hash map={len(mapping)}")

    values: list[str] = []
    for ih, uids in seeding.items():
        tid = mapping.get(ih)
        if not tid:
            continue
        for uid in uids:
            values.append(f"({uid},{tid})")
    if not values:
        print("no pairs to apply")
        return

    vals = ",".join(values)
    sql = (
        "UPDATE snatches s SET seeding = TRUE "
        "FROM (VALUES " + vals + ") AS v(user_id, torrent_id) "
        "WHERE s.user_id = v.user_id AND s.torrent_id = v.torrent_id "
        "AND NOT s.seeding;"
    )
    out = psql(sql, redis_pw)
    print(f"updated rows: {out.strip() or '0'}")

    # 种子级 peer 计数（torrents.seeders）重算：一次要刷两万多行，
    # 单独开关——默认跳过（周期任务跑这个太重，跟 worker 抢 DB）。
    if args.with_torrents:
        sql2 = (
            "UPDATE torrents t SET seeders = COALESCE(c.n, 0) FROM ("
            "SELECT torrent_id, count(*) AS n FROM (VALUES "
            + vals
            + ") AS v(user_id, torrent_id) GROUP BY torrent_id) c "
            "WHERE c.torrent_id = t.id AND t.seeders <> c.n;"
        )
        out2 = psql(sql2, redis_pw)
        print(f"torrents seeders resynced: {out2.strip() or '0'}")


if __name__ == "__main__":
    main()
