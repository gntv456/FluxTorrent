#!/usr/bin/env python3
"""压测身份派生：passkey / info_hash / peer_id / 来源 IP / 种子大小 + peer 清单。

`flux_load.py`（发压）与 `flux_seed.py`（造数/清数）共用这一份——两边的
身份必须由同一条公式算出来，否则 announce 里的 passkey 对不上库里的行。
同样的 `--peers` + `--secret` + `--seed` 永远生成同一批身份。
"""

from __future__ import annotations

import hashlib
import math
import random
from dataclasses import dataclass

# 与主站同口径
PEERS_PER_SWARM = 5.5
TORRENTS_PER_USER = 71
SEEDER_RATIO = 0.97

# RFC5737 文档段：192.0.2.0/24、198.51.100.0/24、203.0.113.0/24，共 768 个地址。
# ⚠ 只在**最后一字节**上取值。第三字节一旦 +1 就是真实分配的地址段
#   （192.0.3.x 等），tracker 的回连探测会真的去连那些机器。
# 768 个地址对 80 万 peer ⇒ 每个 IP 约 1,000 个 peer。这与现网一致（做种盒/
# NAT 后本来就是很多 peer 共用一个出口），且每个 IP 的速率远低于
# `ANN_RATE_IP_PER_MIN=3600`。
DOC_NETS = [(192, 0, 2), (198, 51, 100), (203, 0, 113)]
IPS_PER_NET = 256


@dataclass(frozen=True)
class Peer:
    idx: int
    user: int          # 1-based 压测用户序号
    torrent: int       # 1-based 压测种子序号
    peer_id: str       # 20 字节
    info_hash: str     # 40 hex
    xff: str


def passkey_of(user: int, secret: str) -> str:
    """32 位 hex（users.passkey 是 bpchar(32)，tracker 用 `$1::bpchar(32)` 查）。"""
    return hashlib.sha256(f"{secret}:pk:{user}".encode()).hexdigest()[:32]


def info_hash_of(torrent: int, secret: str) -> str:
    return hashlib.sha1(f"{secret}:ih:{torrent}".encode()).hexdigest()


def peer_id_of(idx: int) -> str:
    # Azureus 风格 `-FLxxxx-` + 12 位随机样；都是可打印 ASCII，percent-encode 安全
    return f"-FL{idx % 10000:04d}-{idx:012d}"[:20]


def xff_of(idx: int) -> str:
    """从三段文档段里确定性地取一个地址（多 peer 共用，见 DOC_NETS 注释）。"""
    total = len(DOC_NETS) * IPS_PER_NET
    k = idx % total
    a, b, c = DOC_NETS[k // IPS_PER_NET]
    return f"{a}.{b}.{c}.{k % IPS_PER_NET}"


def size_of(torrent: int) -> int:
    """种子的 size（字节）。造数 SQL 与发压端共用这一条公式——tracker 拒绝
    `left > size`（fake announce），leecher 的 left 必须按真实 size 取。
    最小 1 MiB：更小的种子在 size 上没有意义，也避免 left 取到 0。"""
    return (1 + (torrent * 7919) % 8000) * 1024 * 1024


def build_plan(peers: int, secret: str, seed: int,
               shard: int | None = None, shards: int = 1):
    """生成 (users, torrents, [Peer])。

    swarm 规模按对数正态抽，凑到总 peer 数为人均挂种所决定——即 swarm 分布
    是因、peer 总数是果。为了让 --peers 精确可控，这里反过来：先定
    种子数 = peers / 5.5，再给每个种子抽一个对数正态的规模，截断到
    [1, 300]，最后按多退少补把总数校准到 peers。

    `shard`/`shards`：只保留 idx % shards == shard 的 peer。**随机数的调用序列
    与不分片时完全相同**（每个 peer 仍然各抽一次 randint，只是不建对象），
    所以留下的 peer 的 idx / user / info_hash / passkey 与全量计划逐一相同。
    这样做而不是「全量生成再过滤」是为了内存：110 万 peer 的全量计划约
    400MB/容器，8 个分片就是 3.2GB——2026-12-16 在 8G 的百灵上实测，压测端
    自己占的内存比 tracker 还多，把被测系统的余量挤没了（触发宿主机 OOM）。
    """
    rng = random.Random(seed)
    n_torrents = max(1, round(peers / PEERS_PER_SWARM))
    n_users = max(1, round(peers / TORRENTS_PER_USER))

    # 对数正态：中位数 4，长尾到 ~300（主站实测 p50=4 / p99=40 / max≈302）。
    # σ=1.05 是对着这三个分位点校的：σ=0.85 时 p99 只有 29、max 109，
    # 尾部太薄 ⇒ 热门种的 peer 列表构建压力测不出来。
    sizes = []
    for _ in range(n_torrents):
        s = int(round(rng.lognormvariate(math.log(4), 1.05)))
        sizes.append(min(max(s, 1), 300))
    diff = peers - sum(sizes)
    # 多退少补：从最大的 swarm 里退、往非最大 swarm 里补
    i = 0
    while diff != 0:
        j = i % n_torrents
        if diff > 0 and sizes[j] < 300:
            sizes[j] += 1
            diff -= 1
        elif diff < 0 and sizes[j] > 1:
            sizes[j] -= 1
            diff += 1
        i += 1

    out: list[Peer] = []
    idx = 0
    # 每个种子里的 peer 来自不同用户（同一 swarm 里同账号只算一个 seeder，
    # 全给同一个账号会让计数去重把规模吃掉）
    user_cursor = 0
    for t in range(1, n_torrents + 1):
        ih = info_hash_of(t, secret)
        for _ in range(sizes[t - 1]):
            u = user_cursor % n_users + 1
            user_cursor += rng.randint(1, 3)
            # 随机数照抽、对象只给本片建（见 docstring：调用序列不变）
            if shard is None or idx % shards == shard:
                out.append(
                    Peer(
                        idx=idx,
                        user=u,
                        torrent=t,
                        peer_id=peer_id_of(idx),
                        info_hash=ih,
                        xff=xff_of(idx),
                    )
                )
            idx += 1
    return n_users, n_torrents, out
