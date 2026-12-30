import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  login, pageFor, shot, check, build, browser, web, mode, out, names,
  cases, errors, roles, writes, closePage,
} from "./duty-browser.mjs";
async function visit(user, w) {
  const p = await pageFor(user, w),
    role = user.role;
  const ok = (test, pass, data) => check(role, w, test, pass, data);
  const allowed = (k) => user.perms.includes(k);
  const links = allowed("staff.panel")
    ? ["/admin"]
    : [
        ...(allowed("forums.manage") ? ["/admin/forums"] : []),
        ...(allowed("seed.stats.view") ? ["/admin?tool=seedstats"] : []),
      ];
  const hits = [];
  p.on("response", (r) => {
    const path = new URL(r.url()).pathname;
    if (path.includes("/api/v1/admin/") && r.status() >= 400)
      hits.push([path, r.status()]);
  });
  try {
    await p.goto(web + "/my", { waitUntil: "domcontentloaded" });
    await p
      .locator("button.usermenu__trigger")
      .first()
      .waitFor({ state: "attached" });
    const menu = w < 1024 ? ".navdrawer" : ".usermenu__links";
    await p
      .locator(
        w < 1024
          ? ".navdrawer-trigger:visible"
          : "button.usermenu__trigger:visible",
      )
      .first()
      .click();
    await p.locator(menu).first().waitFor();
    if (mode === "after" && links.length) {
      await p.locator(menu + ' a[href^="/admin"]').first().waitFor();
    }
    // Let profile and class reads settle before navigating away.
    await p.waitForLoadState("networkidle");
    const found = await p
      .locator(menu + ' a[href^="/admin"]:visible')
      .evaluateAll((a) => a.map((x) => x.getAttribute("href")));
    ok(
      "入口与实际授权一致",
      JSON.stringify(found.sort()) === JSON.stringify(links.sort()),
      { found, links },
    );
    if (role === "91" || role === "forum")
      await shot(p, `entry-${role}-${w}`);
    if (links.length) {
      if (found.includes(links[0]))
        await p.locator(`${menu} a[href="${links[0]}"]`).first().click();
      else await p.goto(web + links[0], { waitUntil: "domcontentloaded" });
      const body = p.locator(".admin-panel-content");
      if (mode === "after") {
        await body.locator(allowed("staff.panel") ? ".ux-admin-queues" :
          role === "seed" ? "table" : "button").first().waitFor();
      }
      await p.waitForTimeout(500);
      const text = await body.innerText();
      const visible = allowed("staff.panel")
        ? await body.locator(".ux-admin-queues").isVisible()
        : role === "seed"
          ? (await body.locator("table").count()) > 0
          : (await body.locator("button").count()) > 1;
      ok(
        "目标页可用且无错误反馈",
        visible &&
          !/加载失败|需要管理组|没有访问权限/.test(text) &&
          hits.length === 0,
        { hits },
      );
      if (role === "seed" || role === "91")
        await shot(p, `landing-${role}-${w}`);
    }
  } catch (e) {
    errors.push([
      role,
      w,
      new URL(p.url()).pathname,
      e.message.slice(0, 190),
    ]);
  } finally {
    await closePage(p);
  }
}
async function sample(user, w) {
  const p = await pageFor(user, w);
  try {
    for (const [path, link] of [
      ["/education", "/education?stage=2"],
      ["/education?stage=2", "/torrent/25"],
      ["/artists/1", "/torrent/25"],
      ["/collections/1", "/torrent/25"],
    ]) {
      const r = await p.goto(web + path, { waitUntil: "domcontentloaded" });
      await p.waitForTimeout(400);
      const n = await p.locator(`a[href="${link}"]:visible`).count();
      const info = await p.evaluate(() => ({
        title: document.querySelector("h1")?.innerText,
        overflow: document.documentElement.scrollWidth - innerWidth,
      }));
      check(user.role, w, path, r.ok() && n && !info.overflow, {
        ...info,
        link,
        n,
      });
      if (path === "/education") await shot(p, `education-${w}`);
    }
  } finally {
    await closePage(p);
  }
}
async function tool(user, key, w = 1366) {
  const p = await pageFor(user, w);
  const bad = [],
    reads = [];
  p.on("response", (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith("/api/v1/")) return;
    if (r.status() >= 400) bad.push([u.pathname, r.status()]);
    if (
      u.pathname.includes("/admin/") ||
      u.pathname.endsWith("/seed-stats")
    )
      reads.push(u.pathname);
  });
  try {
    await p.goto(web + "/admin?tool=" + key, {
      waitUntil: "domcontentloaded",
    });
    await p
      .locator(".ux-nav-group")
      .first()
      .waitFor({ state: "attached", timeout: 9000 });
    await p.waitForTimeout(680);
    await p
      .locator(".admin-panel-content [aria-busy=true]")
      .first()
      .waitFor({ state: "hidden", timeout: 3500 })
      .catch(() => {});
    const info = await p.evaluate(() => {
      const root = document.querySelector(".admin-panel-content");
      const text = root?.innerText.trim() ?? "";
      return {
        title: document.querySelector("h1")?.innerText,
        blank: !text || text === "…",
        missing: /工具不存在|没有访问权限/.test(text),
        failed: /加载失败|操作失败|请求失败|无权访问/.test(text),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      user.role,
      w,
      key,
      !bad.length &&
        !info.blank && !info.missing &&
        !info.failed &&
        !info.overflow &&
        !!info.title,
      { ...info, bad, reads },
    );
  } catch (e) {
    errors.push([user.role, key, e.message.slice(0, 99)]);
  } finally {
    await closePage(p);
  }
}
const allTools = process.argv[3] === "tools";
try {
  const users = [];
  for (const role of names)
    if (!allTools || /^9/.test(role)) users.push(await login(role));
  const jobs = allTools
    ? users.flatMap((u) => u.entries.map((key) => () => tool(u, key)))
    : users.flatMap((u) => [390, 1440].map((w) => () => visit(u, w)));
  if (!allTools)
    for (const w of [390, 1440]) jobs.push(() => sample(users[7], w));
  async function worker() {
    while (jobs.length) {
      await jobs.shift()();
      if (cases.length % 25 === 0) console.log("visited", cases.length);
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
} finally {
  await browser.close();
  const failed = cases.filter((c) => !c.pass);
  await writeFile(
    resolve(out, allTools ? "matrix.json" : "access.json"),
    JSON.stringify(
      { build, roles, cases, failed, writes, errors },
      null,
      2,
    ),
  );
  console.log(
    "cases", cases.length, "failed", failed.length,
    "errors",
    errors.slice(0, 3),
    "writes",
    writes,
  );
  if (mode === "after" && (failed.length || errors.length || writes.length))
    process.exitCode = 1;
}
