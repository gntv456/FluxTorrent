#!/usr/bin/env node
/** 长周期 tick 的「首轮跳过」门禁（2026-12-12）。
 *
 *  背景：run.rs 的调度循环里，`tokio::time::interval` 的第一次 tick 是
 *  **立即**触发的。部分分支用 `if first_tickX { first_tickX = false; continue; }`
 *  把它跳掉，意图是「进程刚启动别立刻跑」。对 10 分钟 / 30 分钟的 tick 这无害
 *  （最多晚半小时补上）；但对周期 ≥ 6 小时的 tick 这是事故：
 *      跳掉立即的首 tick ⇒ 要等进程活满一个完整周期才跑第一轮
 *  worker 每次发版都重启，主站自 12-03 起没有一次活满 24h ⇒ tick1d 上的
 *  8 个日任务 **216 小时没运行**，job_status 停在 12-03 且**零报错**。
 *  连带 announce_seen 的日分区自 12-07 起一个没建，930 万行全落 default。
 *
 *  规则：周期 ≥ 6h 的 tick（every(N) 且 N ≥ 21600），其 select! 分支体内
 *  不允许出现「首轮跳过」。短周期 tick 不受限。
 *
 *  用法：node scripts/long_tick_first_run_guard.mjs [<run.rs 路径>]
 *        省略路径 = 查仓库里的 run.rs；给路径可用来验证守卫本身。
 *  exit 1 = 违规。无基线、无豁免。 */
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(ROOT, "apps/worker/src/jobs/run.rs");
const LONG_TICK_SECS = 6 * 3600;

const text = readFileSync(SRC, "utf-8");

// 1) 找长周期 tick 变量：let mut <name> = every(<secs>);
//    secs 允许是算术表达式（24 * 3600 / 6 * 3600），只认数字与 * 空格。
const longTicks = [];
for (const m of text.matchAll(
  /let\s+mut\s+(\w+)\s*=\s*every\(\s*([\d\s*]+?)\s*\)\s*;/g,
)) {
  const expr = m[2].trim();
  if (!/^[\d\s*]+$/.test(expr)) continue; // 含变量/函数的，判不了就不判
  const secs = expr.split("*").reduce((a, b) => a * Number(b), 1);
  if (secs >= LONG_TICK_SECS) longTicks.push(m[1]);
}
if (longTicks.length === 0) {
  console.error("long_tick_first_run_guard: 没找到任何长周期 tick（run.rs 结构变了？）");
  process.exit(1);
}

// 2) 逐个取该 tick 的 select! 分支体 `_ = <name>.tick() => { ... }`，
//    按花括号配平截到分支结束。**跳过字符串与字符字面量**：`"}"` 里的花括号
//    不参与配平，否则分支体会被提前截短、后面的跳过逻辑漏检（自测抓到过）。
//    不处理注释：run.rs 的注释里没有裸花括号配对错位的写法，且 `//` 无法与
//    字符串内的 `//`（如 URL）区分，贸然剥掉会引入新的误判。
function branchBody(name) {
  const startRe = new RegExp(`_\\s*=\\s*${name}\\.tick\\(\\)\\s*=>\\s*\\{`);
  const m = startRe.exec(text);
  if (!m) return null;
  let i = m.index + m[0].length;
  let depth = 1;
  while (i < text.length && depth > 0) {
    const ch = text[i];
    if (ch === '"') {
      // 双引号字符串：吃到未转义的闭引号（`\"` 是转义）
      i++;
      while (i < text.length && text[i] !== '"') {
        i += text[i] === "\\" ? 2 : 1;
      }
      i++;
      continue;
    }
    if (ch === "'") {
      // 字符/生命周期以 `'` 开头。生命周期（'static 等）没有闭引号，
      // 只在「'x'」或「'\n'」这种 2~4 字符内闭合时才当字面量跳过。
      const lit = /^'(?:\\.|[^'\\])'/.exec(text.slice(i, i + 5));
      if (lit) {
        i += lit[0].length;
        continue;
      }
    }
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    i++;
  }
  return text.slice(m.index + m[0].length, i - 1);
}

// 「首轮跳过」的形态：if first_tick… { first_tick… = false; continue; }
// 也认宏里常见的 `first_tickX = false; continue;` 直写。
const SKIP_RE =
  /if\s+first_tick\w*\s*\{[^}]*first_tick\w*\s*=\s*false\s*;\s*continue\s*;/s;

let bad = 0;
for (const name of longTicks) {
  const body = branchBody(name);
  if (body === null) {
    console.error(`long_tick_first_run_guard: 找不到 ${name}.tick() 的分支`);
    process.exit(1);
  }
  if (SKIP_RE.test(body)) {
    bad++;
    const line = text.slice(0, text.indexOf(body)).split("\n").length;
    console.error(
      `  [长周期 tick 首轮跳过] apps/worker/src/jobs/run.rs:${line}  ${name}`,
    );
    console.error(
      "     interval 的首 tick 立即触发；跳掉它之后要等进程活满一个周期才跑。\n" +
        "     worker 发版即重启，长周期任务会因此静默停摆（2026-12-12 主站 216h）。\n" +
        "     改法：首轮延迟几十秒后台补跑（见 tick1d 分支），不要 continue。",
    );
  }
}

if (bad > 0) {
  console.error(`long_tick_first_run_guard: ${bad} 处违规`);
  process.exit(1);
}
console.log(
  `long_tick_first_run_guard 通过（${longTicks.length} 个长周期 tick：` +
    `${longTicks.join(", ")}）`,
);
