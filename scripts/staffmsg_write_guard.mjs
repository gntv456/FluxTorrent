#!/usr/bin/env node
// staffmessages 工单状态写口门禁（IA v2.1/v2.2，2026-12-22；加固 2026-12-27）。
//
// 背景：`answered`（0/1）与 `ticket_status`（四态）是同一件事的两个投影，
// 此前四处各写各的 CASE——审计 P1 抓过「只写 answered 不动 ticket_status，
// 已答复的单永远停在『新』被置顶」。IA v2.2 把 SQL 收进唯一写口
// `repo/staff_ticket.rs`（规则在 community_http/staff_write.rs 声明）：
// answered 按目标状态派生（>=2 ⇒ 1），
// 且只碰用户来信（permission IS NULL）——系统告警不进工单状态机。
//
// 规则：apps/api/src 与 apps/worker/src、apps/tracker/src 里任何对状态列的赋值
//   `SET answered …` / `SET ticket_status …` / `SET alert_state …`（0582 告警
//   独立状态；含大小写、跨行、无 WHERE 的 UPDATE、同一条 UPDATE 里多列的后续
//   赋值）只允许出现在白名单文件；其余拦。
// 不算违规（它们不描述工单状态）：
//   - `answered_by` / `answered_at` / `answer`（署名列；删号置空 user_del.rs）
//   - SELECT / WHERE / ORDER BY / CASE 表达式里的 `answered = 0` 等比较
//   - 注释里的文字与 `#[cfg(test)]` 测试块
//   - 迁移（migrations/ 是不可变账本，另由 migrations_frozen_guard 管）
//   - 测试文件（tests/、tests.rs、*_test.rs）
// 白名单**写死在本文件**，不读外部配置——防「改一下白名单就放行」。
//
// 用法：node scripts/staffmsg_write_guard.mjs              退出码 0 通过 / 1 违规
//       node scripts/staffmsg_write_guard.mjs --selftest   红/绿夹具自测
// 红测：在 staff_answer.rs 里加一行 `UPDATE staffmessages SET answered = 1`
//       必须被拦并报文件:行；无 WHERE 的写法同样拦。
import { readFileSync } from "node:fs";
import { globCompat as globSync } from "./lib/glob_compat.mjs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const ALLOW = new Set([
  // 唯一写口：SQL 只住 repo（FRAME §2）；规则与常量在 community_http/
  // staff_write.rs（那里没有 SQL，不需要进白名单）
  "apps/api/src/repo/staff_ticket.rs",
]);
const SCAN = [
  "apps/api/src/**/*.rs",
  "apps/worker/src/**/*.rs",
  "apps/tracker/src/**/*.rs",
];
// 测试文件不扫（tests/ 目录 / tests.rs / *_test.rs / *_tests.rs）
const TEST_FILE = /(^|\/)(tests?|__tests__)\/|(^|\/)tests?\.rs$|_tests?\.rs$/;

/** 抹掉 Rust 注释但保留换行（行号不变）；字符串字面量原样保留（SQL 住在里面）。 */
function stripComments(src) {
  let out = "";
  let i = 0;
  let mode = "code";
  const n = src.length;
  const blank = (ch) => (ch === "\n" ? "\n" : " ");
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (mode === "code") {
      if (c === "/" && d === "/") {
        out += "  ";
        i += 2;
        mode = "line";
        continue;
      }
      if (c === "/" && d === "*") {
        out += "  ";
        i += 2;
        mode = "block";
        continue;
      }
      if (c === '"') {
        out += c;
        i++;
        mode = "str";
        continue;
      }
      if (c === "'") {
        // Rust 字符字面量（'x' / '\n' / '"'）；生命周期 'a 不匹配，照常输出
        const len =
          src[i + 1] === "\\" && src[i + 3] === "'" && i + 3 < n
            ? 4
            : src[i + 1] !== "\n" && src[i + 1] !== "'" && src[i + 2] === "'"
              ? 3
              : 0;
        if (len) {
          out += src.slice(i, i + len);
          i += len;
          continue;
        }
      }
      out += c;
      i++;
      continue;
    }
    if (mode === "str") {
      if (c === "\\" && i + 1 < n) {
        out += c + d;
        i += 2;
        continue;
      }
      out += c;
      i++;
      if (c === '"') mode = "code";
      continue;
    }
    if (mode === "line") {
      out += blank(c);
      i++;
      if (c === "\n") mode = "code";
      continue;
    }
    // block comment（Rust 支持嵌套；这里按常见非嵌套处理即可，均置空）
    if (c === "*" && d === "/") {
      out += "  ";
      i += 2;
      mode = "code";
      continue;
    }
    out += blank(c);
    i++;
  }
  return out;
}

/** 从 `{` 起按花括号配对（跳过字符串），返回闭合后的位置。 */
function matchBrace(src, open) {
  let depth = 0;
  let inStr = false;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (ch === "\\") i++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return src.length;
}

/** 抹掉 `#[cfg(test)]` 块（含 `mod tests;` 声明），换行保留、行号不变。 */
function stripTestModules(src) {
  let out = "";
  let from = 0;
  for (;;) {
    const j = src.indexOf("#[cfg(test)]", from);
    if (j < 0) {
      out += src.slice(from);
      break;
    }
    out += src.slice(from, j);
    const curly = src.indexOf("{", j);
    const semi = src.indexOf(";", j);
    let end;
    if (curly >= 0 && (semi < 0 || curly < semi)) {
      end = matchBrace(src, curly);
    } else {
      end = semi >= 0 ? semi + 1 : src.length;
    }
    out += src.slice(j, end).replace(/[^\n]/g, " ");
    from = end;
  }
  return out;
}

/** 把 SET 子句按顶层逗号切开；忽略括号和 SQL 单引号字符串内的逗号。 */
function topLevelItems(clause) {
  const items = [];
  let depth = 0;
  let quote = false;
  let start = 0;
  for (let i = 0; i < clause.length; i++) {
    const ch = clause[i];
    if (quote) {
      if (ch === "'") {
        if (clause[i + 1] === "'") i++;
        else quote = false;
      }
      continue;
    }
    if (ch === "'") quote = true;
    else if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      items.push([start, clause.slice(start, i)]);
      start = i + 1;
    }
  }
  items.push([start, clause.slice(start)]);
  return items;
}

const ASSIGN_HEAD = /^"?(answered|ticket_status|alert_state)"?\s*=(?!=)/i;
// SET 子句结束于 WHERE / RETURNING / ON CONFLICT / `;` / Rust 字符串收尾引号。
// 没有 WHERE 的 UPDATE（全表更新）也必须在 `"` 处被切开检查——不能靠 WHERE 兜底。
const CLAUSE_END = /\b(?:where|returning|on\s+conflict)\b|;|"/i;

/** 扫描一段已去注释/去测试块的 Rust 源码，返回违规赋值 { line, col }。 */
export function scanSource(src) {
  const hits = [];
  const seen = new Set();
  const kw = /\bset\b/gi;
  let m;
  while ((m = kw.exec(src)) !== null) {
    const start = m.index + m[0].length;
    const rest = src.slice(start);
    const endM = CLAUSE_END.exec(rest);
    const clause = rest.slice(0, endM ? endM.index : rest.length);
    for (const [offset, raw] of topLevelItems(clause)) {
      // Rust 多行 SQL 的行尾续行符 `\` + 换行与空白都算前导噪声
      const item = raw.replace(/^[\s\\]+/, "");
      const lead = raw.length - item.length;
      const a = ASSIGN_HEAD.exec(item);
      if (!a) continue;
      const abs = start + offset + lead;
      const line = src.slice(0, abs).split("\n").length;
      const key = `${line}:${a[1].toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push({ line, col: a[1] });
    }
  }
  return hits;
}

function scanFile(rel) {
  const raw = readFileSync(path.join(ROOT, rel), "utf8");
  // 先去注释再去 cfg(test) 块：否则测试块注释里的花括号会把配对算歪
  return scanSource(stripTestModules(stripComments(raw)));
}

function selftest() {
  const cases = [
    {
      name: "单行 SET answered",
      src: 'sqlx::query("UPDATE staffmessages SET answered = 1 WHERE id = $1")',
      want: 1,
    },
    {
      name: "小写 set 也拦",
      src: 'sqlx::query("update staffmessages set answered = 1 where id = $1")',
      want: 1,
    },
    {
      name: "无 WHERE 的 UPDATE 也拦",
      src: 'sqlx::query("UPDATE staffmessages SET answered = 1")',
      want: 1,
    },
    {
      name: "跨行多列",
      src: 'sqlx::query("UPDATE staffmessages SET \\\n answered = 1, \\\n ticket_status = 2 \\\n WHERE id = $1")',
      want: 2,
    },
    {
      name: "SET 里 ticket_status 在前",
      src: '"UPDATE staffmessages SET ticket_status = $2, answered = CASE WHEN $2 >= 2 THEN 1 ELSE 0 END WHERE id = $1"',
      want: 2,
    },
    {
      name: "0582 alert_state 归档赋值也拦",
      src: '"UPDATE staffmessages SET alert_state = 1 WHERE id = ANY($1) AND permission IS NOT NULL AND alert_state = 0"',
      want: 1,
    },
    {
      name: "只读 / WHERE 比较 / 署名列不算",
      src: '"SELECT answered FROM staffmessages WHERE answered = 0 AND ticket_status = 2; UPDATE x SET answered_by = NULL WHERE id=$1; UPDATE x SET answer = $1 WHERE id=$2"',
      want: 0,
    },
    {
      name: "RHS CASE 内的比较不算赋值",
      src: '"UPDATE staffmessages SET ticket_status = CASE WHEN answered = 0 THEN 2 ELSE 3 END, priority = 1 WHERE id = $1"',
      want: 1,
    },
    {
      name: "注释里的 SET 不算",
      src: '// UPDATE staffmessages SET answered = 1 WHERE id = $1\n/* SET ticket_status = 2 */\nfn x() {}',
      want: 0,
    },
    {
      name: "cfg(test) 内的 SQL 不算",
      src: 'fn prod() {}\n#[cfg(test)]\nmod tests {\n  const SQL: &str = "UPDATE staffmessages SET answered = 1 WHERE id = $1";\n}',
      want: 0,
    },
  ];
  let bad = 0;
  for (const c of cases) {
    const got = scanSource(stripTestModules(stripComments(c.src)));
    const ok = got.length === c.want;
    console.log(
      `${ok ? "✓" : "✗"} ${c.name}（期望 ${c.want}，实际 ${got.length}）`,
    );
    if (!ok) bad++;
  }
  if (bad) process.exit(1);
  console.log(`staffmsg_write_guard --selftest: 通过（${cases.length} 例）`);
}

function main() {
  let files = [];
  for (const g of SCAN) {
    files = files.concat(
      globSync(g, { cwd: ROOT }).map((f) => f.replace(/\\/g, "/")),
    );
  }
  files = files
    .filter((f) => !f.includes("/migrations/") && !TEST_FILE.test(f))
    .sort();
  let bad = 0;
  let scanned = 0;
  for (const rel of files) {
    scanned++;
    if (ALLOW.has(rel)) continue;
    const hits = scanFile(rel);
    if (!hits.length) continue;
    bad += hits.length;
    for (const h of hits) {
      console.error(
        `staffmsg_write_guard: ${rel}:${h.line} 直接写 ${h.col}` +
          "（应走 repo/staff_ticket.rs）",
      );
    }
  }
  if (bad === 0) {
    console.log(
      `staffmsg_write_guard: 通过（扫描 ${scanned} 文件；唯一写口 ${[...ALLOW].join(", ")}）`,
    );
  }
  process.exit(bad === 0 ? 0 : 1);
}

if (process.argv.includes("--selftest")) {
  selftest();
} else {
  main();
}
