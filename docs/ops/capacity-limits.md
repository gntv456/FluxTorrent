# 容量边界（压测实测）

> 实测对象：v0.5.25-dev.8，单机 4 核 8G（一台线上测试机），`announce_interval=1800`。
> 实测日期 2026-12-15/16。**带「实测」的是撞到的数字，带「推算」的是按公式
> 算出来的，两者不混写。** 复测方法见文末；配置换了要重跑，不要套用本文数字。
>
> **原始证据**：现存读数见 [evidence/capacity-limits-2026-12-16-readings.md](evidence/capacity-limits-2026-12-16-readings.md)
> （14 个锚点数字有原始行；其余次级数字只有本文转述——该文件头部逐项列了哪些属于哪种情况）。

`multi-node.md` §7 留的那句「量化数字待压测批次补，不拍脑袋」由本文补上。
这里回答两个问题：**一套默认 compose 起的站，同伴数涨到多少会先坏、坏在哪、
坏了是什么样**；以及**把人为限额抬掉之后，这台机器本身能到多少**。

## 一页结论

**两组极限（同一台 4 核 8G 单机，interval 1800）：**

| | 配置 | 可用到 | 不可用 | 墙是什么 |
|---|---|---|---|---|
| **现有配置的极限** | tracker 1g / Redis 512mb（出厂） | **≈97 万 peer** | ≥110 万 | tracker 换页抖动；**不可逆**、不 OOM、healthcheck 仍 healthy |
| **服务器本身的极限** | tracker 2g / Redis 1gb / 池 32（override） | **≈186 万**（测到的最高值，仍在服务） | 未测到 | tracker 贴 2GB 顶、阵发劣化；**整机内存到头**；快照自 85.9 万起停更 |

**默认配置下，tracker 的 announce 路径本身不是瓶颈**（70 万稳态 389 rps 零失败、
29% 单核），先到的线都不是 tracker 的算力：

| 线 | 触发点 | 性质 | 用户看到什么 |
|---|---|---|---|
| **对刷检测拖垮 PG**（实测，最早到） | 同 IP 多用户的形态下 40 万起 | 恶化→瘫痪：PG 4 核全满 | announce 变慢、页面卡；查询超时后**叠加**而不是自愈 |
| **快照闸拒绝**（实测） | **≈47.6 万 peer**（Redis 512mb） | 温和：announce 照收、计费照走 | 详情页的 peer 数/做种数**停更**；tracker 重启后**恢复不出当前表** |
| tracker 重启拒绝窗口（实测） | 70 万表、PG 无余量时 | 约 55 秒 announce 被拒 | 重启后约 1 分钟内全站 announce 报错 |
| 宿主机 OOM（实测） | 同机还有吃内存的进程时 | tracker 被杀重启（3.5s 拉起） | 同上 + 全表靠快照恢复 |
| **tracker 内存撞 cgroup**（实测） | **≈97 万起劣化、≥110 万不可用**（1g + swap 1g） | 恶化且**不可逆**：换页抖动，**不 OOM、不重启** | announce 超时 2% → 7% → 整分钟 100%；表回落后也不恢复 |
| Redis 拒写（推算） | 闸在时到不了；事件流积压 > ~180MB 才可能 | 严重：同库的事件流、限流键一起被拒 | 计费事件丢失、限流失效 |

关键判断：

1. **tracker 的 announce 路径本身不是瓶颈**。70 万 peer 的稳态（389 rps）下 tracker
   只用 29% 单核，p50 4.1ms / p99 55~63ms，**零失败**。它每条 announce 的工作量
   不随表大小增长。
2. **先到的是对刷检测和 47 万的快照闸**——一个在 PG、一个在 Redis `maxmemory`，
   都不是 tracker 决定的。
3. **tracker 自己的内存墙由 `memory` 限额线性决定**：1g → 97 万劣化，2g → 163 万
   劣化（≈60~100 万 peer/GB）。1g 那面墙撞上后**不可逆**（表回落也恢复不了，
   只能重启）；2g 那面是阵发劣化，186 万仍在服务。
4. **「表在内存里」意味着重启的代价与表大小成正比**，而快照是唯一的减震——
   快照闸长期拒绝的站，重启 = 全表重建。Redis `maxmemory` 决定闸的位置
   （512mb → 47.6 万，1gb → 85.9 万），**上量时它要和 tracker 内存一起抬**。
5. **tracker 撞墙时 healthcheck 探不出来**（只连端口）——两组都实测到。
   已改成发真实 HTTP 请求（compose，随 v0.5.25-dev.9 发版）。
6. **`collusion_check` 已修**（组大小上限 + 候选对不回表 + 事务级 `statement_timeout`，
   见「站长该怎么做」），**随 v0.5.25-dev.9 发版**：修好之前它会在某一轮之后把 PG 拖到全满并且
   不再恢复，直到有人手动 `pg_cancel_backend`。

## 各条线怎么来的

### 快照闸（`peers/snapshot/write.rs` 的 `fits`）

写入前先估：`used + peers × 480B + maxmemory/8 ≤ maxmemory`。装不下就**整轮不写**
（保住上一份完整快照，更保住同库的事件流不被挤爆）。

- 测试机 `maxmemory=512mb` ⇒ 余量 64MB ⇒ 理论拒绝点 ≈ 51 万（`used` 里已含一份快照时）。
- **实测拒绝点 47.6 万**（`used=250MB, need=217MB, peers=475,760`）：比理论早，因为
  `used` 里还有事件流积压与合并窗键。
- **实测单条 peer 在快照里占 ≈550B**（`used=250MB / 47.6 万`），比代码注释里主站
  实测的 434B 高 27%——swarm 越小、桶越多，每桶固定开销摊得越薄不了。小 swarm
  形态的站会比主站更早撞闸。

**闸拒绝时发生什么**：每轮打一条 WARN（带 `used_mb / max_mb / need_mb / peers`，
每分钟一条），快照保持上一份、带 TTL 1800s。**30 分钟后快照整体过期**，此后
tracker 重启只能恢复出 0 条。

### tracker 内存

- 实测 RSS 随 peer 数线性，≈ **1.0~1.15 KB/peer**：13 万 148MB / 40 万 468MB /
  70 万 712~808MB（808 是 1,600 rps 档期间的峰值，含请求缓冲）/ **108.7 万 1013MB**。
- 容器限额 `memory: 1g`、`memory-swap` 等于再给 1g。
- **撞限后的形态（实测，见「tracker 内存墙」）：不是 OOM-kill。** 内核先换出，
  swap 预算用不完，进程一直活着；从 ≈97 万 peer 起 announce 开始超时，≥110 万
  整分钟 100%，且不随表回落而自愈。
- **做种 peer 的 TTL 是 `2×interval+120`**（interval 1800 ⇒ 62 分钟），下载中的是
  `interval+120`。流量回落后 tracker 内存要挂满一个 TTL 才还——**这不是泄漏**。

### Redis

- `maxmemory=512mb` + `noeviction`：打满后**所有写命令**被拒，不只是快照——
  事件流 `XADD`、限流 `INCR` 一起死。这是「严重」一档的原因。
- **但快照闸本身就是 Redis 的保护**：闸在 47 万就停止写入快照，之后 Redis 用量
  不再随 peer 数涨。**实测整条曲线**（2026-12-16，默认配置，连续灌到 66 万）：

  | 表里 peer 数 | Redis used | 快照 |
  |---|---|---|
  | 47.0 万 | 252MB | 开始拒绝 |
  | 49.4 / 51.8 / 54.2 / 56.6 / 59.0 / 61.4 / 63.8 万 | 254 / 254 / 254 / 253 / 253 / 254 / 255MB | 每分钟一轮，**一轮不落全部拒绝** |
  | 66.2 万 | 255MB | 仍拒绝 |

  **peer 数增加不会把 Redis 推满**——闸挡着。
- **`maxmemory` 抬到 1gb 时闸在 85.9 万拒绝**（实测，2026-12-16，见「服务器本身
  的极限」）：`peers=858,608`，拒绝时 `used=524MB`。两点连线：512mb → 47.6 万，
  1gb → 85.9 万。
- 能把 Redis 推满的是**事件流积压**（worker 全停）：故障注入实测停 5 分钟积压
  5.3 万条只涨 8MB ⇒ 约每万条 1.5MB。默认 512mb 下余量 ~170MB，要积压 100 万条
  以上才会拒写——worker 全停约 75 分钟。这是推算。
- 40 万档灌表时 `used_memory_peak` 到过 428MB（双份快照共存的瞬间）。

### PG + worker

- **announce 计费链路本身在 PG 上几乎不占 CPU**。70 万档实测：对刷检测的三条查询
  叠加把 PG 打到 381%，取消它们之后 PG 立刻回到 **0.24%**（此时表里 70 万 peer、
  流已排空）。之前记的「PG 持续 200%」**全部来自对刷检测**，不是计费。
- **对刷检测 `collusion_check` 原本是 O(组内用户数²)**（`apps/worker/src/jobs/`：
  按 `(ip, info_hash)` 聚合后 `unnest(users) × unnest × 2 个方向 × 2 次回表`），且
  **没有 `statement_timeout`**。主站均值 830ms / 最大 3.7s；压测形态（同 IP 多用户）
  下 40 万档跑 4 分钟+，**70 万档单条跑 50 分钟仍未结束**。
- **超时不会取消 PG 侧的查询**（`jobs/locks.rs`，注释原话「超时只掐业务，不掐持锁
  连接」）：`JOB_HARD_TIMEOUT_SECS=900` 到点只是 worker 放弃等待并释放锁，
  **PG 后端上那条 SELECT 继续跑**。下一轮抢到锁再起一条 ⇒ 叠加。
- **`collusion_check` 挂在 `tick10`（10 分钟一轮），不是 60 秒**（`jobs/run.rs`）。
  所以叠加的节律是每 10~20 分钟多一条——实测 3 条并行（50 / 30 / 10 分钟）正是
  这个节律。另一面：**`tick10` 首轮跳过 ⇒ worker 重启后约 20 分钟才第一次跑**。
- 这是一个正反馈：**数据越多 ⇒ 查询越慢 ⇒ 超时后叠加越多 ⇒ PG 越满 ⇒ 更慢**。
  真实触发形态：校园网 NAT 出口、公司网络、大型做种盒。
- **它还会误报**：一个 30 账号的 NAT 组、12 颗种上随机做种/下载的对照数据里，
  原查询报出 **227 对「对刷」**（2,706 行）——全是随机共现。主站「125/967 人被标」
  是同一个机制。

## 实测读数

形态仿真主站：≈5.5 peer/swarm、人均挂种 71、swarm 规模对数正态（p50=4 / p99≈45 /
max≈300）、做种占 97%。稳态 = 每 peer 每 interval 一次 announce。

| 档位 | 灌表 | 稳态 | tracker | PG | 快照 |
|---|---|---|---|---|---|
| 13 万 | 440 rps，5 分钟，CPU 峰值 32% 单核 | 72 rps × 15 min：零失败，p50 2.6 / p99 65ms | 2~2.7%@4 核，RSS 148MB | — | 正常 |
| 40 万 | 400k/400k 零失败；整机 us+sy 97%、load 26 | 222 rps：零失败，p99 19ms（对刷检测跑过后 93ms） | 20% 单核，RSS 468MB | tick 中 200~230% | **稳态后期开始被闸拒** |
| 70 万 | 700k/700k 零失败，29 分钟，p99 86ms，单次最大 3.4s | 389 rps × 20 min：**464,672 / 0**，p50 4.1 / p95 19.7 / p99 55~63ms，单次最大 4~5.7s | 29% 单核，RSS 712~765MB | 持续 ~200% | **全程拒绝（42 轮）** |

40 万档稳态的完整汇总行丢了（两个编排脚本共用容器名，后起的删了先起的日志），
表里那格是中途单点读数重建的。13 万、70 万与故障注入有完整汇总。

### 故障注入：停全部 worker 5 分钟（40 万稳态下）

- 事件**零丢失**：lag 线性涨到 53,400，全在 Redis Stream，Redis 只涨 8MB；
  tracker 照收，分片零失败。
- 重启后 **300s 排空回稳态**（53,400 → 1,471），`dlq=0 failkeys=0`。排空是脉冲式的
  （tick 中 ~5,000/20s，间隙回涨），别把间隙读数读成「追不回来」。
- 事后日志里有一条「流量快照与基线+流水合计背离」（293 账户）：worker 被杀在批次
  中间的**中间态**，不是永久漂移。做这类测试要预期到这条告警。

### tracker 重启（70 万满表，实测）

重启前表里 70 万 peer、稳态 389 rps 在跑。`docker restart flux-tracker`：

| 时刻（相对 SIGTERM） | 发生了什么 |
|---|---|
| +0s | SIGTERM，优雅停机，在飞请求收尾 |
| **+4s** | 重新监听 7070 |
| **+11.6s** | `peer table warm-restored from redis n=693191 elapsed_ms=7568` —— **69.3 万条 7.6 秒恢复完** |
| +4s ~ +53s | **announce 大面积被拒**：PG 连接池拿连接超 2s 共 5,504 次；`passkey 查询失败…pool timed out` 8,317 次；白名单兜底查询失败 2,351 次 |
| +53s | 池超时停止，恢复正常 |

分片视角（8 片读数一致）：重启后 30 秒内每片 ~160 次连接拒绝，60 秒内 ~655 次失败，
90 秒内 ~1,160 次失败。

**为什么端口开了还会被拒**：tracker 冷启动时 **passkey 缓存是空的**（内存缓存随进程
消失），稳态流的每条 announce 都要回源 PG 查一次 passkey；PG 此时还在 ~200% 负载
下跑周期任务 ⇒ 连接池耗尽 ⇒ 等待超时 ⇒ 这条 announce 被拒（「本次拒绝但不写负缓存」）。
40 万以下没这么明显，是因为 PG 有余量。

**要点**：
- 快照机制本身是好的——7.6 秒恢复 69 万条。**问题在 PG 连接池**，不在恢复。
- 重启的代价 = **约 55 秒的 announce 拒绝窗口**（越大的表、越满的 PG 越长）。
  客户端会在一个 interval 内重试，不丢计费，但这段时间全站 announce 报错。
- **快照被闸拒绝 30 分钟后重启，恢复出 0 条**：本次重启时快照是 13 分钟前写的、
  还在；超过 TTL（1800s）就是全表重建。
- 重启窗口里**压测端自己也会被拖垮**（load 49、8 个分片各 40% CPU）：分片的失败数
  在 53 秒之后仍在涨，那部分是压测端卡死，不是 tracker。判断 tracker 是否在服务，
  要从宿主机直接打一条 announce（实测 0.8~5ms 响应）。

### 请求率边界（70 万表，实测）

表里 70 万 peer 不变，只加速率（每档分片各 50 rps，绕每 IP 限流）：

| 速率 | 时长 | 结果 | p50 | p95 | p99 | tracker |
|---|---|---|---|---|---|---|
| 389 rps（稳态） | 20 min | 464,672 / 0 | 4.1ms | 19.7ms | 55~63ms | 29% 单核 |
| 400 rps | 5.5 min | 144,023 / 0 | 2.6~3.2ms | 13~15ms | 31~35ms | — |
| 800 rps | 190s | 146,286 / 0 | 3.3ms | 101ms | 525ms | 40% 单核 |
| 1,600 rps（尝试） | 280s | **压测端先崩**：load 144、宿主机 OOM | — | — | — | 被宿主 OOM 杀死 1 次 |

**1,600 rps 量不到 tracker 的极限——压测端先崩**。32 个分片把宿主机 load 推到
**144**，每片实际只发出 15/s（目标 50/s）。随后**宿主机全局 OOM**
（内核日志 `Out of memory: Killed process … (flux-tracker) … global_oom`）：

- 触发点是**压测端**：32 个 Python 容器各自把 70 万 peer 的计划表装进内存，
  加上 PG ~960MB、Redis ~360MB、tracker ~700MB，8G 宿主机被塞满。
- tracker 被杀时 `anon-rss` 只有 **399MB**，离它自己的 1GB 限额很远——它是
  **被宿主 OOM killer 选中的牺牲品**，不是原因（cgroup 的 `memory.events`
  里 `oom_kill 0`）。
- `restart: unless-stopped` 在 **3.5 秒**内把它拉起来；随后又是 passkey 冷缓存
  ⇒ PG 池排队（25,397+ 次 `pool::acquire` 超时）——与「tracker 重启」一节同款。

> **默认 compose 下 tracker 是整台机器 OOM 时的首选牺牲品**：它是不带
> `oom_score_adj` 的单进程容器，重启后全表靠快照恢复。把压测端或任何大内存
> 进程和它放同一台机器，OOM 时先死的是 tracker。
两个 400 rps 档的差异值得注意：**同样速率，稳态那次 p99 高一倍**。区别只在背景——
稳态那次对刷检测正在把 PG 打满，这次 PG 是干净的。也就是说 **tracker 的 p99 里
混着 PG 的健康状况**（passkey 未命中、白名单兜底都要回源），看 tracker 延迟
之前先看 PG。

**800 rps 那次的 p95/p99 跳变不是 tracker 的边界。** 16 个分片的 `max` 高度一致
（5.25~5.30s），且只在**启动后第 15~30 秒出现一次**，之后每片稳定 50/s、零间隙。
同一时间窗 tracker 日志里只有一条快照闸 WARN——**没有任何池超时或 passkey 失败**。
停顿在压测端：16 个容器同时冷启动（每个要生成 70 万个 Peer 对象）在 4 核宿主机上
互相踩。稳态后的 tracker 延迟仍是 p50 3.3ms / p95 ~15ms。

**这个阶梯量不到 tracker 的极限——压测端先崩**（见 1,600 rps 一行）。这是发压端的
容量，不是被测系统的边界。

> **复测时的约束**：Python 容器做发压端，4 核宿主机上 **16 片 / 800 rps 是上限**。
> 要量 tracker 的请求率极限，发压端必须与被测端分开机器，或换成 Go/Rust 发压器。
> tracker 单机微基准（2,138 rps，小表）见 `performance.md`。

### tracker 内存墙（实测，2026-12-16）

**形态不是「OOM-kill 后重启」，而是「进程活着、healthcheck 还是 healthy、但
announce 大面积超时」。** 在 70 万满表之上续灌新 peer（16 片 × 50 rps），tracker
撞到 `memory: 1g` 之后的表现：

| 表规模（闸日志 `peers=`） | tracker RSS + swap | announce 失败率（16 片合计） |
|---|---|---|
| 68 → 92 万 | 900~1010MB + 200~400MB | **0~0.4%** |
| **≈97 万** | ≈995MB + ≈330MB | **2.1% → 5.5%**，开始劣化 |
| ≈116~121 万 | ≈960MB + 485~730MB | **6~7% 持续；02:44 起整分钟 100%** |
| 表回落到 89~98 万（旧 peer 过期） | swap 仍 620~830MB | **15~32%，03:04 又一次 100%——不随表回落而恢复** |

**现有配置（tracker `memory: 1g` + `memory-swap` 1g）的极限 ≈ 97 万 peer。**

- 撞限后内核先把 tracker 的 anon 页换出，总量（RSS+swap）到 **≈1.8GB** 还在跑：
  最大一次 RSS 995MB + swap 800MB（宿主时钟 02:57:03）。swap 预算（1GB）始终
  没用完，所以 **cgroup `oom_kill` 一直是 0**，`restart: unless-stopped` 也不会触发。
  （本文时间线一律用宿主时钟 CET；分片日志与 tracker 日志是容器 UTC，要 +1 小时。）
- 杀伤来自**换页抖动**：撞墙时 cgroup 的 `pgmajfault` 累计 314 万次、
  `workingset_refault_anon` 488 万次、`memory.events` 的 `max` 8.9 万次。
  每条 announce 至少回一次 Redis、passkey 未命中时还要查 PG——这些路径上的
  页一被换出，就是一次主缺页。
- **tracker 日志里同期 `sqlx::pool::acquire`（取连接慢）一分钟 1.1 万条**：8 个
  PG 连接全在等被换出的页。表现和「PG 池太小」一模一样，根因是内存。
- **这是个监控盲区**：`healthcheck` 此前只 `</dev/tcp` 连端口，探不出「活着但
  不干活」。上量前要配 `/metrics` 告警（见「站长该怎么做」）。**已修**：compose 里
  的探针改成发真实 HTTP 请求等状态行（随 v0.5.25-dev.9 发版）。

| 项 | 值 | 来源 |
|---|---|---|
| RSS / peer（未撞限） | ≈1.0~1.1 KB | 实测：13 万 148MB / 40 万 468MB / 70 万 712~808MB / 108.7 万 1013MB |
| 容器限额 | `memory: 1g`，`memory-swap` 再给 1g | compose（实测 `memory.swap.max=1GB`） |
| 开始换出的位置 | ≈108 万（RSS 贴到 1013MB，swap 56MB） | 实测 |
| **开始劣化的位置** | **≈97 万**（失败率 0.4% → 2.1% → 5.5%） | 实测 |
| **不可用的位置** | **≥110 万**（整分钟 100% 失败反复出现） | 实测 |
| 劣化后能否自愈 | **不能**：表回落到 90 万失败率仍 15~32% | 实测——swap 占用不随表回落 |
| 换出后撑到的最大总量 | RSS 995MB + swap 800MB（1795MB） | 实测 |
| 撞限后的形态 | 换页抖动 ⇒ announce 超时；**不 OOM-kill、不重启** | 实测（`oom_kill 0`） |

> 「开始换出 108 万」比「开始劣化 97 万」大，不矛盾：两个数字来自两段不同的实验。
> 第一段（02:24 之前）每片 50 rps、表由旧 peer 构成，贴到 108.7 万仍零失败；
> 第二段续灌的是 **27 万颗新种子 + 2.1 万新用户**，白名单与 passkey 缓存全未命中、
> 每条 announce 都要回源 PG，对同样大小的表更吃内存与 PG。**真实站的形态介于
> 两者之间**，按保守的 97 万算。
>
> **劣化不可逆是这一节最该记住的**：02:44 之后旧 peer 过期、表从 121 万回落到
> 89 万，失败率却仍在 15~32%——被换出的页不会因为 peer 过期而换回，进程一直抖。
> 撞过墙的 tracker 只能靠重启恢复（重启又要付「重启拒绝窗口」的代价）。

实测到的一个相关数据点：70 万表 + 做种 TTL 未到期时 tracker 的 RSS 峰值
**808MB**（含 1600 档期间的 passkey 缓存与请求缓冲），离 1GB 约 200MB。

### 服务器本身的极限（实测，2026-12-16，override 抬高限额）

把两条人为限额抬高一档——**Redis `maxmemory` 1gb（容器 1536m）、tracker `memory`
2g、tracker PG 池 32**（临时 compose override，主 compose 不动，测完已还原）——
其余不变（PG 1g、单机 4 核 8G、interval 1800），灌到 186 万 peer：

| 表规模 | tracker RSS + swap | announce 失败率（16 片合计） | 快照 |
|---|---|---|---|
| 0 → 86 万 | ≤1189MB + 0 | **0%** | 正常 |
| **85.9 万** | 1189MB + 0 | 0% | **闸开始拒绝**（Redis 1gb） |
| 95 → 110 万 | 1305~1432MB + 0 | 0% | 拒绝 |
| 115~119 万 | 1378~1446MB + 0 | **0.9% / 2.8%**（两个分钟）后回 0 | 拒绝 |
| 124 → 160 万 | 1540~1766MB + 0 | 0~0.3% | 拒绝 |
| **163 万** | **1919MB（贴 2GB 顶）** + 0 | **2~4%（两个分钟）**后回 0 | 拒绝 |
| 172 → 186 万 | 1920MB + 7~181MB | 0~0.75%（累计 2,978 / 40 万） | 拒绝 |

**这台机器在抬高限额后的读数：**

- **tracker 2g 的墙在 ≈163 万 peer**（RSS 贴到 1919MB）。与 1g 那面墙**性质不同**：
  撞上后是**阵发**劣化（某些分钟 2~4%），不是「整分钟 100% 且不可逆」——到 186 万
  仍在服务。**「不可用」点没有测到**：150 万 + 40 万两份计划灌完即停，再往上要
  更大的计划（发压端上限见下）。
- **两点连线（tracker 内存 ↔ 开始劣化的表规模）**：1g → 97 万；2g → 163 万。
  ≈ **每 GB 可用 ≈ 60~100 万 peer**，取保守的 60 万/GB。
- **整机内存先于 tracker 成为约束**：tracker 2g + Redis 1.5g + PG 1g + api/web/
  3 worker ≈ 0.8g + 宿主常驻（MySQL、面板、nginx…）≈ 2g = 7.3g，离 7.9g 只剩
  0.6g。tracker 再往上加就会挤 PG/Redis。**所以这台 4 核 8G 的实际极限就是
  ≈165 万 peer 量级**，想再高要加内存或把 PG/Redis 挪走。
- **Redis 快照闸在 85.9 万就停了快照**——也就是说 86 万以上这台机器是**没有快照
  保护**在跑的：tracker 一重启，186 万 peer 全表重建（客户端一个 interval 内重
  announce 自愈，但期间详情页的 peer 数是空的）。
- **PG 先满**：灌表 + 对刷检测同时跑时 PG 到 **170%**（对刷检测在 PG 里开
  并行查询，一个 leader + 两个 worker 进程），`announce_ips` 到 147 万行 / 364MB。
  announce 消费速率实测 **≈1,495 条/秒**（消费组 `entries-read` 斜率）——150 万
  peer 的稳态是 833 rps，**还有余量**；灌表期的 800 rps 会短暂积压（流被
  `MAXLEN ~ 200000` 封顶，积压到 20 万后旧事件被裁）。
- **tracker 的 p99 抬到 ≈1.28 秒**（每组 p99 都在 1.25~1.29 秒）：4 核被
  tracker 47% + PG 170% + Redis 28% + 2 个消费 worker 38% 分完，没有余量给
  突发。稳态（无灌表）下会好很多，这个数字只代表灌表期。
- **发压端是这次的上限**：Python 分片 16 片 / 800 rps 封顶，150 万 peer 要灌
  31 分钟、TTL 62 分钟——**靠一个计划最多在表里堆到 ≈150 万**，再高要连灌两份
  计划（这次就是这么做的：150 万 + 40 万）。

## 站长该怎么做

**先修对刷检测，再谈容量。** 它是这轮压测里唯一一个「会让站瘫痪且不自愈」的项，
而且在 40 万就到。

**已修（`apps/worker/src/jobs/collusion_deal.rs`，随 v0.5.25-dev.9 发版）**——三件事一起做，不动 schema：

1. **`per_group` 加组大小上限**（`DEAL_MAX_GROUP_USERS = 20`）：一个 (ip, info_hash)
   组里超过 20 个账号的，是一个 NAT 出口后面的真实人群，不是双账号对刷。裁掉它
   不损失检测能力——出口后面的真对刷账号在它们共现的**其它**种上仍会被小 group
   捕获（对照数据里 32 账号组内的真对刷对 351/352 照样命中）。
2. **全程不回表**：`per_group` 一遍聚合顺手产出「账号清单 / 做过种的 / 下过载的」
   三个数组，配对与验方向都在这三个数组上完成。`announce_ips` 窗内只读一次。
   （中间版本保留过回表：PG 对 CTE 行数低估 200 倍 ⇒ 选 Nested Loop ⇒ 18 万次
   高代价回表，在真实数据上 30 秒超时。）
3. **查询包在事务里设事务级 `statement_timeout`（30s）**：用
   `set_config('statement_timeout', $1, true)`，PG 自己取消，连接干净、不叠加。
   ⚠ 不能写 `SET LOCAL … = $1`——PG 的 `SET` 不接受绑定参数（实测：
   `syntax error at or near "$1"`，job 每轮必败）。

对照数据（本地，386 行：一个真对刷对 / 一个低于门槛的 / 一个 30 账号 NAT 组 /
一个同盒子全做种组）：

| | 结果行 | 账号对 | 耗时 |
|---|---|---|---|
| 原查询 | 2,706 | 227（全是随机共现的误报） | ~400 ms |
| 修复后 | 6 | 2（两个真对刷对） | **~1 ms** |

在正常形态的组上，修复后与原查询**逐行相同**；差异只来自被裁的大组。

**主站真实数据上（dev.9 上线后首次运行，2026-12-16，窗内 6.2 万行
`announce_ips`）**：`pg_stat_statements` 里新查询均值 **429 ms**，旧查询的
历史均值 847 ms / 最大 6.1 s；`collusion_check 命中 deals=0`，job 正常收尾。

**在线上真实压测数据上的表现**（worker 日志，表 75~120 万 peer、`announce_ips`
累计 129 万行）：

| | 修复前（dev.8） | 修复后 |
|---|---|---|
| 单轮耗时 | 40 万档 4 分钟+；70 万档 **50 分钟不结束** | 多数轮次 30 秒内跑完 |
| 超时后 | `JOB_HARD_TIMEOUT_SECS` 只掐 worker 侧，PG 上继续跑 ⇒ **3 条叠加** | PG 自己在 30 秒取消，job 正常收尾 |
| PG 负载 | 381%，直到手动 `pg_cancel_backend` | 取消后 0.24% |
| 实测日志 | — | 3 小时里 2 次「查询未完成…下一 tick 重试」（相隔 30 分钟，**无叠加**） |

⚠ 压测形态（同 IP 多用户、窗内行数极多）下它**仍会偶尔超时放弃一轮**——修复的是
「叠加 + 拖垮 PG + 误报」，不是让极端形态下的查询变快。真实主站形态（均值 6
账号/组）同查询 0.8~3.7 秒，碰不到 30 秒。

两站均已随 v0.5.25-dev.9 上线生效（2026-12-16）。回退到旧版时的止血：每 10 分钟看一眼
`SELECT … FROM pg_stat_activity WHERE position('per_group' in query) > 0`，
有就 `pg_cancel_backend`（只读查询，安全）。

⚠ 不要用 role 级 `ALTER ROLE … SET statement_timeout` 替代——那会连正常的长批处理
一起掐（实测发薪批 `INSERT INTO spark_ledger … SELECT` 在 PG 忙时要跑 4 分钟+）。

**按同伴数对号入座（interval 1800）：**

| 同伴数 | 默认 compose（tracker 1g / Redis 512mb） | 抬高后（tracker 2g / Redis 1gb / 池 32） |
|---|---|---|
| < 40 万 | 正常，有余量 | —（不必抬） |
| 40~47 万 | 对刷检测开始跑几分钟 ⇒ **先修对刷检测** | 正常 |
| 47~86 万 | **快照已停更**（Redis 512mb）；announce 照收 | 正常（快照到 85.9 万才停） |
| 86~97 万 | 快照停更；tracker 开始换页，出现零星失败（≤5.5%） | 快照停更；announce 0% |
| **≈97 万** | **tracker 开始劣化（2% → 7%），不可逆** | 正常 |
| ≥110 万（测到 121 万） | **不可用**（整分钟 100%） | 115 万前后两分钟 0.9% / 2.8%，其余 0% |
| 160 万以上 | —（未测） | tracker 贴 2GB 顶、163 万前后两分钟 2~4%；186 万仍在服务；**整机内存到头** |

- **默认配置下这套栈的实际可用线是 ≈97 万 peer**，再往上要同时抬三样：tracker
  `memory`、Redis `maxmemory`（容器上限同步）、`ANN_DB_POOL_MAX`。
- **想上 100 万+**：`FLUX_TRACKER_MEM=2g`、Redis `--maxmemory 1g`（容器 `memory`
  1536m 以上）、`ANN_DB_POOL_MAX=32`。4 核 8G 单机到 ≈165 万是头（整机内存）；
  再高要加内存，或把 PG/Redis 挪到别的机器。
- **tracker 的 healthcheck 此前只 `</dev/tcp` 连端口**：tracker 被换页拖到
  「announce 整分钟 100% 超时」时内核照样 accept，一直报 healthy（两组都实测到）。
  **已修**（compose）：改成用 bash `/dev/tcp` 发一个真实 HTTP 请求、等到状态行
  才算健康（`/` 回 404，要的是应用层在应答）。本机验证 13ms、关闭端口 rc=1。
  随 v0.5.25-dev.9 发版；没有服务 `depends_on` tracker 的健康状态，改严不会连带重启别的容器。
- **Redis `maxmemory` 是快照闸的唯一决定因素**，两点实测：512mb → **47.6 万**，
  1gb → **85.9 万**（每 +512MB ≈ +38 万 peer；双份快照共存 + `max/8` 余量）。
  之前写的「每 +256MB ≈ +47 万」偏高，以这两个点为准。
- **tracker 的 PG 连接池此前硬编码 `max_connections(8)`**（`main.rs`），取连接等待
  默认 30 秒。重启后的拒绝窗口长短直接由它和 PG 余量决定——70 万表冷启动时 8 个
  连接要喂 389 rps 的 passkey 查询，不够。**现已做成环境变量**（`db_pool.rs`）：
  `ANN_DB_POOL_MAX`（缺省 8，范围 1~200）与 `ANN_DB_ACQUIRE_MS`（缺省 30000），
  compose 里已列出，改 `.env` 即生效、无需重建镜像。大站建议 `ANN_DB_POOL_MAX=32`
  （先确认 PG 的 `max_connections` 留得下：api/worker 各自另有池）。
  **没做的**：passkey 回源去重（同一用户并发未命中只查一次）。它改的是鉴权热路径
  的并发语义，池调大后收益明显下降，留给单独一批带并发测试再做。
- **测试机没配 `ANN_METRICS_TOKEN`**（实测 `/metrics` 返回 404）：这不影响 `gc_all`
  （它有独立的 60s tick），但意味着 Prometheus 抓不到 `flux_tracker_peers_active`
  ——**没有它就看不到自己离 47 万还有多远**。配 token + 告警是上量前的前置动作。
  没配时的替代读数：闸日志 `docker logs flux-tracker | grep 快照装不下` 每分钟
  一条、带 `peers=`（但闸不拒时没有）。
- 主站 `interval=3600`：同样 peer 数事件率减半，PG/worker 那条线后移一倍，
  但**快照闸与 tracker 内存两条线不变**（它们只看 peer 数）。

## 已知细节（排障时用）

- **闸日志就是现成的 peer 计数器**：`docker logs flux-tracker | grep 快照装不下`
  每分钟一条、带 `peers=`。闸不拒时反而没有逐轮日志，要量 peer 数得靠 `/metrics`。
- **每条 announce 至少两次 Redis 往返**（限流 `rl:ann:ip:` + `rl:ann:u:`），加一次
  `XADD`。高速率下 Redis 单线程是隐藏瓶颈。
- 做种 peer 的 TTL 62 分钟 + 惰性 GC ⇒ **停测/流量回落后 tracker RSS 要一小时
  才回落**。
- `ratio_gate` 的 WARN「分享率门槛超过 ratio_gate_max」在压测 peer（最低等级用户）
  下**每条 announce 打一行**，800 rps 时每秒 25~68 行——上量前确认这条日志的级别。
- **`ratio_gate`、`快照装不下`、`pool::acquire` 三类 WARN 会淹没 tracker 日志**：
  排障时 `grep -v ratio_gate` 先把它们滤掉。
- **Redis `SPOP` 的 `failed_calls`**（实测累计 8,121 次）：有代码在对非 set 类型的键
  调 `SPOP`。不影响容量，但值得查一下调用方。

## 复测方法

压测工具在 `scripts/loadtest/`，三个文件放同一目录挂进容器（`python -I` 下也能跑）：

| 文件 | 管什么 |
|---|---|
| `flux_ident.py` | 身份派生（passkey / info_hash / peer_id / 来源 IP）与 peer 清单——两边共用 |
| `flux_load.py` | 发压端：`fill`（灌表）/ `steady`（稳态），支持 `--shards/--shard/--skip` |
| `flux_seed.py` | `seed-sql`（造数）/ `cleanup-sql --cleanup-phase audit\|delete`（清数）/ `manifest` |

```bash
# 1) 造数（N 个 peer，≈N/71 个用户、≈N/5.5 个种子；标记前缀 --mark，缺省 lt_）
#    同库并存两份计划（两份 --secret）时第二份必须换 --mark，否则撞唯一索引
python flux_seed.py --mode seed-sql --peers 1500000 --secret ltLimitC --mark lc_ | psql ...

# 2) 灌表：每 peer 发一次。16 个容器分片 × 50 rps = 800 rps
#    （每 IP 限流 3600/min = 60 rps，分片是为了绕它，不是改限流）
#    重灌同一 --peers 要加 --skip N 跳过已发过的 peer：重发同一个 peer_id 只刷新
#    last_seen、表不会变大
docker run -d --name lt-shard$i --network docker_default -v /root/lt:/lt lt-load:1 \
  python /lt/flux_load.py --mode fill --peers 1500000 --secret ltLimitC \
  --shards 16 --shard $i --rps 50 --log /lt/out/fill_$i.log

# 3) 稳态：每 peer 每 interval 一次
#    ... --mode steady --interval 1800 --duration 1200 --log /lt/out/steady_$i.log

# 4) 清数：先 audit 再 delete（动态发现引用表，含无外键的流水表）；mark 要与造数时一致
python flux_seed.py --mode cleanup-sql --peers 1500000 --secret ltLimitC --mark lc_ --cleanup-phase audit
python flux_seed.py --mode cleanup-sql --peers 1500000 --secret ltLimitC --mark lc_ --cleanup-phase delete
```

**要量「极限」时的几个操作要点**（两组极限实测总结）：

- **「不可用」看分片失败率，不要等 OOM**：tracker 撞内存墙时不会被杀，healthcheck
  （旧版）也一直 healthy。编排器要实时算每 15 秒的失败率，连续 2 分钟 ≥5% 记「降级」。
- **时区对齐**：分片日志与 tracker 日志是容器 UTC，闸日志/`docker logs --since`/
  `free` 是宿主本地时间。对时间线前先把两边换到同一个时钟——2026-12-16 我把墙的
  位置错报成「95~100 万」，就是把两条差一小时的日志对在一起了。
- **表规模读闸日志的 `peers=`**（`快照装不下` 那行，每分钟一条）。闸不拒时反而没有
  逐轮日志，要靠 `/metrics`。
- **发压要快于过期**：做种 TTL 62 分钟，400 rps 灌 110 万要 46 分钟，表到 66 万就与
  过期持平涨不动了。要往上堆，16 片 × 50 rps。
- **流被 `XADD … MAXLEN ~ 200000` 封顶**（`http_track/emit.rs`）：`XLEN` 不能当累计
  写入数，`lag` 最多就是 20 万。消费速率看消费组的 `entries-read` 斜率（实测
  1,495 条/秒）。

**纪律**（每条都踩过）：

- **换档换 `--secret`**：合并窗键 `ann:evt:*` TTL 720s，不换会让新档的事件被旧键吃掉。
- **清库在流排空之后**（`pending=0, lag<5`），否则队列里留下悬空事件。
- **清数要含无外键的表**：`announce_ips` / `announce_seen` / `traffic_ledger` 故意没有
  FK，只按外键删会漏；另有 `cheat_events` 里 `user_id=0, agent='torrent:<id>'` 的
  种子级审计行。
- **tracker 不采信文档段/私网段的 XFF**：想用 192.0.2.x 给每 peer 一个限流桶是行不通的
  （`injectable_ip` 拒绝 ⇒ 回落 socket 对端）。限流靠多容器分摊。
- **编排脚本别共用容器名**，进度行用 `--log` 落盘。
- **`pkill -f "模式"` 会杀掉承载它的 SSH shell 自己**：写 `lt/[t]ier2.sh`。
- **不要用 `bash -x` 跑含 `requirepass` 的脚本**，xtrace 会把 Redis 密码打到输出里。
  `.env` 里 `DB_PASSWORD` 与 `REDIS_PASSWORD` **不要用同一个字符串**（实测站曾如此：
  Redis 口令泄露等于 PG 口令一起泄露，轮换也得做两遍）。
- **`ssh 'cat > file' <<EOF` 时别再写 `</dev/null`**：会把 stdin 吃掉，写出空文件。
  脚本内容走 stdin 时不要再加重定向；上传用 `scp` + sha256 核对。
- **编排脚本里别在 `"…$(fn)…"` 的双引号里调带 `$n` 的函数**：`set -u` 下 awk 的 `$2`
  会被外层 shell 先展开成 unbound variable，脚本在第一轮采样就静默退出，分片却
  继续无人管地打。`nohup … >/dev/null` 还会把死因吞掉——**编排器的 stderr 要落文件**。
- **`set -u` 下循环体引用到的每个变量都先初始化**（同一个坑踩了三次：`RSS()` 的 `$2`、
  `$ST`、`post_oom_t`）。**编排器一律经 `launch.sh` 启动**：起后 60 秒复查「进程还在 +
  日志在长 + 分片在跑」，任一不满足立刻停分片。
- **发压端是实验的一部分，不是免费的**：`flux_load.py` 现在按分片**只生成本片的
  peer**（等价性已证：留下的 peer 与全量计划逐一相同），每片内存从 ~400MB 降到
  ~60MB。在修之前，8 个分片占 3.2GB——**比 tracker 还大**，8G 宿主机上把被测系统
  的余量挤没了：70 万 peer 时就逼近整机 OOM。复测时别用旧版脚本，也别在同一台
  机器上跑超过 16 片。
- **判断 tracker 是否在服务，从宿主机直接打一条 announce**（`curl 127.0.0.1:7070`），
  别看分片——分片被宿主机拖垮时，它的超时和 tracker 无关。
- **`collusion_check` 会周期性把 PG 占满**：每档之间量延迟前先
  `SELECT … FROM pg_stat_activity WHERE position('per_group' in query) > 0`，
  有就 `pg_cancel_backend`（只读查询，安全），否则下一档读的全是它的贡献。
- **证据先落地、再删环境**：每档跑完就把 `out/*.log`、`*.tsv`、分片结果
  `tar` 打包 **并核对条目数 > 0**，`scp` 回本地，三步写在同一条 `&&` 链里；
  确认包在本地可解之前不要动服务器上的目录。2026-12-16 收尾时打包失败
  （`tar` 通配符与 `--exclude` 冲突，rc=2、0 条目）而脚本没停，随后目录被删
  ——本文全部读数只剩会话里取回过的片段，**复核任一数字都要重跑**。
- **「删用户」不等于「删干净」**：压测数据清完后仍留了两批——①无外键的
  `spark_ledger` 分区里 21,127 行保种奖励（清库前最后一轮作业发给压测用户的）；
  ②`torrent_gap_audit` 在种子删除后给 270 个已不存在的种子写的 `cheat_events`。
  清完要按引用列做一次全库孤儿普查（含分区，**直接查分区父表，别加 `ONLY`**——
  父表本身 0 行、行都在分区里，加了 `ONLY` 必报 0）。
- **清库没跑完别发版**：大删除事务会让周期作业集体撞 900s 硬超时，发版验收
  时会多出一批要逐条解释的 ERROR。

## 相关

- [performance.md](performance.md)：单机微基准（2,138 rps 是 32 个 peer 的小表数字，
  与本文的大表口径不同）
- [multi-node.md](multi-node.md) §7/§8：规模矩阵与多机配方
- [monitoring.md](monitoring.md)：`/metrics` 与告警
