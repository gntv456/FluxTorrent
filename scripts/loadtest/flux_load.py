#!/usr/bin/env python3
"""FluxTorrent tracker 容量压测 · 发压端（fill / steady）。

`scripts/announce_bench.py` 测不了规模：它每个线程用**同一个** peer_id +
同一个 info_hash 循环发，表里始终只有并发数那么多个 peer。本脚本让每个
模拟 peer 有独立的 (用户, 种子, peer_id, 来源 IP)，表里真的落 N 个 peer。

形态照主站实测（2026-12-14，hxpt-prod）：
  · 活跃 peer 13 万 / swarm 2.3 万 ⇒ ≈5.5 peer/swarm
  · 人均挂种 ≈71
  · swarm 规模 p50=4 / p99=40 / max≈300（对数正态，不是均匀）
  · 做种占绝大多数（left=0），leecher 很少
身份派生与 peer 清单在 `flux_ident.py`；造数 / 清数 / 清单在 `flux_seed.py`。

来源 IP —— ⚠ 这里踩过一个坑，别再想用 X-Forwarded-For 伪造：
  tracker 的 `client_ip`（http_track/ip_trust.rs）只采信**可回连的公网地址**
  做 XFF。文档段（192.0.2.x 等）、私网段、CGNAT 一律 `injectable_ip` 拒绝
  ⇒ **回落到 socket 对端**。结果：13 万 peer 的 XFF 全被丢弃，请求全算成
  压测容器自己的 IP，撞 `ANN_RATE_IP_PER_MIN=3600`（实测：400 rps 的灌表
  只有 60/s 被放行，其余全被拒「announce 频率超限（IP）」）。
  也不能改用真公网 IP：tracker 每 5 分钟的回连探测会去连那些陌生机器。
  ⇒ 本脚本仍带文档段 XFF（无害：被忽略），**限流靠多容器分摊**：
     `--shards N --shard i`，每个容器一个 IP、各享一份 3600/min = 60 rps。
     这与现网「一个 NAT 出口后面很多 peer」同形态；`ANN_RATE_USER_PER_MIN`
     按 user_id 计，不受影响。
  （tracker 这个拒绝是对的——防 IP 伪造污染限流键和 peer 表。）

用法（容器内跑，宿主机零残留；镜像 `lt-load:1` = python:3.13-slim + aiohttp，
三个 flux_*.py 放同一目录挂进容器）：
  docker run -d --name lt-shard$i --network docker_default -v /root/lt:/lt \\
    lt-load:1 python /lt/flux_load.py --mode fill ...

两个模式：
  fill    把 peer 清单里的每个 peer 发一遍（灌表）。受 --rps 限速。
  steady  灌满之后：每个 peer 按 interval 周期重发，持续 --duration 秒。
          这是「稳态 announce 速率」= N / interval，由 N 决定，不该被 --rps
          卡住——--rps 只是发压端的并发保护。

peer 清单是确定性的：同样的 --peers 与 --seed 永远生成同一批身份，
fill 与 steady、以及不同档位之间可以复用。
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import random
import signal
import sys
import time

import aiohttp

# 三个 flux_*.py 同目录平铺挂进容器（`-v /root/lt:/lt`）；`python -I` 不把脚本
# 目录放进 sys.path，这里显式加，隔离模式下也能 import。
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from flux_ident import (  # noqa: E402
    SEEDER_RATIO, Peer, build_plan, passkey_of, size_of,
)


def announce_url(base: str, p: Peer, passkeys: dict[int, str], seeder: bool,
                 rng: random.Random) -> str:
    from urllib.parse import quote
    ih = bytes.fromhex(p.info_hash)
    pid = p.peer_id.encode()
    # leecher 的 left 取该种子 size 的 1%~60%：必须 ≤ size（tracker 拒 fake
    # announce），且 >0 才算下载中。早先随机到 256MB 而种子最小只有 1MiB，
    # 每 16k 个 peer 就有约 6 个被拒——是自己造的噪音。
    left = 0 if seeder else rng.randint(1, int(size_of(p.torrent) * 0.6))
    up = rng.randint(0, 1 << 34) if seeder else 0
    qs = (
        f"info_hash={quote(ih)}"
        f"&peer_id={quote(pid)}"
        f"&port=6881&uploaded={up}&downloaded=0&left={left}"
        f"&compact=1&numwant=50"
    )
    return f"{base}/announce/{passkeys[p.user]}?{qs}"


class Stats:
    def __init__(self) -> None:
        self.ok = 0
        self.fail = 0
        self.lat: list[float] = []
        self.reasons: dict[str, int] = {}
        self.first_err: str | None = None

    def note(self, ms: float, ok: bool, reason: str = "") -> None:
        if ok:
            self.ok += 1
        else:
            self.fail += 1
            if reason:
                self.reasons[reason] = self.reasons.get(reason, 0) + 1
            if self.first_err is None:
                self.first_err = reason
        self.lat.append(ms)

    def snapshot(self) -> dict:
        lat = sorted(self.lat)
        n = len(lat)

        def pct(p: float) -> float:
            return lat[min(n - 1, int(n * p))] if n else float("nan")

        return {
            "ok": self.ok,
            "fail": self.fail,
            "p50_ms": round(pct(0.50), 2),
            "p95_ms": round(pct(0.95), 2),
            "p99_ms": round(pct(0.99), 2),
            "max_ms": round(lat[-1], 2) if n else None,
            "reasons": dict(sorted(self.reasons.items(),
                                   key=lambda kv: -kv[1])[:6]),
        }

    def window(self, done_before: int) -> dict:
        """只统计第 done_before 个已完成请求之后的延迟——报告行里用窗口
        分位数而不是累计值：累计 p99 会被前面所有快请求摊平，拐点出现后要
        很久才反映到数字上，而压测要找的恰恰是拐点。

        done_before 是上一次报告时的「成功 + 失败」总数（lat 按完成顺序
        追加，成功失败混在一起），不是其中一类。"""
        lat = sorted(self.lat[done_before:])
        n = len(lat)

        def pct(p: float) -> float:
            return lat[min(n - 1, int(n * p))] if n else float("nan")

        return {"n": n, "p50": pct(0.50), "p95": pct(0.95),
                "p99": pct(0.99), "max": lat[-1] if n else float("nan")}


def _is_failure(body: bytes) -> str | None:
    """bencode 失败响应：d14:failure reasonNN:...e。返回原因文本或 None。"""
    if body.startswith(b"d14:failure reason"):
        try:
            i = body.index(b":", 18)  # 跳过 "d14:failure reasonNN"
            return body[i + 1:-1].decode("utf-8", "replace")[:60]
        except ValueError:
            return "failure(unparsed)"
    return None


async def _one(session, url: str, xff: str, stats: Stats,
              sem: asyncio.Semaphore):
    async with sem:
        t0 = time.perf_counter()
        try:
            async with session.get(
                url,
                headers={"X-Forwarded-For": xff, "User-Agent": "FluxLoad/1.0"},
            ) as resp:
                body = await resp.read()
            ms = (time.perf_counter() - t0) * 1000
            reason = _is_failure(body)
            stats.note(ms, reason is None, reason or "")
        except Exception as e:  # 网络层错误
            ms = (time.perf_counter() - t0) * 1000
            stats.note(ms, False, f"{type(e).__name__}")


def _install_stop_handler(stop: dict) -> None:
    """Ctrl+C / SIGTERM ⇒ 优雅收尾（不再派发新请求，等在飞的回完）。

    Windows 的 asyncio 没有 `loop.add_signal_handler`（直接 NotImplemented），
    退回 `signal.signal`。只置标志位，不在信号处理函数里碰 loop。
    """
    def on_sig(*_):
        stop["v"] = True

    loop = asyncio.get_running_loop()
    for s in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(s, on_sig)
        except (NotImplementedError, AttributeError, RuntimeError):
            try:
                signal.signal(s, on_sig)
            except (ValueError, OSError):
                pass


class _Report:
    """进度行同时打到 stdout 与 --log 文件。

    ⚠ 进度只写在容器 stdout 里是不够的（2026-12-15 实测踩坑）：两个编排
    脚本共用容器名，后起的 `docker rm -f` 把先起的容器连同它的日志一起
    删了——一整档的汇总行就此丢失，只能靠中途的单点读数重建。把卷挂进来
    落盘，容器没了数据还在。"""

    def __init__(self, path: str | None):
        self.fh = open(path, "a", encoding="utf-8") if path else None

    def __call__(self, line: str) -> None:
        print(line, flush=True)
        if self.fh:
            stamp = time.strftime("%H:%M:%S")
            self.fh.write(f"{stamp} {line}\n")
            self.fh.flush()


async def mode_fill(args, plan, passkeys) -> None:
    n_users, n_torrents, peers = plan
    stats = Stats()
    say = _Report(args.log)
    sem = asyncio.Semaphore(args.concurrency)
    timeout = aiohttp.ClientTimeout(total=15)
    rng = random.Random(args.seed + 1)
    stop = {"v": False}
    _install_stop_handler(stop)

    conn = aiohttp.TCPConnector(limit=0, ttl_dns_cache=300)
    async with aiohttp.ClientSession(
            timeout=timeout, connector=conn) as session:
        t_start = time.monotonic()
        next_report = t_start
        tasks = []

        async def paced(seq):
            """按 --rps 均匀放行：令牌间隔 = 1/rps 秒。"""
            nonlocal next_report
            interval = 1.0 / args.rps if args.rps > 0 else 0.0
            for i, p in enumerate(seq):
                if stop["v"]:
                    break
                if interval:
                    due = t_start + i * interval
                    now = time.monotonic()
                    if due > now:
                        await asyncio.sleep(due - now)
                url = announce_url(args.url, p, passkeys,
                                   rng.random() < SEEDER_RATIO, rng)
                tasks.append(asyncio.create_task(
                    _one(session, url, p.xff, stats, sem)))
                # 不让未完成的 task 无限堆积
                if len(tasks) >= 5000:
                    done, tasks[:] = await asyncio.wait(
                        tasks, return_when=asyncio.FIRST_COMPLETED)
                now = time.monotonic()
                if now >= next_report:
                    el = now - t_start
                    say(f"[fill] {el:7.1f}s  发出 {i + 1:>8}/{len(peers)}"
                        f"  ok={stats.ok} fail={stats.fail}"
                        f"  ({(stats.ok + stats.fail) / max(el, 1e-9):.0f}/s)")
                    next_report = now + 15
        await paced(peers)
        if tasks:
            await asyncio.wait(tasks)
    say("[fill] 完成 " + json.dumps(stats.snapshot(), ensure_ascii=False))


async def mode_steady(args, plan, passkeys) -> None:
    n_users, n_torrents, peers = plan
    stats = Stats()
    say = _Report(args.log)
    sem = asyncio.Semaphore(args.concurrency)
    timeout = aiohttp.ClientTimeout(total=15)
    rng = random.Random(args.seed + 2)
    stop = {"v": False}
    _install_stop_handler(stop)

    interval = args.interval
    expected_rps = len(peers) / interval
    say(f"[steady] {len(peers)} peer × 每 {interval}s 一次 ⇒ 期望 "
        f"{expected_rps:.0f} rps，持续 {args.duration}s")

    conn = aiohttp.TCPConnector(limit=0, ttl_dns_cache=300)
    async with aiohttp.ClientSession(
            timeout=timeout, connector=conn) as session:
        t_start = time.monotonic()
        t_end = t_start + args.duration
        # 每个 peer 的首次发送时刻在 [t_start, t_start+interval) 内均匀铺开，
        # 之后按周期重发——这正是真实客户端拿到 tracker 下发 interval 后的行为。
        #
        # 用堆而不是「列表 + 扫到末尾重排」：堆顶永远是最早到期的，派发后把
        # 下一次 (due+interval) 压回去即可，不用推理重排时机对不对。
        # 序号 seq 单调递增：既做并列时的 tie-breaker，也保证堆里没有重复键。
        import heapq
        heap: list[tuple[float, int, Peer, bool]] = []
        seq = 0
        for p in peers:
            heapq.heappush(
                heap, (t_start + rng.random() * interval, seq, p,
                       rng.random() < SEEDER_RATIO))
            seq += 1
        tasks: set = set()
        next_report = t_start + 30
        win_t = t_start
        win_done0 = 0
        max_inflight = args.concurrency
        while True:
            now = time.monotonic()
            if stop["v"] or now >= t_end:
                break
            # 派发到期的；在飞数封顶在 concurrency（否则 80 万条目的一轮会把
            # 在飞 task 堆到几十万个，量的是压测端自己的内存而不是 tracker）
            while heap and heap[0][0] <= now and len(tasks) < max_inflight:
                due, s, p, seeder = heapq.heappop(heap)
                url = announce_url(args.url, p, passkeys, seeder, rng)
                tasks.add(asyncio.create_task(
                    _one(session, url, p.xff, stats, sem)))
                heapq.heappush(heap, (due + interval, seq, p, seeder))
                seq += 1
            if not heap:
                break
            # 等到：有 task 完成 / 下一个到期时刻 / 报告时刻，三者最早
            wake = min(heap[0][0], next_report, t_end)
            if tasks:
                done, tasks = await asyncio.wait(
                    tasks,
                    timeout=max(0.0, wake - time.monotonic()),
                    return_when=asyncio.FIRST_COMPLETED)
            else:
                await asyncio.sleep(max(0.0, wake - time.monotonic()))
            now = time.monotonic()
            if now >= next_report:
                w = now - win_t
                done_now = stats.ok + stats.fail
                rate = (done_now - win_done0) / max(w, 1e-9)
                win = stats.window(win_done0)
                behind = max(0.0, now - heap[0][0])
                say(f"[steady] {now - t_start:7.1f}s  窗口 {w:5.1f}s "
                    f"{rate:6.1f}/s  累计 ok={stats.ok} fail={stats.fail}"
                    f"  窗口p50={win['p50']:.1f} p95={win['p95']:.1f} "
                    f"p99={win['p99']:.1f} max={win['max']:.0f}ms"
                    f"  滞后={behind:.1f}s"
                    f"  {dict(list(stats.snapshot()['reasons'].items())[:2])}")
                next_report = now + 30
                win_t = now
                win_done0 = done_now
        if tasks:
            await asyncio.wait(tasks)
    say("[steady] 完成 " + json.dumps(stats.snapshot(), ensure_ascii=False))


async def _amain(args) -> None:
    # fill / steady 只生成本片的 peer（内存，见 build_plan）。造数 / 清数 /
    # 清单在 flux_seed.py。
    sharded = args.shards > 1
    plan = build_plan(args.peers, args.secret, args.seed,
                      shard=args.shard if sharded else None,
                      shards=args.shards)
    n_users, n_torrents, peers = plan
    if sharded:
        # 分片：每个压测容器只发 idx % shards == shard 的 peer。各容器有自己的
        # IP ⇒ 各享一份 ANN_RATE_IP_PER_MIN（见模块注释「限流」一节）。
        # 按 idx 取模而不是切块：两个相邻 idx 的 peer 属于不同 swarm，分片后
        # 每个容器发的 peer 仍均匀铺在全部 swarm 上。
        print(f"[shard {args.shard}/{args.shards}] 本片 {len(peers)} peer",
              flush=True)
    plan = (n_users, n_torrents, peers)
    # --skip：全局前 N 个 peer 在每片里正好是前 ceil(N/shards) 个（分片按
    # idx % shards 取），所以按片折算着跳。只对 fill 有意义。
    if args.skip and args.mode == "fill":
        per_shard = -(-args.skip // args.shards)
        print(f"[shard {args.shard}/{args.shards}] --skip {args.skip} ⇒ 本片跳过前 "
              f"{per_shard} 个，剩 {max(0, len(peers) - per_shard)} 个",
              flush=True)
        peers = peers[per_shard:]
        plan = (n_users, n_torrents, peers)
    passkeys = {u: passkey_of(u, args.secret)
                for u in range(1, n_users + 1)}
    if args.mode == "fill":
        await mode_fill(args, plan, passkeys)
    else:
        await mode_steady(args, plan, passkeys)


def main() -> None:
    ap = argparse.ArgumentParser(
        description="FluxTorrent tracker 容量压测 · 发压端（fill / steady）")
    ap.add_argument("--url", default="http://flux-tracker:7070",
                    help="tracker announce 基址（不含 /announce）")
    ap.add_argument("--mode", choices=["fill", "steady"], required=True)
    ap.add_argument("--peers", type=int, required=True,
                    help="模拟 peer 总数")
    ap.add_argument("--secret", required=True,
                    help="身份派生密钥（passkey/info_hash 由它 + 序号哈希出来）")
    ap.add_argument("--seed", type=int, default=20261215)
    ap.add_argument("--interval", type=int, default=3600,
                    help="steady 模式的重发周期（秒）= 站点 announce_interval")
    ap.add_argument("--rps", type=float, default=400,
                    help="fill 模式的发压速率上限")
    ap.add_argument("--concurrency", type=int, default=256)
    ap.add_argument("--duration", type=int, default=1800,
                    help="steady 模式持续秒数")
    ap.add_argument("--shard", type=int, default=0,
                    help="分片序号（0-based），与 --shards 配合")
    ap.add_argument("--shards", type=int, default=1,
                    help="总分片数：起 N 个压测容器、各跑一个分片，绕开每 IP 限流")
    ap.add_argument("--log", default=None,
                    help="fill/steady 模式：进度行同时追加到这个文件"
                         "（挂卷进容器；容器被删数据仍在）")
    ap.add_argument("--skip", type=int, default=0,
                    help="fill 模式：跳过全局清单的前 N 个 peer（按分片折算）。"
                         "重跑同一 --peers 时表里的 peer_id 已经存在，重灌只刷新 "
                         "last_seen、表不会变大；要从上次灌到的位置继续，"
                         "用它跳过已灌的部分")
    args = ap.parse_args()
    if args.peers < 1:
        ap.error("--peers 必须 ≥ 1")
    if not (0 <= args.shard < args.shards):
        ap.error("--shard 必须在 [0, --shards) 内")
    asyncio.run(_amain(args))


if __name__ == "__main__":
    main()
