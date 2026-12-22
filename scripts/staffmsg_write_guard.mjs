#!/usr/bin/env node
// staffmessages 工单状态写口门禁（IA v2.2，2026-12-22）。
//
// 背景：`answered`（0/1）与 `ticket_status`（四态）是同一件事的两个投影，
// 此前四处各写各的 CASE——审计 P1 抓过「只写 answered 不动 ticket_status，
// 已答复的单永远停在『新』被置顶」。IA v2.2 把 SQL 收进唯一写口
// `repo/staff_ticket.rs`（规则在 community_http/staff_write.rs 声明）：
// answered 按目标状态派生（>=2 ⇒ 1），
// 且只碰用户来信（permission IS NULL）——系统告警不进工单状态机。
//
// 规则：apps/api/src 与 apps/worker/src 里任何对这两列的赋值
//   `SET answered …` / `SET ticket_status …`（含 `SET\n  answered = …`
//   跨行形态，以及同一条 UPDATE 里多列的后续 `ticket_status = …`）
//   只允许出现在白名单文件；其余一律拦。
// 不算违规（它们不描述工单状态）：
//   - `answered_by` / `answered_at`（删号置空 user_del.rs，是署名列）
//   - SELECT / WHERE / ORDER BY 里的 `s.answered`、`ticket_status = $1` 比较
//   - 迁移（migrations/ 是不可变账本，另由 migrations_frozen_guard 管）
//   - 测试（tests/ 下构造夹具）
// 白名单**写死在本文件**，不读外部配置——防「改一下白名单就放行」。
//
// 用法：node scripts/staffmsg_write_guard.mjs     退出码 0 通过 / 1 违规
// 红测：在 staff_answer.rs 里加一行 `UPDATE staffmessages SET answered = 1`
//       必须被拦并报文件:行。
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

// 一条 UPDATE 语句内对状态列的赋值。用「SET 之后、同一字符串字面量里」
// 近似：匹配 `SET` 后直到分号/语句结束之间的 `answered\s*=` /
// `ticket_status\s*=`。排除 `answered_by`/`answered_at`（署名列）。
// 跨行靠 [\s\S]*? 吃掉续行反斜杠与换行。
const SET_CLAUSE =
  /\bSET\b([\s\S]{0,600}?)\bWHERE\b/g;
const ASSIGN = /(?<![\w.])(answered|ticket_status)\s*=(?!=)/g;

function scanFile(rel) {
  const src = readFileSync(path.join(ROOT, rel), "utf8");
  const hits = [];
  // 只扫字符串字面量里的 SQL（Rust 续行 `\` 把一条 SQL 拆成多段字面量，
  // 这里按整文件文本扫，再回算行号）
  for (const m of src.matchAll(SET_CLAUSE)) {
    const clause = m[1];
    ASSIGN.lastIndex = 0;
    let a;
    while ((a = ASSIGN.exec(clause)) !== null) {
      // `answered = $1` 这种在 WHERE 之前、但在 SET 列表里才算；
      // CASE WHEN $3 IS NULL THEN answered 这种是读不是写——只认
      // `列 = ` 作为 SET 列表成员的形态（前面是 SET/逗号/行首）。
      const before = clause.slice(0, a.index).replace(/\s+/g, " ");
      const listHead = /(^|\bSET\b|,)\s*(\w+\s*=\s*[^,]*,\s*)*$/;
      const isListMember = listHead.test(before)
        || /(^|,)\s*$/.test(before)
        || /\bSET\s*$/.test(before);
      if (!isListMember) continue;
      const abs = m.index + m[0].indexOf(clause) + a.index;
      const line = src.slice(0, abs).split("\n").length;
      hits.push({ line, col: a[1] });
    }
  }
  return hits;
}

let files = [];
for (const g of SCAN) {
  files = files.concat(
    globSync(g, { cwd: ROOT }).map((f) => f.replace(/\\/g, "/")),
  );
}
files = files.filter(
  (f) => !f.includes("/migrations/") && !f.includes("/tests/"),
);

let bad = 0;
let scanned = 0;
for (const rel of files) {
  scanned++;
  if (ALLOW.has(rel)) continue;
  const hits = scanFile(rel);
  if (hits.length) {
    bad += hits.length;
    for (const h of hits) {
      console.error(
        `staffmsg_write_guard: ${rel}:${h.line} 直接写 ${h.col}` +
          "（应走 repo/staff_ticket.rs）",
      );
    }
  }
}
if (bad === 0) {
  console.log(
    `staffmsg_write_guard: 通过（扫描 ${scanned} 文件；唯一写口 ${[...ALLOW].join(", ")}）`,
  );
}
process.exit(bad === 0 ? 0 : 1);
