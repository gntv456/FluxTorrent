# 容量压测原始读数摘录（2026-12-15/16，百灵 4 核 8G）

> 来源：压测期间每次从服务器取回到会话里的输出片段（本机工具日志），**原文摘录、未改写、未计算**。
> 服务器上的完整日志与采样文件（`/root/lt/out/`）在收尾时因归档脚本失败而丢失（见
> `capacity-limits.md`「证据先落地、再删环境」）。本文件是现存唯一的原始证据。
> 结论与解读见 `docs/ops/capacity-limits.md`；要复核未收录的数字须按该文「复测方法」重跑。

时钟说明：`HH:MM:SS` 开头的行是**宿主 CET**；`2026-12-…Z` 开头的行是**容器 UTC**（比 CET 慢 1 小时）。

共 673 行读数。**覆盖范围（逐项核对过，两种情况分开列）：**

有原始行对应（14 个锚点）：70 万灌表 `ok=700000 fail=0` / 70 万稳态 RSS 712MB /
残留过期后 RSS 455MB / 快照闸 512mb 拒绝点 `peers=481297 used_mb=251` /
闸 1gb 拒绝点 `peers=858608 redis=524MB` / tracker 重启 `warm-restored n=693191 elapsed_ms=7568` /
worker 停机恢复 `lag→1471 after 300s` / 内存墙坐标 `peers=1085411`、`rss=1919MB`、
`gate_peers=1628783`、`gate_peers=1719231` / 全程 `oom_kill 0` / 13 万稳态 `p50=4.4 … fail=0` /
采样表字段名 / 34 行带 `fail=` 累计的采样行。

**只有文档转述、无原始行**（取回输出未留存，复核须重跑）：70 万稳态汇总 `464,672 / 0`、
p50 4.1 / p95 19.7 / p99 55~63ms；tracker 重启窗口的三项计数（5,504 / 8,317 / 2,351）与「约 55 秒」；
announce 消费速率 ≈1,495 条/秒；PG `381% → 0.24%`；换页计数（`pgmajfault` 314 万次等，
本文件里的同名计数器是 2g 那组的读数，不是 1g 墙的）；800 rps / 1,600 rps 两档的延迟分位；
故障注入的 `53,400` 峰值与「只涨 8MB」；Redis 曲线表（254 / 254 / 253 …MB）。

## 片段 `0b242e4d15b7`（取回 2026-12-16 00:21，27 行）

```text
17:08:09  lag=30517  PG=297.40%  workers=0%  load=18.13
17:08:43  lag=15517  PG=274.92%  workers=108%  load=23.69
17:09:17  lag=10016  PG=99.86%  workers=0%  load=16.01
17:09:51  lag=630  PG=207.55%  workers=72%  load=22.48
17:10:24  lag=3673  PG=102.51%  workers=0%  load=13.54
17:10:58  lag=2607  PG=105.27%  workers=0%  load=9.81
17:11:32  lag=153  PG=219.21%  workers=92%  load=8.66
17:12:06  lag=2832  PG=105.35%  workers=0%  load=7.48
17:12:39  lag=705  PG=238.32%  workers=58%  load=9.23
17:13:13  lag=4146  PG=107.73%  workers=0%  load=5.73
17:13:47  lag=570  PG=3.05%  workers=0%  load=8.52
17:14:20  lag=5647  PG=5.25%  workers=0%  load=5.59
17:14:54  lag=1890  PG=5.01%  workers=0%  load=8.05
17:15:28  lag=7399  PG=3.13%  workers=55%  load=7.42
17:16:01  lag=3010  PG=5.18%  workers=0%  load=8.82
17:16:35  lag=455  PG=220.40%  workers=94%  load=11.34
17:17:09  lag=4637  PG=5.13%  workers=0%  load=8.97
17:17:42  lag=1777  PG=214.16%  workers=73%  load=15.75
17:18:16  lag=5757  PG=206.61%  workers=0%  load=11.95
17:18:50  lag=912  PG=248.68%  workers=0%  load=16.85
17:19:24  lag=8127  PG=204.61%  workers=0%  load=10.92
17:19:57  lag=4903  PG=203.36%  workers=0%  load=17.34
17:20:31  lag=2721  PG=234.75%  workers=96%  load=14.17
17:21:05  lag=7625  PG=105.08%  workers=0%  load=18.23
17:07:37 FILL done ok=400000 fail=0 (start 16:52:11)
17:09:29 DRAIN done lag=0 after 120s
17:09:37 STEADY started
```

## 片段 `23cea7c9f140`（取回 2026-12-16 10:10，153 行）

```text
03:10:53
02:24:42 FILL started: plan B peers=1500000 skip=0 16 x 50rps
02:24:46 PRE rss=981MB swap=138MB oom_kill=0 oom_flag=false restarts=1 gate_peers=708521 avail=2849MB host_swap=1021MB
02:25:04   +17s sent=6767 rss=951MB swap=223MB oom_kill=0 oom_flag=false restarts=1 gate_peers=708521 avail=2615MB host_swap=1075MB load=9.17
02:25:20   +34s sent=21772 rss=970MB swap=205MB oom_kill=0 oom_flag=false restarts=1 gate_peers=683886 avail=2530MB host_swap=1075MB load=16.44
02:25:37   +51s sent=36033 rss=970MB swap=204MB oom_kill=0 oom_flag=false restarts=1 gate_peers=683886 avail=2481MB host_swap=1074MB load=21.70
02:25:54   +68s sent=49541 rss=971MB swap=204MB oom_kill=0 oom_flag=false restarts=1 gate_peers=683886 avail=2451MB host_swap=1074MB load=17.50
02:26:11   +85s sent=62299 rss=882MB swap=321MB oom_kill=0 oom_flag=false restarts=1 gate_peers=699569 avail=2570MB host_swap=1171MB load=18.79
02:26:28   +102s sent=75062 rss=882MB swap=320MB oom_kill=0 oom_flag=false restarts=1 gate_peers=699569 avail=2495MB host_swap=1171MB load=23.94
02:26:45   +119s sent=89324 rss=882MB swap=320MB oom_kill=0 oom_flag=false restarts=1 gate_peers=699569 avail=2497MB host_swap=1171MB load=24.71
02:27:02   +136s sent=102083 rss=883MB swap=320MB oom_kill=0 oom_flag=false restarts=1 gate_peers=699569 avail=2427MB host_swap=1171MB load=21.30
02:27:19   +153s sent=114844 rss=940MB swap=318MB oom_kill=0 oom_flag=false restarts=1 gate_peers=724773 avail=2403MB host_swap=1171MB load=26.03
02:27:35   +169s sent=129856 rss=940MB swap=318MB oom_kill=0 oom_flag=false restarts=1 gate_peers=724773 avail=2388MB host_swap=1171MB load=26.19
02:27:52   +186s sent=144120 rss=940MB swap=318MB oom_kill=0 oom_flag=false restarts=1 gate_peers=724773 avail=2381MB host_swap=1171MB load=25.62
02:28:08   +202s sent=156130 rss=940MB swap=318MB oom_kill=0 oom_flag=false restarts=1 gate_peers=749595 avail=2347MB host_swap=1171MB load=23.30
02:28:25   +219s sent=170389 rss=940MB swap=318MB oom_kill=0 oom_flag=false restarts=1 gate_peers=749595 avail=2314MB host_swap=1171MB load=30.76
02:28:42   +236s sent=182398 rss=994MB swap=260MB oom_kill=0 oom_flag=false restarts=1 gate_peers=749595 avail=2260MB host_swap=1097MB load=30.20
02:28:58   +252s sent=195155 rss=1007MB swap=250MB oom_kill=0 oom_flag=false restarts=1 gate_peers=749595 avail=2247MB host_swap=1122MB load=25.96
02:29:15   +269s sent=208663 rss=1007MB swap=250MB oom_kill=0 oom_flag=false restarts=1 gate_peers=774197 avail=2238MB host_swap=1131MB load=29.31
02:29:32   +286s sent=222171 rss=1003MB swap=254MB oom_kill=0 oom_flag=false restarts=1 gate_peers=774197 avail=2206MB host_swap=1134MB load=32.23
02:29:48   +302s sent=234931 rss=1006MB swap=328MB oom_kill=0 oom_flag=false restarts=1 gate_peers=774197 avail=2233MB host_swap=1233MB load=29.81
02:30:05   +319s sent=249940 rss=906MB swap=344MB oom_kill=0 oom_flag=false restarts=1 gate_peers=774197 avail=2303MB host_swap=1212MB load=27.64
02:30:22   +336s sent=264200 rss=915MB swap=338MB oom_kill=0 oom_flag=false restarts=1 gate_peers=798634 avail=2307MB host_swap=1212MB load=30.65
02:30:39   +353s sent=277713 rss=915MB swap=338MB oom_kill=0 oom_flag=false restarts=1 gate_peers=798634 avail=2303MB host_swap=1212MB load=32.64
02:30:56   +370s sent=290473 rss=915MB swap=337MB oom_kill=0 oom_flag=false restarts=1 gate_peers=798634 avail=2282MB host_swap=1211MB load=30.17
02:31:13   +387s sent=303230 rss=953MB swap=403MB oom_kill=0 oom_flag=false restarts=1 gate_peers=825149 avail=2263MB host_swap=1274MB load=34.16
02:31:30   +404s sent=317491 rss=953MB swap=402MB oom_kill=0 oom_flag=false restarts=1 gate_peers=825149 avail=2271MB host_swap=1273MB load=35.30
02:31:47   +421s sent=330249 rss=953MB swap=402MB oom_kill=0 oom_flag=false restarts=1 gate_peers=825149 avail=2242MB host_swap=1273MB load=32.44
02:32:04   +438s sent=343010 rss=953MB swap=402MB oom_kill=0 oom_flag=false restarts=1 gate_peers=825149 avail=2211MB host_swap=1273MB load=30.29
02:32:21   +455s sent=358019 rss=953MB swap=402MB oom_kill=0 oom_flag=false restarts=1 gate_peers=873148 avail=2191MB host_swap=1273MB load=31.37
02:32:38   +472s sent=372282 rss=895MB swap=358MB oom_kill=0 oom_flag=false restarts=1 gate_peers=873148 avail=2286MB host_swap=1213MB load=30.85
02:32:54   +488s sent=385791 rss=895MB swap=357MB oom_kill=0 oom_flag=false restarts=1 gate_peers=873148 avail=2280MB host_swap=1212MB load=26.76
02:33:11   +505s sent=398548 rss=898MB swap=355MB oom_kill=0 oom_flag=false restarts=1 gate_peers=921045 avail=2250MB host_swap=1210MB load=26.20
02:33:28   +522s sent=411312 rss=900MB swap=353MB oom_kill=0 oom_flag=false restarts=1 gate_peers=921045 avail=2212MB host_swap=1208MB load=29.82
02:33:45   +539s sent=424816 rss=954MB swap=373MB oom_kill=0 oom_flag=false restarts=1 gate_peers=921045 avail=2172MB host_swap=1224MB load=29.81
02:34:02   +556s sent=438329 rss=955MB swap=372MB oom_kill=0 oom_flag=false restarts=1 gate_peers=921045 avail=2169MB host_swap=1222MB load=25.55
02:34:19   +573s sent=451088 rss=956MB swap=371MB oom_kill=0 oom_flag=false restarts=1 gate_peers=969041 avail=2404MB host_swap=1221MB load=30.90
02:34:36   +590s sent=466103 rss=1005MB swap=322MB oom_kill=0 oom_flag=false restarts=1 gate_peers=969041 avail=2313MB host_swap=1173MB load=33.01
02:34:52   +606s sent=480365 rss=1003MB swap=322MB oom_kill=0 oom_flag=false restarts=1 gate_peers=969041 avail=2277MB host_swap=1204MB load=29.79
02:35:09   +623s sent=492375 rss=995MB swap=385MB oom_kill=0 oom_flag=false restarts=1 gate_peers=969041 avail=2283MB host_swap=1190MB load=29.21
02:35:27   +641s sent=506633 rss=996MB swap=329MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1002030 avail=2276MB host_swap=1211MB load=32.22
02:35:44   +658s sent=519392 rss=994MB swap=332MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1002030 avail=2318MB host_swap=1213MB load=30.71
02:36:02   +676s sent=534404 rss=993MB swap=332MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1002030 avail=2323MB host_swap=1214MB load=25.32
02:36:20   +694s sent=547165 rss=992MB swap=334MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1065011 avail=2282MB host_swap=1215MB load=30.30
02:36:38   +712s sent=563677 rss=969MB swap=351MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1065011 avail=2349MB host_swap=1214MB load=35.18
02:36:55   +729s sent=577936 rss=965MB swap=415MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1065011 avail=2377MB host_swap=1223MB load=32.39
02:37:14   +748s sent=590694 rss=1004MB swap=376MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1109158 avail=2356MB host_swap=1209MB load=32.43
02:37:32   +766s sent=605705 rss=1005MB swap=376MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1109158 avail=2352MB host_swap=1210MB load=37.48
02:37:49   +783s sent=619217 rss=1003MB swap=385MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1109158 avail=2384MB host_swap=1199MB load=33.83
02:38:06   +800s sent=634228 rss=987MB swap=478MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1109158 avail=2407MB host_swap=1218MB load=28.29
02:38:24   +818s sent=648488 rss=987MB swap=483MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1157171 avail=2413MB host_swap=1217MB load=32.58
02:38:44   +838s sent=662747 rss=984MB swap=485MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1157171 avail=2404MB host_swap=1219MB load=38.72
02:39:02   +856s sent=677760 rss=969MB swap=508MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1157171 avail=2387MB host_swap=1246MB load=41.64
02:39:20   +874s sent=691266 rss=982MB swap=683MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1157171 avail=2399MB host_swap=1479MB load=39.65
02:39:37   +891s sent=707027 rss=895MB swap=705MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1157171 avail=2401MB host_swap=1388MB load=42.75
02:39:53   +907s sent=720539 rss=870MB swap=732MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1157171 avail=2386MB host_swap=1433MB load=40.43
02:40:11   +925s sent=734045 rss=929MB swap=671MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1180893 avail=2401MB host_swap=1374MB load=34.64
02:40:29   +943s sent=746182 rss=898MB swap=702MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1182226 avail=2386MB host_swap=1402MB load=35.71
02:40:48   +962s sent=751771 rss=899MB swap=701MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1182226 avail=2370MB host_swap=1400MB load=39.23
02:41:05   +979s sent=757104 rss=903MB swap=698MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1182226 avail=2343MB host_swap=1389MB load=42.00
02:41:23   +997s sent=760924 rss=962MB swap=638MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1182226 avail=2381MB host_swap=1338MB load=42.09
02:41:40   +1014s sent=766079 rss=979MB swap=679MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1182226 avail=2385MB host_swap=1381MB load=41.39
02:41:59   +1033s sent=770785 rss=933MB swap=602MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1182226 avail=2428MB host_swap=1263MB load=38.20
02:42:16   +1050s sent=773984 rss=961MB swap=574MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1182226 avail=2384MB host_swap=1234MB load=40.81
02:42:34   +1068s sent=779311 rss=966MB swap=570MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1186414 avail=2373MB host_swap=1232MB load=42.84
02:42:53   +1087s sent=786172 rss=964MB swap=571MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1186414 avail=2389MB host_swap=1233MB load=40.69
02:43:11   +1105s sent=794417 rss=967MB swap=567MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1208287 avail=2337MB host_swap=1229MB load=43.52
02:43:30   +1124s sent=800788 rss=967MB swap=567MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1208287 avail=2271MB host_swap=1229MB load=48.47
02:43:47   +1141s sent=806545 rss=991MB swap=600MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1208287 avail=2372MB host_swap=1219MB load=49.76
02:44:04   +1158s sent=810338 rss=977MB swap=555MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1208287 avail=2377MB host_swap=1221MB load=44.16
02:44:20   +1174s sent=811362 rss=939MB swap=594MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1208287 avail=2533MB host_swap=1255MB load=42.21
02:44:37   +1191s sent=812386 rss=910MB swap=624MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1208287 avail=2676MB host_swap=1290MB load=36.36
02:44:53   +1207s sent=813410 rss=858MB swap=678MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1208287 avail=2687MB host_swap=1339MB load=32.55
02:45:10   +1224s sent=814434 rss=914MB swap=715MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1208287 avail=2855MB host_swap=1346MB load=29.49
02:45:26   +1240s sent=815458 rss=903MB swap=735MB oom_kill=0 oom_flag=false restarts=1 gate_peers=— avail=2820MB host_swap=1401MB load=32.56
02:45:44   +1258s sent=817895 rss=881MB swap=755MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1166325 avail=2829MB host_swap=1415MB load=36.35
02:46:02   +1276s sent=823937 rss=889MB swap=748MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1166325 avail=2823MB host_swap=1408MB load=38.33
02:46:20   +1294s sent=826808 rss=962MB swap=675MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1167655 avail=2780MB host_swap=1337MB load=40.50
02:46:38   +1312s sent=833367 rss=964MB swap=673MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1167655 avail=2808MB host_swap=1334MB load=45.15
02:46:55   +1329s sent=838970 rss=972MB swap=669MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1167655 avail=2839MB host_swap=1328MB load=41.73
02:47:12   +1346s sent=841104 rss=948MB swap=691MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1167655 avail=2847MB host_swap=1292MB load=37.25
02:47:31   +1365s sent=842361 rss=962MB swap=625MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1167655 avail=2828MB host_swap=1285MB load=39.84
02:47:50   +1384s sent=848391 rss=961MB swap=625MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1167655 avail=2855MB host_swap=1286MB load=44.67
02:48:06   +1400s sent=854365 rss=963MB swap=622MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1167655 avail=2856MB host_swap=1278MB load=46.51
02:48:25   +1419s sent=859079 rss=972MB swap=614MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1167655 avail=2840MB host_swap=1275MB load=45.62
02:48:44   +1438s sent=865951 rss=970MB swap=616MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1135543 avail=2825MB host_swap=1277MB load=47.18
02:49:05   +1459s sent=871739 rss=969MB swap=617MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1135543 avail=2774MB host_swap=1278MB load=53.43
02:49:22   +1476s sent=879625 rss=984MB swap=602MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1135543 avail=2789MB host_swap=1304MB load=54.93
02:49:39   +1493s sent=881647 rss=986MB swap=679MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1102428 avail=2829MB host_swap=1338MB load=55.06
02:49:56   +1510s sent=882701 rss=973MB swap=692MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1102428 avail=2823MB host_swap=1354MB load=50.89
02:50:13   +1527s sent=883654 rss=937MB swap=728MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1102428 avail=2823MB host_swap=1386MB load=49.75
02:50:30   +1544s sent=884672 rss=943MB swap=721MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1078236 avail=2828MB host_swap=1381MB load=46.79
02:50:47   +1561s sent=885656 rss=915MB swap=752MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1078236 avail=2809MB host_swap=1414MB load=46.54
02:51:04   +1578s sent=886608 rss=936MB swap=727MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1078236 avail=2779MB host_swap=1373MB load=40.76
02:51:21   +1595s sent=887830 rss=922MB swap=752MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1024408 avail=2727MB host_swap=1418MB load=42.33
02:51:40   +1614s sent=889645 rss=940MB swap=732MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1024408 avail=2789MB host_swap=1392MB load=38.92
02:51:58   +1632s sent=897251 rss=940MB swap=732MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1024408 avail=2792MB host_swap=1392MB load=38.47
02:52:16   +1650s sent=902937 rss=963MB swap=709MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1024408 avail=2750MB host_swap=1370MB load=42.36
02:52:34   +1668s sent=909888 rss=971MB swap=700MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1024408 avail=2744MB host_swap=1358MB load=42.14
02:52:51   +1685s sent=913592 rss=974MB swap=755MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1024408 avail=2796MB host_swap=1420MB load=37.96
02:53:08   +1702s sent=916981 rss=968MB swap=615MB oom_kill=0 oom_flag=false restarts=1 gate_peers=990536 avail=2778MB host_swap=1271MB load=38.06
02:53:24   +1718s sent=918510 rss=985MB swap=600MB oom_kill=0 oom_flag=false restarts=1 gate_peers=990536 avail=2783MB host_swap=1259MB load=38.43
02:53:41   +1735s sent=919961 rss=966MB swap=619MB oom_kill=0 oom_flag=false restarts=1 gate_peers=990536 avail=2783MB host_swap=1281MB load=32.54
02:53:59   +1753s sent=920985 rss=973MB swap=613MB oom_kill=0 oom_flag=false restarts=1 gate_peers=964082 avail=2766MB host_swap=1273MB load=27.48
02:54:17   +1771s sent=929212 rss=985MB swap=601MB oom_kill=0 oom_flag=false restarts=1 gate_peers=964082 avail=2709MB host_swap=1260MB load=31.08
02:54:34   +1788s sent=931746 rss=980MB swap=674MB oom_kill=0 oom_flag=false restarts=1 gate_peers=932683 avail=2757MB host_swap=1400MB load=32.79
02:54:52   +1806s sent=934784 rss=962MB swap=705MB oom_kill=0 oom_flag=false restarts=1 gate_peers=932683 avail=2777MB host_swap=1364MB load=34.34
02:55:09   +1823s sent=941457 rss=964MB swap=702MB oom_kill=0 oom_flag=false restarts=1 gate_peers=932683 avail=2771MB host_swap=1362MB load=37.16
02:55:28   +1842s sent=945308 rss=973MB swap=693MB oom_kill=0 oom_flag=false restarts=1 gate_peers=932683 avail=2728MB host_swap=1350MB load=44.47
02:55:47   +1861s sent=958860 rss=977MB swap=689MB oom_kill=0 oom_flag=false restarts=1 gate_peers=897227 avail=2584MB host_swap=1350MB load=49.06
02:56:07   +1881s sent=965197 rss=978MB swap=688MB oom_kill=0 oom_flag=false restarts=1 gate_peers=897227 avail=2439MB host_swap=1347MB load=47.28
02:56:26   +1900s sent=971668 rss=979MB swap=687MB oom_kill=0 oom_flag=false restarts=1 gate_peers=897227 avail=2382MB host_swap=1347MB load=48.20
02:56:43   +1917s sent=977485 rss=980MB swap=687MB oom_kill=0 oom_flag=false restarts=1 gate_peers=888629 avail=2363MB host_swap=1345MB load=53.32
02:57:03   +1937s sent=981526 rss=995MB swap=800MB oom_kill=0 oom_flag=false restarts=1 gate_peers=888629 avail=2346MB host_swap=1391MB load=54.12
02:57:22   +1956s sent=986505 rss=974MB swap=684MB oom_kill=0 oom_flag=false restarts=1 gate_peers=899370 avail=2294MB host_swap=1344MB load=57.32
02:57:41   +1975s sent=990299 rss=973MB swap=685MB oom_kill=0 oom_flag=false restarts=1 gate_peers=899370 avail=2326MB host_swap=1343MB load=58.45
02:58:00   +1994s sent=994502 rss=972MB swap=685MB oom_kill=0 oom_flag=false restarts=1 gate_peers=899370 avail=2407MB host_swap=1344MB load=59.41
02:58:17   +2011s sent=999020 rss=974MB swap=683MB oom_kill=0 oom_flag=false restarts=1 gate_peers=914244 avail=2399MB host_swap=1342MB load=56.77
02:58:34   +2028s sent=1003432 rss=964MB swap=693MB oom_kill=0 oom_flag=false restarts=1 gate_peers=914244 avail=2377MB host_swap=1357MB load=53.27
02:58:52   +2046s sent=1004456 rss=924MB swap=782MB oom_kill=0 oom_flag=false restarts=1 gate_peers=914244 avail=2511MB host_swap=1462MB load=51.10
02:59:09   +2063s sent=1005616 rss=936MB swap=736MB oom_kill=0 oom_flag=false restarts=1 gate_peers=914244 avail=2378MB host_swap=1401MB load=45.25
02:59:27   +2081s sent=1007032 rss=911MB swap=760MB oom_kill=0 oom_flag=false restarts=1 gate_peers=919730 avail=2335MB host_swap=1419MB load=46.09
02:59:46   +2100s sent=1011303 rss=907MB swap=764MB oom_kill=0 oom_flag=false restarts=1 gate_peers=919730 avail=2349MB host_swap=1422MB load=43.58
03:00:06   +2120s sent=1022360 rss=905MB swap=767MB oom_kill=0 oom_flag=false restarts=1 gate_peers=919730 avail=2284MB host_swap=1426MB load=45.72
03:00:26   +2140s sent=1026095 rss=904MB swap=768MB oom_kill=0 oom_flag=false restarts=1 gate_peers=934413 avail=2388MB host_swap=1427MB load=50.25
03:00:45   +2159s sent=1029892 rss=903MB swap=770MB oom_kill=0 oom_flag=false restarts=1 gate_peers=934413 avail=2323MB host_swap=1430MB load=55.39
03:01:04   +2178s sent=1033606 rss=902MB swap=770MB oom_kill=0 oom_flag=false restarts=1 gate_peers=934413 avail=2366MB host_swap=1431MB load=54.82
03:01:21   +2195s sent=1038255 rss=948MB swap=723MB oom_kill=0 oom_flag=false restarts=1 gate_peers=946919 avail=2359MB host_swap=1419MB load=49.40
03:01:39   +2213s sent=1040065 rss=927MB swap=666MB oom_kill=0 oom_flag=false restarts=1 gate_peers=946919 avail=2406MB host_swap=1308MB load=51.37
03:01:59   +2233s sent=1043641 rss=933MB swap=660MB oom_kill=0 oom_flag=false restarts=1 gate_peers=946919 avail=2343MB host_swap=1301MB load=49.80
03:02:18   +2252s sent=1047898 rss=972MB swap=621MB oom_kill=0 oom_flag=false restarts=1 gate_peers=955088 avail=2271MB host_swap=1264MB load=51.01
03:02:37   +2271s sent=1056138 rss=971MB swap=622MB oom_kill=0 oom_flag=false restarts=1 gate_peers=955088 avail=2316MB host_swap=1264MB load=52.42
03:02:56   +2290s sent=1061401 rss=973MB swap=620MB oom_kill=0 oom_flag=false restarts=1 gate_peers=955088 avail=2334MB host_swap=1263MB load=51.83
03:03:14   +2308s sent=1066931 rss=973MB swap=620MB oom_kill=0 oom_flag=false restarts=1 gate_peers=972862 avail=2286MB host_swap=1263MB load=52.44
03:03:32   +2326s sent=1071630 rss=973MB swap=621MB oom_kill=0 oom_flag=false restarts=1 gate_peers=972862 avail=2324MB host_swap=1260MB load=54.79
03:03:49   +2343s sent=1074988 rss=987MB swap=684MB oom_kill=0 oom_flag=false restarts=1 gate_peers=972862 avail=2335MB host_swap=1325MB load=55.14
03:04:07   +2361s sent=1077886 rss=999MB swap=672MB oom_kill=0 oom_flag=false restarts=1 gate_peers=972862 avail=2339MB host_swap=1313MB load=50.23
03:04:23   +2377s sent=1078814 rss=981MB swap=690MB oom_kill=0 oom_flag=false restarts=1 gate_peers=972862 avail=2349MB host_swap=1333MB load=45.61
03:04:40   +2394s sent=1079756 rss=953MB swap=717MB oom_kill=0 oom_flag=false restarts=1 gate_peers=972862 avail=2402MB host_swap=1356MB load=37.11
03:04:56   +2410s sent=1080763 rss=953MB swap=719MB oom_kill=0 oom_flag=false restarts=1 gate_peers=972862 avail=2418MB host_swap=1361MB load=27.69
03:05:12   +2426s sent=1081775 rss=915MB swap=837MB oom_kill=0 oom_flag=false restarts=1 gate_peers=972862 avail=2407MB host_swap=1472MB load=22.65
03:05:28   +2442s sent=1082791 rss=880MB swap=819MB oom_kill=0 oom_flag=false restarts=1 gate_peers=— avail=2382MB host_swap=1464MB load=18.15
03:05:47   +2461s sent=1083987 rss=871MB swap=826MB oom_kill=0 oom_flag=false restarts=1 gate_peers=980943 avail=2370MB host_swap=1465MB load=16.27
03:06:04   +2478s sent=1092220 rss=880MB swap=817MB oom_kill=0 oom_flag=false restarts=1 gate_peers=980943 avail=2368MB host_swap=1459MB load=17.02
03:06:23   +2497s sent=1097260 rss=934MB swap=762MB oom_kill=0 oom_flag=false restarts=1 gate_peers=998192 avail=2383MB host_swap=1404MB load=24.44
03:06:42   +2516s sent=1104984 rss=941MB swap=756MB oom_kill=0 oom_flag=false restarts=1 gate_peers=998192 avail=2352MB host_swap=1397MB load=33.35
03:07:00   +2534s sent=1115743 rss=945MB swap=751MB oom_kill=0 oom_flag=false restarts=1 gate_peers=998192 avail=2350MB host_swap=1393MB load=37.84
03:07:17   +2551s sent=1120046 rss=948MB swap=749MB oom_kill=0 oom_flag=false restarts=1 gate_peers=1019284 avail=2340MB host_swap=1391MB load=43.38
02:06:56 [fill]  2538.1s  发出    71401/93750  ok=63606 fail=2797  (26/s)
02:07:11 [fill]  2553.1s  发出    71686/93750  ok=63890 fail=2797  (26/s)
02:07:26 [fill]  2568.2s  发出    71825/93750  ok=64029 fail=2797  (26/s)
VmRSS:	  836700 kB VmSwap:	  913580 kB low 0 high 0 max 95293 oom 0 oom_kill 0 oom_group_kill 0 
workingset_refault_anon 5282985 pgmajfault 3443496 
```

## 片段 `3c9df7efb1bb`（取回 2026-12-16 03:20，3 行）

```text
20:18:04 cur=a cur_ttl=1528 a=126918 b=0 used=339MB gate_warn_last=
20:19:05 cur=a cur_ttl=1467 a=126918 b=0 used=337MB gate_warn_last=
20:20:06 cur=a cur_ttl=1406 a=126918 b=0 used=339MB gate_warn_last=
```

## 片段 `5fe8bebded33`（取回 2026-12-16 00:00，2 行）

```text
16:52:09 RSS=161MB trkCPU=0.4% redis=57.74M lag=2 pend=0
16:52:43 RSS=172MB trkCPU=29.7% redis=64.03M lag=4807 pend=378
```

## 片段 `63f6ba202617`（取回 2026-12-16 03:38，9 行）

```text
20:36:30 PRE rss=808MB redis=322MB lag=1 load=7.76
20:36:40 STEP 800rps started with 16 shards x 50rps (180s)
20:36:32	808	322	1	0	99	0	7.94	282134
20:36:52	770	322	303	12	33	0	11.54	281074
20:37:11	443	323	1292	21	99	0	10.46	282785
20:37:30	660	324	4546	43	101	0	9.33	284306
20:37:48	660	324	7037	39	99	0	7.88	285249
20:38:06	661	326	313	41	137	52	10.16	285648
20:38:24	670	324	2572	44	171	50	18.65	286184
```

## 片段 `64099d51ca49`（取回 2026-12-16 00:38，3 行）

```text
17:07:37 FILL done ok=400000 fail=0 (start 16:52:11)
17:09:29 DRAIN done lag=0 after 120s
17:09:37 STEADY started
```

## 片段 `6468cc577c8b`（取回 2026-12-16 03:23，21 行）

```text
20:21:17 PRE  rss=738MB redis=339MB cur=a tsnap_a=126918 tsnap_b=0 health=healthy started=2026-12-15T13:57:26.605868938Z
20:21:17 restart policy: unless-stopped
20:21:21 RESTARTED cmd returned in s; pid 2354821 -> 2881331; health=starting started=2026-12-15T19:21:20.720702166Z
20:22:31 RECOVER rss curve: +2s=16 +4s=146 +6s=259 +8s=383 +10s=424 +12s=424 +14s=424 +16s=424 +18s=425 +20s=436 +22s=457 +24s=458 +26s=458 +28s=458 +30s=458 +32s=461 +34s=474 +36s=488 +38s=492 +40s=4 …
20:22:51 tracker log (restart window, first 12 lines after start):
20:22:52 TIER D COMPLETE
2026-12-15T19:21:28.711081Z  INFO flux_tracker: peer table warm-restored from redis n=693191 elapsed_ms=7568
19:16:08 [steady] 87500 peer × 每 1800s 一次 ⇒ 期望 49 rps，持续 900s
19:16:38 [steady]    30.0s  窗口  30.0s   48.5/s  累计 ok=1455 fail=0  窗口p50=4.4 p95=80.1 p99=194.5 max=226ms  滞后=0.0s  {}
19:17:08 [steady]    60.0s  窗口  30.0s   48.5/s  累计 ok=2910 fail=0  窗口p50=4.8 p95=15.5 p99=25.2 max=59ms  滞后=0.0s  {}
19:17:38 [steady]    90.0s  窗口  30.0s   48.6/s  累计 ok=4369 fail=0  窗口p50=7.3 p95=37.6 p99=156.2 max=419ms  滞后=0.0s  {}
19:18:08 [steady]   120.0s  窗口  30.0s   48.6/s  累计 ok=5826 fail=0  窗口p50=3.9 p95=16.6 p99=28.0 max=60ms  滞后=0.0s  {}
19:18:38 [steady]   150.0s  窗口  30.0s   46.1/s  累计 ok=7209 fail=0  窗口p50=3.7 p95=28.2 p99=313.7 max=734ms  滞后=0.0s  {}
19:19:08 [steady]   180.0s  窗口  30.0s   48.9/s  累计 ok=8677 fail=0  窗口p50=3.3 p95=13.7 p99=22.6 max=89ms  滞后=0.0s  {}
19:19:38 [steady]   210.0s  窗口  30.0s   49.2/s  累计 ok=10152 fail=0  窗口p50=3.8 p95=18.5 p99=77.9 max=337ms  滞后=0.0s  {}
19:20:08 [steady]   240.0s  窗口  30.0s   47.0/s  累计 ok=11561 fail=0  窗口p50=3.6 p95=15.3 p99=26.1 max=56ms  滞后=0.0s  {}
19:20:38 [steady]   270.0s  窗口  30.0s   47.9/s  累计 ok=12999 fail=0  窗口p50=4.3 p95=21.7 p99=123.0 max=228ms  滞后=0.0s  {}
19:21:08 [steady]   300.0s  窗口  30.0s   49.7/s  累计 ok=14491 fail=0  窗口p50=3.1 p95=13.7 p99=22.1 max=48ms  滞后=0.0s  {}
19:21:38 [steady]   330.0s  窗口  30.0s   27.4/s  累计 ok=15155 fail=159  窗口p50=6.3 p95=7165.6 p99=12122.3 max=13477ms  滞后=8.2s  {'ClientConnectorError': 159}
19:22:08 [steady]   360.0s  窗口  30.0s   16.6/s  累计 ok=15168 fail=644  窗口p50=15929.3 p95=15993.5 p99=16003.1 max=16007ms  滞后=28.2s  {'TimeoutError': 485, 'Clien
19:22:38 [steady]   390.0s  窗口  30.0s   23.8/s  累计 ok=15378 fail=1147  窗口p50=15948.8 p95=15997.2 p99=16004.8 max=16008ms  滞后=43.1s  {'TimeoutError': 988, 'Clie
```

## 片段 `662c60f13d8c`（取回 2026-12-16 00:51，17 行）

```text
17:46:18   recover t=20s lag=47972
17:46:38   recover t=40s lag=45216
17:46:58   recover t=60s lag=39728
17:47:18   recover t=80s lag=39366
17:47:39   recover t=100s lag=34654
17:47:59   recover t=120s lag=23809
17:48:19   recover t=140s lag=28346
17:48:39   recover t=160s lag=23186
17:48:59   recover t=180s lag=12638
17:49:19   recover t=200s lag=17174
17:49:39   recover t=220s lag=13370
17:50:00   recover t=240s lag=2582
17:50:20   recover t=260s lag=7020
17:50:40   recover t=280s lag=11696
17:51:00   recover t=300s lag=1438
17:51:01 RECOVERED to lag=1471 after 300s (≈5 min)
17:51:08 FAULT TEST COMPLETE
```

## 片段 `679e8da343ef`（取回 2026-12-16 03:56，36 行）

```text
20:48:38 +280s load=144.31 110.92 57.93 — stopping
20:44:00	665	23	0	0	0	0
20:44:15	665	23	79	0	0	0
20:44:31	574	23	2194	8	11	0
20:44:48	444	55	4049	9	10	0
20:48:07	17	65	0	0	10	2
20:48:25	54	62	6432	23	60	8
20:49:19	73	67	12842	7	34	16
20:49:45	81	72	28499	17	60	20
20:50:09	86	72	35104	6	41	9
20:50:28	83	36	43071	18	45	15
20:50:43	131	62	48741	23	55	18
20:51:00	125	64	58048	22	39	14
20:51:16	120	100	65982	16	62	18
20:51:32	109	75	63176	16	42	20
20:51:47	124	79	62166	5	77	29
20:52:02	148	80	66814	21	50	21
20:52:17	152	114	73406	16	72	30
20:52:32	126	99	80812	20	51	19
20:52:47	128	101	87960	22	48	17
20:53:02	110	103	94274	16	51	20
20:53:17	175	142	97358	19	72	26
20:53:32	172	145	104195	16	52	15
20:53:48	111	117	101371	20	49	18
20:54:03	110	119	105891	24	57	14
20:54:16	198	146	112419	24	53	16
20:54:31	213	184	119754	18	50	12
20:54:45	242	136	119608	23	66	19
20:54:59	242	138	125293	19	52	19
20:55:14	243	207	130434	21	94	20
20:55:28	244	149	136456	19	56	16
20:55:42	246	151	142485	22	58	18
20:55:56	247	153	149144	20	49	19
20:56:10	250	214	155546	29	58	20
20:56:24	275	169	161905	20	47	19
20:56:38	276	169	165163	23	41	10
```

## 片段 `6b73f1e07785`（取回 2026-12-16 10:48，6 行）

```text
03:48:47
03:48:40 ★ FIRST GATE REJECT at sent=861669 (redis=524/1024MB) —— 快照停更
03:48:06   +1053s sent=833903 fail=10 rss=1189MB swap=0MB oom_kill=0 oom_flag=false restarts=0 gate_peers=— redis=526MB avail=1888MB host_swap=703MB load=44.99
03:48:40   +1087s sent=861669 fail=10 rss=1189MB swap=0MB oom_kill=0 oom_flag=false restarts=0 gate_peers=858608 redis=524MB avail=1950MB host_swap=703MB load=52.31
03:48:40 ★ FIRST GATE REJECT at sent=861669 (redis=524/1024MB) —— 快照停更
VmRSS:	 1217896 kB VmSwap:	       0 kB low 0 high 0 max 0 oom 0 oom_kill 0 oom_group_kill 0 
```

## 片段 `8a01c804357b`（取回 2026-12-16 08:35，17 行）

```text
01:31:45 PRE rss=660MB cg=671MB max=1024MB oom_kill=0 restarts=1 redis=235/512MB avail=4714MB
01:31:49 FILL started 8 x 50rps target=1100000
01:32:06   +17s sent=758 rss=660MB cg=672MB swap=57MB oom_kill=0 restarts=1 redis=236MB avail=3952MB load=14.21 gate_peers=—
01:32:06 ★ FIRST SWAP at sent=758 rss=660MB cg=672MB
01:32:24   +35s sent=12013 rss=660MB cg=672MB swap=57MB oom_kill=0 restarts=1 redis=237MB avail=3951MB load=12.56 gate_peers=—
01:32:41   +52s sent=18016 rss=676MB cg=685MB swap=42MB oom_kill=0 restarts=1 redis=239MB avail=3956MB load=9.91 gate_peers=—
01:32:58   +68s sent=24020 rss=677MB cg=685MB swap=41MB oom_kill=0 restarts=1 redis=241MB avail=3932MB load=7.68 gate_peers=—
01:33:15   +86s sent=30023 rss=677MB cg=686MB swap=41MB oom_kill=0 restarts=1 redis=243MB avail=3911MB load=13.29 gate_peers=—
01:33:32   +103s sent=36028 rss=677MB cg=686MB swap=40MB oom_kill=0 restarts=1 redis=239MB avail=3895MB load=18.20 gate_peers=—
01:33:49   +120s sent=42032 rss=698MB cg=707MB swap=40MB oom_kill=0 restarts=1 redis=240MB avail=3871MB load=14.82 gate_peers=—
01:34:07   +138s sent=48788 rss=705MB cg=715MB swap=40MB oom_kill=0 restarts=1 redis=243MB avail=3824MB load=15.11 gate_peers=—
01:34:25   +156s sent=60046 rss=705MB cg=714MB swap=40MB oom_kill=0 restarts=1 redis=241MB avail=3843MB load=22.89 gate_peers=—
01:34:42   +173s sent=66048 rss=690MB cg=700MB swap=40MB oom_kill=0 restarts=1 redis=240MB avail=3852MB load=18.27 gate_peers=—
01:34:59   +190s sent=72056 rss=690MB cg=700MB swap=40MB oom_kill=0 restarts=1 redis=241MB avail=3844MB load=14.50 gate_peers=—
time	trk_rss_mb	trk_cg_mb	trk_swap_mb	trk_cg_max_mb	trk_oom_kill	redis_used_mb	redis_max_mb	redis_rejected	stream_lag	host_avail_mb	host_swap_mb	gate_last_peers
01:33:04	677	686	41	1024	0	242	512	8453	14445	3940	1078	
01:35:05	690	700	40	1024	0	243	512	8454	11403	3845	1072	
```

## 片段 `8a75ee868379`（取回 2026-12-16 03:14，11 行）

```text
19:22:27 residue expired: tracker RSS=455MB
19:23:10 seeded exit=0 in 43s: 9859 users, 127273 torrents
19:23:15 FILL started (8 shards x 50rps = 400rps)
19:52:37 FILL done ok=700000 fail=0 in 1761s; tracker RSS=712MB redis=247MB
19:52:41 STEADY started (expect ~389 rps for 1200s)
20:13:31 STEADY done:  ok /  fail
20:14:02 DRAIN lag=0
20:14:03 gate warns total: 42
20:14:03 TIER A COMPLETE
2026-12-15T18:43:27.032000Z used_mb=251 peers=481297
2026-12-15T19:12:27.055027Z used_mb=243 peers=695789
```

## 片段 `8bdf55d45a48`（取回 2026-12-16 13:43，2 行）

```text
06:42:16 still running: delete txn age=SET
06:43:32
```

## 片段 `a7ed32f9dc29`（取回 2026-12-16 08:29，127 行）

```text
01:01:09 PRE rss=488MB cg=492MB max=1024MB oom_kill=0 restarts=1 redis=230/512MB avail=5088MB
01:01:13 FILL started 8 x 50rps target=1100000
01:01:31   +18s sent=228178 rss=417MB cg=422MB swap=0MB oom_kill=0 restarts=1 redis=120MB avail=2154MB load=5.06 gate_peers=—
01:01:48   +35s sent=6008 rss=417MB cg=421MB swap=0MB oom_kill=0 restarts=1 redis=123MB avail=2081MB load=4.29 gate_peers=—
01:02:05   +52s sent=12011 rss=417MB cg=421MB swap=0MB oom_kill=0 restarts=1 redis=127MB avail=1970MB load=8.05 gate_peers=—
01:02:23   +70s sent=18016 rss=409MB cg=413MB swap=0MB oom_kill=0 restarts=1 redis=128MB avail=1911MB load=17.58 gate_peers=—
01:02:40   +87s sent=24020 rss=409MB cg=413MB swap=0MB oom_kill=0 restarts=1 redis=126MB avail=1920MB load=19.97 gate_peers=—
01:02:56   +103s sent=30024 rss=409MB cg=413MB swap=0MB oom_kill=0 restarts=1 redis=128MB avail=1887MB load=15.84 gate_peers=—
01:03:13   +120s sent=36028 rss=409MB cg=413MB swap=0MB oom_kill=0 restarts=1 redis=134MB avail=1779MB load=23.49 gate_peers=—
01:03:31   +138s sent=45786 rss=446MB cg=451MB swap=0MB oom_kill=0 restarts=1 redis=133MB avail=1829MB load=29.55 gate_peers=—
01:03:47   +154s sent=54043 rss=446MB cg=451MB swap=0MB oom_kill=0 restarts=1 redis=133MB avail=1839MB load=23.15 gate_peers=—
01:04:05   +172s sent=60049 rss=446MB cg=451MB swap=0MB oom_kill=0 restarts=1 redis=136MB avail=1813MB load=22.61 gate_peers=—
01:04:23   +190s sent=66055 rss=446MB cg=451MB swap=0MB oom_kill=0 restarts=1 redis=137MB avail=1803MB load=29.02 gate_peers=—
01:04:39   +206s sent=72058 rss=469MB cg=474MB swap=0MB oom_kill=0 restarts=1 redis=133MB avail=1775MB load=27.83 gate_peers=—
01:04:56   +223s sent=78061 rss=469MB cg=474MB swap=0MB oom_kill=0 restarts=1 redis=136MB avail=1732MB load=20.75 gate_peers=—
01:05:13   +240s sent=84066 rss=469MB cg=474MB swap=0MB oom_kill=0 restarts=1 redis=140MB avail=1656MB load=25.41 gate_peers=—
01:05:30   +257s sent=91573 rss=469MB cg=474MB swap=0MB oom_kill=0 restarts=1 redis=136MB avail=1747MB load=29.11 gate_peers=—
01:05:46   +273s sent=101326 rss=470MB cg=475MB swap=0MB oom_kill=0 restarts=1 redis=138MB avail=1747MB load=23.45 gate_peers=—
01:06:04   +291s sent=108083 rss=470MB cg=475MB swap=0MB oom_kill=0 restarts=1 redis=141MB avail=1700MB load=21.76 gate_peers=—
01:06:22   +308s sent=114087 rss=470MB cg=475MB swap=0MB oom_kill=0 restarts=1 redis=142MB avail=1718MB load=30.16 gate_peers=—
01:06:38   +325s sent=120093 rss=475MB cg=480MB swap=0MB oom_kill=0 restarts=1 redis=139MB avail=1718MB load=28.64 gate_peers=—
01:06:55   +342s sent=126097 rss=475MB cg=480MB swap=0MB oom_kill=0 restarts=1 redis=141MB avail=1723MB load=21.14 gate_peers=—
01:07:12   +359s sent=132103 rss=475MB cg=480MB swap=0MB oom_kill=0 restarts=1 redis=146MB avail=1627MB load=24.86 gate_peers=—
01:07:30   +376s sent=138109 rss=475MB cg=480MB swap=0MB oom_kill=0 restarts=1 redis=144MB avail=1711MB load=30.33 gate_peers=—
01:07:46   +393s sent=148614 rss=473MB cg=477MB swap=0MB oom_kill=0 restarts=1 redis=144MB avail=1764MB load=23.24 gate_peers=—
01:08:04   +411s sent=156120 rss=473MB cg=479MB swap=0MB oom_kill=0 restarts=1 redis=147MB avail=1729MB load=21.42 gate_peers=—
01:08:22   +429s sent=162126 rss=473MB cg=477MB swap=0MB oom_kill=0 restarts=1 redis=152MB avail=1704MB load=29.52 gate_peers=—
01:08:38   +445s sent=168131 rss=438MB cg=443MB swap=0MB oom_kill=0 restarts=1 redis=149MB avail=1760MB load=26.19 gate_peers=—
01:08:55   +462s sent=174136 rss=438MB cg=444MB swap=0MB oom_kill=0 restarts=1 redis=151MB avail=1747MB load=20.46 gate_peers=—
01:09:12   +479s sent=180142 rss=438MB cg=443MB swap=0MB oom_kill=0 restarts=1 redis=155MB avail=1637MB load=24.67 gate_peers=—
01:09:29   +496s sent=186145 rss=438MB cg=443MB swap=0MB oom_kill=0 restarts=1 redis=151MB avail=1694MB load=28.50 gate_peers=—
01:09:45   +512s sent=195151 rss=475MB cg=480MB swap=0MB oom_kill=0 restarts=1 redis=153MB avail=1710MB load=20.70 gate_peers=—
01:10:04   +531s sent=204158 rss=475MB cg=480MB swap=0MB oom_kill=0 restarts=1 redis=157MB avail=1667MB load=18.81 gate_peers=—
01:10:22   +548s sent=210164 rss=475MB cg=480MB swap=0MB oom_kill=0 restarts=1 redis=158MB avail=1656MB load=26.90 gate_peers=—
01:10:38   +565s sent=216170 rss=438MB cg=444MB swap=0MB oom_kill=0 restarts=1 redis=154MB avail=1721MB load=26.16 gate_peers=—
01:10:55   +582s sent=222175 rss=438MB cg=443MB swap=0MB oom_kill=0 restarts=1 redis=156MB avail=1707MB load=19.84 gate_peers=—
01:11:12   +599s sent=228181 rss=438MB cg=443MB swap=0MB oom_kill=0 restarts=1 redis=165MB avail=1595MB load=24.50 gate_peers=—
01:11:29   +616s sent=234187 rss=438MB cg=443MB swap=0MB oom_kill=0 restarts=1 redis=156MB avail=1712MB load=30.90 gate_peers=—
01:11:46   +633s sent=243948 rss=459MB cg=464MB swap=0MB oom_kill=0 restarts=1 redis=159MB avail=1684MB load=22.58 gate_peers=—
01:12:03   +650s sent=252205 rss=459MB cg=464MB swap=0MB oom_kill=0 restarts=1 redis=162MB avail=1675MB load=21.08 gate_peers=—
01:12:22   +668s sent=258209 rss=459MB cg=464MB swap=0MB oom_kill=0 restarts=1 redis=163MB avail=1625MB load=30.67 gate_peers=—
01:12:39   +686s sent=264212 rss=438MB cg=443MB swap=0MB oom_kill=0 restarts=1 redis=160MB avail=1695MB load=28.80 gate_peers=—
01:12:55   +702s sent=270217 rss=438MB cg=443MB swap=0MB oom_kill=0 restarts=1 redis=162MB avail=1700MB load=21.65 gate_peers=—
01:13:13   +720s sent=276223 rss=438MB cg=443MB swap=0MB oom_kill=0 restarts=1 redis=174MB avail=1604MB load=25.38 gate_peers=—
01:13:30   +737s sent=282227 rss=438MB cg=443MB swap=0MB oom_kill=0 restarts=1 redis=168MB avail=1773MB load=30.72 gate_peers=—
01:13:47   +753s sent=292735 rss=466MB cg=471MB swap=0MB oom_kill=0 restarts=1 redis=170MB avail=1743MB load=22.88 gate_peers=—
01:14:04   +771s sent=300240 rss=466MB cg=471MB swap=0MB oom_kill=0 restarts=1 redis=173MB avail=1745MB load=20.66 gate_peers=—
01:14:22   +789s sent=306245 rss=466MB cg=471MB swap=0MB oom_kill=0 restarts=1 redis=184MB avail=1711MB load=29.15 gate_peers=—
01:14:39   +806s sent=312247 rss=504MB cg=508MB swap=0MB oom_kill=0 restarts=1 redis=181MB avail=1690MB load=28.03 gate_peers=—
01:14:56   +822s sent=318250 rss=504MB cg=509MB swap=0MB oom_kill=0 restarts=1 redis=183MB avail=1727MB load=21.08 gate_peers=—
01:15:13   +840s sent=324256 rss=504MB cg=508MB swap=0MB oom_kill=0 restarts=1 redis=227MB avail=1612MB load=25.91 gate_peers=—
01:15:30   +857s sent=330262 rss=504MB cg=508MB swap=0MB oom_kill=0 restarts=1 redis=194MB avail=1726MB load=30.98 gate_peers=—
01:15:47   +873s sent=340017 rss=488MB cg=493MB swap=0MB oom_kill=0 restarts=1 redis=196MB avail=1760MB load=22.82 gate_peers=—
01:16:04   +891s sent=348276 rss=488MB cg=493MB swap=0MB oom_kill=0 restarts=1 redis=199MB avail=1728MB load=21.37 gate_peers=—
01:16:22   +908s sent=354281 rss=488MB cg=493MB swap=0MB oom_kill=0 restarts=1 redis=209MB avail=1696MB load=30.10 gate_peers=—
01:16:38   +925s sent=360286 rss=488MB cg=493MB swap=0MB oom_kill=0 restarts=1 redis=206MB avail=1725MB load=27.09 gate_peers=—
01:16:55   +942s sent=366292 rss=530MB cg=535MB swap=0MB oom_kill=0 restarts=1 redis=208MB avail=1681MB load=21.39 gate_peers=—
01:17:12   +959s sent=372297 rss=530MB cg=535MB swap=0MB oom_kill=0 restarts=1 redis=353MB avail=1523MB load=24.65 gate_peers=—
01:17:29   +976s sent=378303 rss=530MB cg=535MB swap=0MB oom_kill=0 restarts=1 redis=218MB avail=1656MB load=26.24 gate_peers=—
01:17:45   +992s sent=385061 rss=536MB cg=541MB swap=0MB oom_kill=0 restarts=1 redis=219MB avail=1676MB load=18.95 gate_peers=—
01:18:03   +1010s sent=396321 rss=536MB cg=541MB swap=0MB oom_kill=0 restarts=1 redis=222MB avail=1643MB load=17.36 gate_peers=—
01:18:21   +1028s sent=402326 rss=536MB cg=541MB swap=0MB oom_kill=0 restarts=1 redis=232MB avail=1560MB load=27.56 gate_peers=—
01:18:38   +1045s sent=408330 rss=536MB cg=541MB swap=0MB oom_kill=0 restarts=1 redis=231MB avail=1644MB load=25.12 gate_peers=—
01:18:54   +1061s sent=414336 rss=523MB cg=528MB swap=0MB oom_kill=0 restarts=1 redis=232MB avail=1672MB load=19.62 gate_peers=—
01:19:12   +1078s sent=420343 rss=523MB cg=528MB swap=0MB oom_kill=0 restarts=1 redis=412MB avail=1502MB load=23.30 gate_peers=—
01:19:28   +1095s sent=426346 rss=552MB cg=557MB swap=0MB oom_kill=0 restarts=1 redis=239MB avail=1596MB load=25.69 gate_peers=—
01:19:45   +1112s sent=432349 rss=552MB cg=557MB swap=0MB oom_kill=0 restarts=1 redis=239MB avail=1607MB load=20.15 gate_peers=—
01:20:03   +1130s sent=442857 rss=552MB cg=557MB swap=0MB oom_kill=0 restarts=1 redis=242MB avail=1602MB load=18.73 gate_peers=—
01:20:21   +1148s sent=450365 rss=552MB cg=557MB swap=0MB oom_kill=0 restarts=1 redis=252MB avail=1541MB load=26.66 gate_peers=—
01:20:38   +1165s sent=456368 rss=552MB cg=557MB swap=0MB oom_kill=0 restarts=1 redis=248MB avail=1623MB load=25.74 gate_peers=—
01:20:55   +1182s sent=462375 rss=570MB cg=575MB swap=0MB oom_kill=0 restarts=1 redis=250MB avail=1603MB load=20.95 gate_peers=—
01:21:13   +1200s sent=468378 rss=570MB cg=575MB swap=0MB oom_kill=0 restarts=1 redis=253MB avail=1577MB load=23.99 gate_peers=—
01:21:31   +1218s sent=475134 rss=570MB cg=575MB swap=0MB oom_kill=0 restarts=1 redis=251MB avail=1537MB load=29.51 gate_peers=—
01:21:48   +1235s sent=486390 rss=570MB cg=575MB swap=0MB oom_kill=0 restarts=1 redis=251MB avail=1546MB load=23.26 gate_peers=—
01:22:05   +1252s sent=492395 rss=570MB cg=575MB swap=0MB oom_kill=0 restarts=1 redis=254MB avail=1509MB load=20.83 gate_peers=—
01:22:23   +1270s sent=498400 rss=570MB cg=575MB swap=0MB oom_kill=0 restarts=1 redis=255MB avail=1508MB load=27.52 gate_peers=—
01:22:40   +1287s sent=504402 rss=570MB cg=576MB swap=0MB oom_kill=0 restarts=1 redis=251MB avail=1535MB load=23.94 gate_peers=—
01:22:57   +1304s sent=510408 rss=615MB cg=620MB swap=0MB oom_kill=0 restarts=1 redis=253MB avail=1443MB load=17.60 gate_peers=—
01:23:15   +1322s sent=516412 rss=638MB cg=644MB swap=0MB oom_kill=0 restarts=1 redis=255MB avail=1432MB load=22.95 gate_peers=—
01:23:32   +1339s sent=526172 rss=638MB cg=644MB swap=0MB oom_kill=0 restarts=1 redis=251MB avail=1445MB load=30.23 gate_peers=—
01:23:48   +1355s sent=534426 rss=646MB cg=651MB swap=0MB oom_kill=0 restarts=1 redis=252MB avail=1454MB load=23.53 gate_peers=—
01:24:06   +1373s sent=540431 rss=646MB cg=651MB swap=0MB oom_kill=0 restarts=1 redis=255MB avail=1424MB load=22.72 gate_peers=—
01:24:25   +1392s sent=546437 rss=646MB cg=651MB swap=0MB oom_kill=0 restarts=1 redis=255MB avail=1417MB load=29.10 gate_peers=—
01:24:43   +1409s sent=552443 rss=646MB cg=651MB swap=0MB oom_kill=0 restarts=1 redis=251MB avail=1404MB load=23.28 gate_peers=—
01:25:01   +1428s sent=558446 rss=688MB cg=694MB swap=1MB oom_kill=0 restarts=1 redis=253MB avail=922MB load=21.69 gate_peers=—
01:25:01 ★ FIRST SWAP at sent=558446 rss=688MB cg=694MB
01:25:22   +1449s sent=570456 rss=676MB cg=682MB swap=14MB oom_kill=0 restarts=1 redis=255MB avail=856MB load=28.65 gate_peers=—
01:25:40   +1467s sent=576460 rss=676MB cg=682MB swap=14MB oom_kill=0 restarts=1 redis=256MB avail=1302MB load=34.95 gate_peers=—
01:25:58   +1485s sent=582464 rss=690MB cg=696MB swap=14MB oom_kill=0 restarts=1 redis=252MB avail=1123MB load=34.18 gate_peers=—
01:26:16   +1503s sent=588468 rss=690MB cg=697MB swap=14MB oom_kill=0 restarts=1 redis=255MB avail=1434MB load=37.01 gate_peers=—
01:26:34   +1521s sent=600479 rss=690MB cg=697MB swap=14MB oom_kill=0 restarts=1 redis=256MB avail=1357MB load=40.72 gate_peers=—
01:26:52   +1539s sent=606484 rss=691MB cg=698MB swap=13MB oom_kill=0 restarts=1 redis=254MB avail=1381MB load=43.81 gate_peers=—
01:27:11   +1558s sent=612488 rss=619MB cg=626MB swap=13MB oom_kill=0 restarts=1 redis=255MB avail=1421MB load=42.63 gate_peers=—
01:27:30   +1577s sent=618492 rss=619MB cg=626MB swap=13MB oom_kill=0 restarts=1 redis=256MB avail=1607MB load=45.82 gate_peers=—
01:27:48   +1595s sent=629003 rss=619MB cg=626MB swap=13MB oom_kill=0 restarts=1 redis=255MB avail=2523MB load=48.10 gate_peers=—
01:28:06   +1613s sent=636505 rss=655MB cg=661MB swap=5MB oom_kill=0 restarts=1 redis=255MB avail=2011MB load=42.63 gate_peers=—
01:28:25   +1631s sent=638756 rss=688MB cg=693MB swap=2MB oom_kill=0 restarts=1 redis=255MB avail=952MB load=46.16 gate_peers=—
01:28:43   +1650s sent=643049 rss=677MB cg=686MB swap=13MB oom_kill=0 restarts=1 redis=258MB avail=803MB load=49.71 gate_peers=—
01:29:02   +1669s sent=658315 rss=694MB cg=705MB swap=32MB oom_kill=0 restarts=1 redis=255MB avail=786MB load=44.75 gate_peers=—
01:29:03 !! FUSE: host avail < 1200MB x3 — stopping shards
01:29:12 FILL done ok=264114 fail=0; final rss=690MB cg=703MB swap=61MB oom_kill=0 restarts=1
01:29:12 firsts: swap[sent=558446 rss=688MB cg=694MB] oom[] redis_rej[]
01:29:12 fail reasons:
01:29:12 tracker restarts timeline (docker events):
01:29:12 warm-restore lines:
01:29:13 LIMIT1 COMPLETE
time	trk_rss_mb	trk_cg_mb	trk_swap_mb	trk_cg_max_mb	trk_oom_kill	redis_used_mb	redis_max_mb	redis_rejected	stream_lag	host_avail_mb	host_swap_mb	gate_last_peers
01:02:08	412	415	0	1024	0	233	512	8436	1162	1831	752	
01:03:45	446	451	0	1024	0	133	512	8437	16022	1834	748	
01:05:24	469	473	0	1024	0	141	512	8438	17554	1755	748	
01:07:02	475	480	0	1024	0	143	512	8439	16176	1722	748	
01:08:43	438	444	0	1024	0	149	512	8439	20040	1766	745	
01:10:22	475	480	0	1024	0	158	512	8440	21554	1683	744	
01:12:01	459	464	0	1024	0	162	512	8441	19784	1670	743	
01:13:43	466	471	0	1024	0	170	512	8442	23369	1699	876	
01:15:23	504	509	0	1024	0	198	512	8443	25486	1745	917	
01:17:03	530	535	0	1024	0	210	512	8444	24180	1680	915	
01:18:42	523	528	0	1024	0	232	512	8445	27669	1669	922	
01:20:21	552	557	0	1024	0	252	512	8445	29682	1632	797	
01:22:01	570	575	0	1024	0	253	512	8447	28924	1517	765	
01:23:43	646	652	0	1024	0	252	512	8448	33131	1443	763	
01:25:25	676	682	14	1024	0	255	512	8448	36026	908	1093	
01:27:09	619	626	13	1024	0	255	512	8450	31493	1491	2004	
01:28:53	658	673	31	1024	0	253	512	8451	40881	793	2046	
00:21:05 used_mb=252 peers=470153
00:22:05 used_mb=254 peers=494153
00:29:07 used_mb=255 peers=661513
```

## 片段 `a8271df13b4c`（取回 2026-12-16 08:53，12 行）

```text
01:44:16 ★ FIRST SWAP at sent=6016 rss=798MB cg=806MB
01:53:29 firsts: swap[sent=6016 rss=798MB cg=806MB] oom[] redis_rej[]
01:53:29 fail reasons:
01:53:29 tracker restarts timeline (docker events):
01:53:30 warm-restore lines:
01:53:30 LIMIT1 COMPLETE
00:48:05	peers=849086
00:49:05	peers=896360
00:50:05	peers=943575
00:51:05	peers=990861
00:52:05	peers=1038249
00:53:05	peers=1085411
```

## 片段 `a9fd9030185a`（取回 2026-12-16 11:12，10 行）

```text
04:12:22
04:12:13 ★★ FIRST SWAP at sent=267960 rss=1884MB swap=44MB gate_peers=1719231
04:10:26   +232s sent=182393 fail=2 rss=1919MB swap=0MB oom_kill=0 oom_flag=false restarts=0 gate_peers=1628783 redis=481MB avail=1673MB host_swap=674MB load=39.25
04:11:02   +269s sent=212417 fail=1062 rss=1919MB swap=0MB oom_kill=0 oom_flag=false restarts=0 gate_peers=1675445 redis=483MB avail=1695MB host_swap=721MB load=44.39
04:11:20   +287s sent=228181 fail=2948 rss=1919MB swap=0MB oom_kill=0 oom_flag=false restarts=0 gate_peers=1675445 redis=485MB avail=1807MB host_swap=822MB load=43.52
04:11:55   +322s sent=252202 fail=2977 rss=1919MB swap=0MB oom_kill=0 oom_flag=false restarts=0 gate_peers=1719231 redis=487MB avail=1747MB host_swap=819MB load=38.65
04:12:13   +340s sent=267960 fail=2977 rss=1884MB swap=44MB oom_kill=0 oom_flag=false restarts=0 gate_peers=1719231 redis=488MB avail=1811MB host_swap=865MB load=36.89
04:12:13 ★★ FIRST SWAP at sent=267960 rss=1884MB swap=44MB gate_peers=1719231
VmRSS:	 1929584 kB VmSwap:	   44956 kB low 0 high 0 max 208 oom 0 oom_kill 0 oom_group_kill 0 
workingset_refault_anon 1496 pgmajfault 1501 
```

## 片段 `b0de5f4c01a3`（取回 2026-12-15 23:39，28 行）

```text
16:24:35  RSS=126MB  trkCPU=  2.2%  redis= 76.14M  lag=8     pend=0
16:25:08  RSS=126MB  trkCPU=  7.6%  redis= 76.20M  lag=160   pend=0
16:25:41  RSS=131MB  trkCPU=  8.3%  redis= 74.96M  lag=59    pend=0
16:26:14  RSS=131MB  trkCPU=  7.3%  redis= 74.99M  lag=185   pend=0
16:26:47  RSS=131MB  trkCPU=  9.0%  redis= 75.16M  lag=74    pend=0
16:27:21  RSS=131MB  trkCPU=  8.1%  redis= 75.20M  lag=239   pend=0
16:27:54  RSS=129MB  trkCPU=  8.6%  redis= 74.91M  lag=245   pend=0
16:28:27  RSS=129MB  trkCPU=  8.9%  redis= 74.73M  lag=760   pend=0
16:29:00  RSS=135MB  trkCPU=  8.8%  redis= 73.07M  lag=723   pend=0
16:29:33  RSS=135MB  trkCPU=  9.1%  redis= 70.71M  lag=70    pend=0
16:30:06  RSS=129MB  trkCPU=  9.6%  redis= 69.79M  lag=1396  pend=0
16:30:40  RSS=135MB  trkCPU= 10.3%  redis= 68.12M  lag=507   pend=0
16:31:13  RSS=135MB  trkCPU=  8.7%  redis= 67.02M  lag=2445  pend=0
16:31:46  RSS=139MB  trkCPU= 10.1%  redis= 65.07M  lag=887   pend=0
16:32:19  RSS=139MB  trkCPU=  9.5%  redis= 64.24M  lag=3142  pend=0
16:32:52  RSS=138MB  trkCPU=  9.7%  redis= 64.25M  lag=1623  pend=0
16:33:25  RSS=138MB  trkCPU=  9.6%  redis= 65.03M  lag=4228  pend=0
16:33:59  RSS=141MB  trkCPU= 11.0%  redis= 64.58M  lag=2267  pend=0
16:34:32  RSS=141MB  trkCPU=  9.3%  redis=119.55M  lag=191   pend=2559
16:35:05  RSS=144MB  trkCPU=  9.1%  redis= 65.45M  lag=2517  pend=0
16:35:39  RSS=140MB  trkCPU= 10.6%  redis= 64.80M  lag=656   pend=0
16:36:12  RSS=140MB  trkCPU=  8.5%  redis= 65.57M  lag=3088  pend=0
16:36:45  RSS=143MB  trkCPU=  9.3%  redis= 65.64M  lag=1026  pend=0
16:37:18  RSS=143MB  trkCPU=  9.6%  redis= 66.44M  lag=3522  pend=0
16:37:51  RSS=148MB  trkCPU=  9.6%  redis= 65.92M  lag=1541  pend=0
16:38:24  RSS=148MB  trkCPU=  8.3%  redis= 66.57M  lag=3595  pend=0
16:38:58  RSS=141MB  trkCPU=  9.8%  redis= 66.75M  lag=1898  pend=0
16:39:31  RSS=141MB  trkCPU=  9.2%  redis=121.55M  lag=103   pend=3098
```

## 片段 `b2e4fcf83d9c`（取回 2026-12-16 04:12，4 行）

```text
21:04:13 drained → running cleanup
21:04:13 drained: pending=0 lag=1 (~10s)
21:12:10 delete exit=0 in 453s
21:12:11 CLEANUP COMPLETE
```

## 片段 `badece665c71`（取回 2026-12-16 00:51，26 行）

```text
17:39:43 steady finished; tier2.log tail: 17:09:37 STEADY started
17:39:48 steady restarted for fault test; warming 120s
17:41:49 PRE  lag=3988 stream_len=18549
17:41:55 WORKERS STOPPED (t=0)
17:42:56   down t=60s lag=18350 stream_len=21861 redis=205.71MB
17:43:56   down t=120s lag=31715 stream_len=35216 redis=207.78MB
17:44:56   down t=180s lag=45107 stream_len=48604 redis=211.68MB
17:45:57   down t=240s lag=58185 stream_len=61682 redis=213.67MB
17:45:58 WORKERS RESTARTED after 300s down; lag=53400 stream_len=61910
17:46:18   recover t=20s lag=47972
17:46:38   recover t=40s lag=45216
17:46:58   recover t=60s lag=39728
17:47:18   recover t=80s lag=39366
17:47:39   recover t=100s lag=34654
17:47:59   recover t=120s lag=23809
17:48:19   recover t=140s lag=28346
17:48:39   recover t=160s lag=23186
17:48:59   recover t=180s lag=12638
17:49:19   recover t=200s lag=17174
17:49:39   recover t=220s lag=13370
17:50:00   recover t=240s lag=2582
17:50:20   recover t=260s lag=7020
17:50:40   recover t=280s lag=11696
17:51:00   recover t=300s lag=1438
17:51:01 RECOVERED to lag=1471 after 300s (≈5 min)
17:51:08 FAULT TEST COMPLETE
```

## 片段 `c206a9c8b400`（取回 2026-12-16 11:02，10 行）

```text
04:02:21
03:48:40 ★ FIRST GATE REJECT at sent=861669 (redis=524/1024MB) —— 快照停更
04:02:08 LIMIT2B COMPLETE
04:02:07 milestones: gate[sent=861669] swap[] degraded[] oom[]
04:02:07 fail reasons:
04:02:07 kernel OOM lines:
04:02:07 warm-restore lines:
04:02:08 LIMIT2B COMPLETE
VmRSS:	 1809112 kB VmSwap:	       0 kB low 0 high 0 max 0 oom 0 oom_kill 0 oom_group_kill 0 
workingset_refault_anon 0 pgmajfault 22 
```

## 片段 `ccda1f973274`（取回 2026-12-16 08:53，5 行）

```text
01:44:16 ★ FIRST SWAP at sent=6016 rss=798MB cg=806MB
01:53:29 fail reasons:
01:53:29 tracker restarts timeline (docker events):
01:53:30 warm-restore lines:
01:53:30 LIMIT1 COMPLETE
```

## 片段 `d93da075de98`（取回 2026-12-16 10:48，7 行）

```text
03:48:44
03:48:40 ★ FIRST GATE REJECT at sent=861669 (redis=524/1024MB) —— 快照停更
03:47:31   +1019s sent=808381 fail=9 rss=1098MB swap=0MB oom_kill=0 oom_flag=false restarts=0 gate_peers=— redis=514MB avail=2017MB host_swap=703MB load=48.40
03:48:06   +1053s sent=833903 fail=10 rss=1189MB swap=0MB oom_kill=0 oom_flag=false restarts=0 gate_peers=— redis=526MB avail=1888MB host_swap=703MB load=44.99
03:48:40   +1087s sent=861669 fail=10 rss=1189MB swap=0MB oom_kill=0 oom_flag=false restarts=0 gate_peers=858608 redis=524MB avail=1950MB host_swap=703MB load=52.31
03:48:40 ★ FIRST GATE REJECT at sent=861669 (redis=524/1024MB) —— 快照停更
VmRSS:	 1217896 kB VmSwap:	       0 kB low 0 high 0 max 0 oom 0 oom_kill 0 oom_group_kill 0 
```

## 片段 `d97378eb593c`（取回 2026-12-16 08:29，8 行）

```text
01:25:01 ★ FIRST SWAP at sent=558446 rss=688MB cg=694MB
01:29:03 !! FUSE: host avail < 1200MB x3 — stopping shards
01:29:12 FILL done ok=264114 fail=0; final rss=690MB cg=703MB swap=61MB oom_kill=0 restarts=1
01:29:12 firsts: swap[sent=558446 rss=688MB cg=694MB] oom[] redis_rej[]
01:29:12 fail reasons:
01:29:12 tracker restarts timeline (docker events):
01:29:12 warm-restore lines:
01:29:13 LIMIT1 COMPLETE
```

## 片段 `dc5b21940df7`（取回 2026-12-16 00:51，30 行）

```text
17:51:39
17:07:37 FILL done ok=400000 fail=0 (start 16:52:11)
17:09:29 DRAIN done lag=0 after 120s
17:09:37 STEADY started
17:39:43 steady finished; tier2.log tail: 17:09:37 STEADY started
17:39:48 steady restarted for fault test; warming 120s
17:41:49 PRE  lag=3988 stream_len=18549
17:41:55 WORKERS STOPPED (t=0)
17:42:56   down t=60s lag=18350 stream_len=21861 redis=205.71MB
17:43:56   down t=120s lag=31715 stream_len=35216 redis=207.78MB
17:44:56   down t=180s lag=45107 stream_len=48604 redis=211.68MB
17:45:57   down t=240s lag=58185 stream_len=61682 redis=213.67MB
17:45:58 WORKERS RESTARTED after 300s down; lag=53400 stream_len=61910
17:46:18   recover t=20s lag=47972
17:46:38   recover t=40s lag=45216
17:46:58   recover t=60s lag=39728
17:47:18   recover t=80s lag=39366
17:47:39   recover t=100s lag=34654
17:47:59   recover t=120s lag=23809
17:48:19   recover t=140s lag=28346
17:48:39   recover t=160s lag=23186
17:48:59   recover t=180s lag=12638
17:49:19   recover t=200s lag=17174
17:49:39   recover t=220s lag=13370
17:50:00   recover t=240s lag=2582
17:50:20   recover t=260s lag=7020
17:50:40   recover t=280s lag=11696
17:51:00   recover t=300s lag=1438
17:51:01 RECOVERED to lag=1471 after 300s (≈5 min)
17:51:08 FAULT TEST COMPLETE
```

## 片段 `e041f19b7289`（取回 2026-12-16 08:53，63 行）

```text
01:43:50 PRE rss=798MB cg=803MB max=1024MB oom_kill=0 restarts=1 redis=218/512MB avail=4347MB
01:43:59 FILL started 16 x 50rps target=1100000 skip=660000
01:44:16   +17s sent=6016 rss=798MB cg=806MB swap=28MB oom_kill=0 restarts=1 redis=222MB avail=3640MB load=8.81 gate_peers=—
01:44:16 ★ FIRST SWAP at sent=6016 rss=798MB cg=806MB
01:44:33   +34s sent=20273 rss=798MB cg=806MB swap=28MB oom_kill=0 restarts=1 redis=224MB avail=3635MB load=12.89 gate_peers=—
01:44:50   +51s sent=34531 rss=798MB cg=806MB swap=28MB oom_kill=0 restarts=1 redis=228MB avail=3629MB load=10.64 gate_peers=—
01:45:08   +69s sent=48040 rss=798MB cg=806MB swap=28MB oom_kill=0 restarts=1 redis=234MB avail=3605MB load=12.28 gate_peers=—
01:45:26   +87s sent=63051 rss=798MB cg=806MB swap=28MB oom_kill=0 restarts=1 redis=238MB avail=3610MB load=21.80 gate_peers=—
01:45:43   +104s sent=75815 rss=799MB cg=807MB swap=28MB oom_kill=0 restarts=1 redis=236MB avail=3547MB load=24.54 gate_peers=—
01:46:01   +121s sent=90074 rss=800MB cg=809MB swap=28MB oom_kill=0 restarts=1 redis=241MB avail=3510MB load=19.31 gate_peers=—
01:46:19   +140s sent=104333 rss=802MB cg=810MB swap=28MB oom_kill=0 restarts=1 redis=245MB avail=3481MB load=26.97 gate_peers=—
01:46:36   +157s sent=120098 rss=803MB cg=812MB swap=28MB oom_kill=0 restarts=1 redis=244MB avail=3491MB load=29.47 gate_peers=—
01:46:53   +173s sent=132105 rss=803MB cg=812MB swap=28MB oom_kill=0 restarts=1 redis=247MB avail=3491MB load=22.81 gate_peers=—
01:47:10   +191s sent=144114 rss=803MB cg=812MB swap=28MB oom_kill=0 restarts=1 redis=252MB avail=3490MB load=24.13 gate_peers=—
01:47:28   +209s sent=159125 rss=803MB cg=812MB swap=28MB oom_kill=0 restarts=1 redis=255MB avail=3440MB load=32.72 gate_peers=—
01:47:45   +226s sent=174136 rss=844MB cg=852MB swap=28MB oom_kill=0 restarts=1 redis=254MB avail=3403MB load=27.62 gate_peers=—
01:48:03   +243s sent=186894 rss=844MB cg=852MB swap=28MB oom_kill=0 restarts=1 redis=259MB avail=3395MB load=23.25 gate_peers=—
01:48:21   +262s sent=202656 rss=844MB cg=852MB swap=28MB oom_kill=0 restarts=1 redis=263MB avail=3387MB load=30.97 gate_peers=—
01:48:38   +279s sent=216168 rss=892MB cg=901MB swap=28MB oom_kill=0 restarts=1 redis=261MB avail=3330MB load=33.13 gate_peers=—
01:48:55   +296s sent=228926 rss=894MB cg=902MB swap=28MB oom_kill=0 restarts=1 redis=265MB avail=3360MB load=26.94 gate_peers=—
01:49:13   +314s sent=243186 rss=895MB cg=904MB swap=28MB oom_kill=0 restarts=1 redis=271MB avail=3318MB load=31.47 gate_peers=—
01:49:31   +332s sent=258196 rss=898MB cg=907MB swap=28MB oom_kill=0 restarts=1 redis=271MB avail=3311MB load=36.05 gate_peers=—
01:49:48   +349s sent=272459 rss=915MB cg=926MB swap=27MB oom_kill=0 restarts=1 redis=273MB avail=3307MB load=28.36 gate_peers=—
01:50:06   +367s sent=286721 rss=917MB cg=925MB swap=26MB oom_kill=0 restarts=1 redis=279MB avail=3307MB load=25.80 gate_peers=—
01:50:24   +385s sent=300232 rss=919MB cg=927MB swap=26MB oom_kill=0 restarts=1 redis=255MB avail=3378MB load=33.45 gate_peers=—
01:50:43   +403s sent=315242 rss=927MB cg=935MB swap=26MB oom_kill=0 restarts=1 redis=233MB avail=3351MB load=33.65 gate_peers=—
01:51:00   +421s sent=328754 rss=929MB cg=937MB swap=26MB oom_kill=0 restarts=1 redis=222MB avail=3336MB load=27.94 gate_peers=—
01:51:18   +439s sent=344517 rss=930MB cg=939MB swap=26MB oom_kill=0 restarts=1 redis=213MB avail=3305MB load=34.46 gate_peers=—
01:51:36   +457s sent=360279 rss=933MB cg=941MB swap=26MB oom_kill=0 restarts=1 redis=203MB avail=3299MB load=36.09 gate_peers=—
01:51:54   +475s sent=372288 rss=941MB cg=949MB swap=26MB oom_kill=0 restarts=1 redis=196MB avail=3296MB load=27.93 gate_peers=—
01:52:12   +493s sent=387294 rss=942MB cg=950MB swap=26MB oom_kill=0 restarts=1 redis=192MB avail=3281MB load=29.09 gate_peers=—
01:52:30   +511s sent=401558 rss=944MB cg=952MB swap=26MB oom_kill=0 restarts=1 redis=186MB avail=3307MB load=35.51 gate_peers=—
01:52:48   +529s sent=416571 rss=956MB cg=965MB swap=26MB oom_kill=0 restarts=1 redis=179MB avail=3283MB load=32.89 gate_peers=—
01:53:06   +547s sent=430830 rss=958MB cg=967MB swap=26MB oom_kill=0 restarts=1 redis=178MB avail=3317MB load=28.44 gate_peers=—
01:53:24   +565s sent=432331 rss=1013MB cg=1018MB swap=26MB oom_kill=0 restarts=1 redis=172MB avail=4139MB load=36.30 gate_peers=—
01:53:29 FILL done ok=440000 fail=0; final rss=1013MB cg=1018MB swap=26MB oom_kill=0 restarts=1
01:53:29 firsts: swap[sent=6016 rss=798MB cg=806MB] oom[] redis_rej[]
01:53:29 fail reasons:
01:53:29 tracker restarts timeline (docker events):
01:53:30 warm-restore lines:
01:53:30 LIMIT1 COMPLETE
time	trk_rss_mb	trk_cg_mb	trk_swap_mb	trk_cg_max_mb	trk_oom_kill	redis_used_mb	redis_max_mb	redis_rejected	stream_lag	host_avail_mb	host_swap_mb	gate_last_peers
01:43:49	798	803	28	1024	0	218	512	8458	1	4371	987	
01:44:19	798	806	28	1024	0	223	512	8458	10803	3659	987	
01:44:49	798	806	28	1024	0	228	512	8459	28795	3606	985	
01:45:19	798	806	28	1024	0	237	512	8459	38595	3569	985	
01:45:50	800	808	28	1024	0	238	512	8460	54631	3509	982	
01:46:20	802	811	28	1024	0	246	512	8460	64075	3524	982	
01:46:50	803	812	28	1024	0	247	512	8460	78742	3505	981	
01:47:20	803	812	28	1024	0	254	512	8460	88458	3425	981	
01:47:50	844	852	28	1024	0	255	512	8461	103676	3411	981	
01:48:20	844	852	28	1024	0	263	512	8461	113795	3390	981	
01:48:50	893	902	28	1024	0	264	512	8461	128570	3350	981	
01:49:20	896	905	28	1024	0	272	512	8461	137866	3330	981	
01:49:49	915	924	27	1024	0	274	512	8462	152765	3299	978	
01:50:20	919	927	26	1024	0	261	512	8462	163017	3385	932	
01:50:52	928	936	26	1024	0	227	512	8462	179347	3360	914	
01:51:21	931	939	26	1024	0	210	512	8462	188572	3332	910	
01:51:52	941	949	26	1024	0	196	512	8463	200003	3307	908	
01:52:22	944	952	26	1024	0	188	512	8463	200002	3294	901	
01:52:54	957	965	26	1024	0	179	512	8464	200004	3285	898	
01:53:24	1013	1018	26	1024	0	172	512	8464	193311	4084	896	
=== shard fail reasons ===
```

## 片段 `e350f54a837b`（取回 2026-12-16 00:51，14 行）

```text
17:47:39   recover t=100s lag=34654
17:47:59   recover t=120s lag=23809
17:48:19   recover t=140s lag=28346
17:48:39   recover t=160s lag=23186
17:48:59   recover t=180s lag=12638
17:49:19   recover t=200s lag=17174
17:49:39   recover t=220s lag=13370
17:50:00   recover t=240s lag=2582
17:50:20   recover t=260s lag=7020
17:50:40   recover t=280s lag=11696
17:51:00   recover t=300s lag=1438
17:51:01 RECOVERED to lag=1471 after 300s (≈5 min)
17:51:08 FAULT TEST COMPLETE
name fluxcg-announce consumers 3 pending 5607 last-delivered-id 1797353454502-0 entries-read 1118137 lag 4308 
```

## 片段 `ede8cbe47a37`（取回 2026-12-16 07:45，3 行）

```text
00:45:19   round1 sent=0 rss=MB cg=MB swap=MB oom_kill= restarts=1 avail=5197MB gate=—
00:45:20   round2 sent=0 rss=MB cg=MB swap=MB oom_kill= restarts=1 avail=5138MB gate=—
00:45:20 DRYRUN OK (2 rounds, no unbound)
```

## 片段 `f1c32bad25f3`（取回 2026-12-16 07:32，7 行）

```text
00:31:52 PRE rss=323MB cg=327MB max=1024MB oom_kill=0 restarts=1 redis=6/512MB avail=5698MB
00:31:56 FILL started 8 x 50rps target=1100000
00:32:13   +16s sent=5 rss=333MB cg=336MB swap=4MB oom_kill=0 restarts=1 redis=7MB avail=2545MB load=5.02 gate_peers=—
00:32:13 ★ FIRST SWAP at sent=5 rss=333MB cg=336MB
time	trk_rss_mb	trk_cg_mb	trk_swap_mb	trk_cg_max_mb	trk_oom_kill	redis_used_mb	redis_max_mb	redis_rejected	stream_lag	host_avail_mb	host_swap_mb	gate_last_peers
00:30:31	323	327	1	1024	0	6	512	8419	0	5712	756	
00:31:47	323	327	1	1024	0	6	512	8419	2	5688	756	
```

## 片段 `f96942743cec`（取回 2026-12-16 02:53，8 行）

```text
19:22:27 residue expired: tracker RSS=455MB
19:23:10 seeded exit=0 in 43s: 9859 users, 127273 torrents
19:23:15 FILL started (8 shards x 50rps = 400rps)
19:52:37 FILL done ok=700000 fail=0 in 1761s; tracker RSS=712MB redis=247MB
19:52:41 STEADY started (expect ~389 rps for 1200s)
2026-12-15T18:43:27.032000Z used_mb=251 need_mb=220 peers=481297
2026-12-15T18:44:27.000167Z used_mb=249 need_mb=231 peers=505299
2026-12-15T18:52:27.061030Z used_mb=249 need_mb=319 peers=697296
```

## 片段 `fdf60f23b2ec`（取回 2026-12-16 08:39，4 行）

```text
time	trk_rss_mb	trk_cg_mb	trk_swap_mb	trk_cg_max_mb	trk_oom_kill	redis_used_mb	redis_max_mb	redis_rejected	stream_lag	host_avail_mb	host_swap_mb	gate_last_peers
01:37:07	725	734	36	1024	0	229	512	8455	242	3553	1041	
01:38:04	739	749	36	1024	0	228	512	8456	105	3506	1035	
01:39:03	755	760	29	1024	0	231	512	8456	2391	4493	1021	
```

