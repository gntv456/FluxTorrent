import {
  browser,
  build,
  make,
  panel,
  go,
  save,
  writes,
  run,
  shot,
} from "./admin-browser.mjs";
const queries = {
  reviews: "审种",
  reports: "处理举报",
  appeals: "解封申诉",
  users: "查用户",
  perm: "分配权限",
  settings: "站点设置",
  "staff-inbox": "客服工单",
  "staff-alerts": "告警",
  roles: "任命职务",
  torrents: "查种子",
  resetpass: "忘记密码",
  userlogs: "改名记录",
  forums: "版主管理",
  hrpardon: "免除HR",
  freeleech: "全站免费",
  ops: "备份",
  ipcheck: "查重IP",
  applications: "入站审核",
};
const rows = [];
const names = {
  ops: "运维",
  freeleech: "免费 / 促销状态",
  "staff-inbox": "用户来信",
  "staff-alerts": "系统告警",
};
async function check(w) {
  const p = await make(w);
  try {
    await go(p, "/admin");
    if (w < 1024) await p.locator(".pghd [aria-expanded]").last().tap();
    const nav = p.locator("nav.ux-tool-nav:visible");
    const field = nav.locator("input");
    const terms = [
      ...panel.entries.map((e) => [e.tab_key, e.name, "name"]),
      ...panel.entries.map((e) => [e.tab_key, e.url, "path"]),
      ...Object.entries(queries).map(([k, v]) => [k, v, "task"]),
    ];
    for (const [key, term, type] of terms) {
      await field.fill(term);
      const items = await nav
        .locator(".ux-nav-item")
        .evaluateAll((a) =>
          a.map(
            (x) => x.querySelector("span:not([aria-hidden])").textContent,
          ),
        );
      const expected =
        names[key] ?? panel.entries.find((e) => e.tab_key === key).name;
      rows.push({
        w,
        key,
        term,
        type,
        expected,
        first: items[0],
        pass: items[0] === expected,
      });
      if (term === "审种") await shot(nav, `search-${w}`);
    }
  } finally {
    await p.close();
  }
}
try {
  await Promise.all([check(390), check(1440)]);
  const failed = rows.filter((r) => !r.pass);
  await save("find", { build, rows, failed, writes });
  console.log(rows.length, failed.length, [
    ...new Set(failed.filter((r) => r.type !== "path").map((r) => r.term)),
  ]);
  if (run === "after" && failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
