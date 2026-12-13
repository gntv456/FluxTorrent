// long_tick_first_run_guard 的自测：用合成样例验证守卫本身。
//   node scripts/long_tick_first_run_guard.selftest.mjs
// 任何一个样例的判定与期望不符 ⇒ exit 1。
//
// 每个样例都写**全部**长周期分支（tick6h / tick1d）：守卫把「找不到分支」
// 也判为失败（防调度被整段删掉），样例若缺分支测的就不是目标行为。
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const HERE = import.meta.dirname;
const GUARD = path.resolve(HERE, "long_tick_first_run_guard.mjs");
const dir = mkdtempSync(path.join(tmpdir(), "ltg-"));

const PRELUDE = `fn every(secs: u64) -> tokio::time::Interval { todo!() }
async fn run_all() {
    let mut tick = every(60);
    let mut tick10 = every(600);
    let mut tick30 = every(1800);
    let mut tick6h = every(6 * 3600);
    let mut tick1d = every(24 * 3600);
    let mut first_tick10 = true;
    let mut first_tick6h = true;
    let mut first_tick1d = true;
    loop {
        tokio::select! {`;
const TAIL = "\n        }\n    }\n}\n";

const OK_6H = `_ = tick6h.tick() => {
                tokio::spawn(async move { reconcile(&db).await; });
            },`;
const OK_1D = `_ = tick1d.tick() => {
                let delay = if first_tick1d {
                    first_tick1d = false;
                    std::time::Duration::from_secs(90)
                } else {
                    std::time::Duration::ZERO
                };
                tokio::spawn(async move { daily_jobs(&db).await; });
            },`;
const SHORT_SKIP = `_ = tick10.tick() => {
                if first_tick10 { first_tick10 = false; continue; }
                spawn_heavy(&db);
            },`;
const BAD = (t) => `_ = ${t}.tick() => {
                if first_${t} { first_${t} = false; continue; }
                work(&db).await;
            },`;
/** 分支体内先放一段干扰内容，再放跳过逻辑 */
const noisy = (noise) => `_ = tick1d.tick() => {
${noise}
                if first_tick1d {
                    first_tick1d = false;
                    continue;
                }
                daily_jobs(&db).await;
            },`;

const cases = [
  {
    name: "全部正常（含短周期跳首轮）",
    expect: 0,
    body: [SHORT_SKIP, OK_6H, OK_1D],
  },
  {
    name: "原 bug：tick1d 首轮跳过",
    expect: 1,
    body: [SHORT_SKIP, OK_6H, BAD("tick1d")],
  },
  {
    name: "tick6h 首轮跳过同样应报",
    expect: 1,
    body: [SHORT_SKIP, BAD("tick6h"), OK_1D],
  },
  {
    name: "两个长周期都跳：报 2 处",
    expect: 1,
    wantCount: 2,
    body: [BAD("tick6h"), BAD("tick1d")],
  },
  {
    name: "分支体内有含花括号的字符串",
    expect: 1,
    body: [OK_6H, noisy('                let s = "} not a brace {";')],
  },
  {
    name: "字符串含转义引号",
    expect: 1,
    body: [OK_6H, noisy('                let s = "escaped \\" then } brace";')],
  },
  {
    name: "生命周期 'static 不被当成未闭合字符字面量",
    expect: 1,
    body: [
      OK_6H,
      noisy(
        "                fn f(x: &'static str) -> &'static str { x }\n" +
          "                let c = '}';",
      ),
    ],
  },
];

let failed = 0;
try {
  for (const c of cases) {
    const f = path.join(dir, "run.rs");
    writeFileSync(f, PRELUDE + "\n" + c.body.join("\n") + TAIL);
    let code = 0;
    let stderr = "";
    try {
      execFileSync(process.execPath, [GUARD, f], { stdio: "pipe" });
    } catch (e) {
      code = e.status ?? 1;
      stderr = String(e.stderr);
    }
    const count = (stderr.match(/\[长周期 tick 首轮跳过\]/g) ?? [])
      .length;
    const okCase =
      code === c.expect &&
      (c.wantCount === undefined || count === c.wantCount);
    if (!okCase) failed++;
    console.log(
      `${okCase ? "PASS" : "FAIL"}  ${c.name}` +
        `（期望 exit ${c.expect}` +
        `${c.wantCount ? ` / ${c.wantCount} 处` : ""}` +
        `，实际 ${code} / ${count} 处）`,
    );
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failed) {
  console.error(`selftest: ${failed} 个样例不符`);
  process.exit(1);
}
console.log("long_tick_first_run_guard 自测通过");
