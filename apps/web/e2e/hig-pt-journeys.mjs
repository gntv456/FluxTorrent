/** Local PT tasks. Intercept both bookmark and wishlist writes. */
import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { layout } from "./hig-pt-layout.mjs";
import { allUploads, navigate, typing } from "./hig-pt-flows.mjs";

const run = process.argv[2] ?? "after";
const base = new URL(process.env.E2E_BASE_URL ?? "http://127.0.0.1:3276");
if (!["before", "after"].includes(run) ||
    !["localhost", "127.0.0.1"].includes(base.hostname)) throw Error("local");
const out = resolve(process.env.PT_OUT ?? "../../_shots/hig-pt", run);
await mkdir(out, { recursive: true });
const login = await fetch(new URL("/api/v1/auth/login", base), {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({
    username: process.env.E2E_USER ?? "root",
    password: process.env.E2E_PASSWORD ?? "password123",
  }),
}).then(r => r.json());
if (!login.data?.token) throw Error(`Local login: ${login.code}`);
const browser = await chromium.launch({
  channel: process.env.E2E_CHANNEL ?? "msedge",
});
const checks = [], errors = [], pages = [], writes = [];
const check = (task, actual, expected) => {
  const pass = actual === expected;
  checks.push({ task, actual, expected, pass });
  console.log(pass ? "OK" : "FAIL", task, actual);
};
const shot = (el, name) => el.screenshot({
  path: resolve(out, name + ".png"), animations: "disabled",
});
const empty = "/torrents?search=NoResult42&promo=free&category_id=1&view=card";
const uploads = "/my/torrentlist?kind=uploads";
const favs = "/me/subscriptions?tab=bookmarks";
const pathOf = p => new URL(p.url()).pathname + new URL(p.url()).search;
async function open(width, locale = "zh-CN", theme = "brand") {
  const p = await browser.newPage({
    viewport: { width, height: 844 }, hasTouch: width <= 768,
    reducedMotion: "reduce", serviceWorkers: "block",
  });
  p.setDefaultTimeout(12000);
  p.on("pageerror", e => errors.push([width, pathOf(p), e.name]));
  await p.context().addCookies([
    ["flux_token", login.data.token], ["flux.session", "1"],
    ["flux.locale", locale],
  ].map(([name, value]) => ({ name, value, url: base.origin })));
  await p.addInitScript(t => localStorage.setItem("flux-theme", t), theme);
  await p.route("**/*", async r => {
    const req = r.request();
    if (new URL(req.url()).origin !== base.origin) return r.abort();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/download")) return r.abort();
    if (req.method() === "POST" && path === "/api/v1/requests") {
      errors.push("Unexpected request submission");
      return r.abort();
    }
    // Simulate a matching account locale, without changing the test user.
    if (locale === "en" && path === "/api/v1/me/settings" &&
        req.method() === "GET") {
      const response = await r.fetch();
      const json = await response.json();
      json.data.site_language = locale;
      return r.fulfill({ response, json });
    }
    if (["POST", "PUT", "DELETE"].includes(req.method()) &&
        /\/(bookmark|wishlist)$/.test(path)) {
      const on = req.postDataJSON()?.on;
      writes.push({ path, method: req.method(), on });
      const fail = writes.length === 3;
      return r.fulfill({ status: fail ? 500 : 200,
        json: { code: fail ? 1000 : 0, data: { bookmarked: on } } });
    }
    return ["GET", "HEAD"].includes(req.method()) ? r.continue() : r.abort();
  });
  return p;
}
async function go(p, path, sel) {
  await p.goto(new URL(path, base).href, { waitUntil: "domcontentloaded" });
  await p.locator(sel).first().waitFor();
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(350);
}
async function click(p, el, expected) {
  if (p.viewportSize().width < 768) await el.tap();
  else await el.click();
  await p.waitForURL(u => u.pathname + u.search === expected);
  await p.waitForLoadState("domcontentloaded");
}
const y = el => el.evaluate(x => Math.round(x.getBoundingClientRect().top));
async function tasks(w) {
  const p = await open(w);
  const m = w === 390;
  if (m) {
    await go(p, "/", ".mhome-hero");
    await shot(p.locator(".mhome-hero"), "home");
    check("首页个人区直达任务", await p.locator(".mhome-hero a").count(), 3);
  }
  await go(p, "/my", ".usercp-dashboard");
  const main = p.locator("#main-content");
  const pt = main.locator(".uc-pt, .uc-summary-card").first();
  await shot(pt, `activity-${w}`);
  const targets = [
    "/my/torrentlist", uploads, "/my/torrentlist?kind=completed",
    favs, "/myhr", "/contracts", "/account-health"];
  const reach = [];
  for (const url of targets) {
    const a = main.locator(`a[href="${url}"]:visible`).first();
    reach.push([url, await a.count() ? await y(a) : null]);
  }
  pages.push({ w, reach });
  check(`${w} 个人中心首屏直达`, reach.filter(([, top]) =>
    top != null && top < 740).length, targets.length);
  await p.locator(".usermenu__trigger").click();
  const leech = p.locator(".userstat").last();
  await leech.waitFor();
  const link = await leech.getAttribute("href");
  await click(p, leech, link);
  check(`${w} 在下载 → 下载列表`, await p.locator(
    'a[aria-current=page][href$="tab=leeching"]').count(), 1);
  await go(p, "/torrents", ".ux-facets-summary");
  const filter = p.locator(".ux-facets-summary");
  const free = p.locator('a[href="/torrents?promo=free"]:visible').first();
  let taps = 1;
  if (!await free.count()) { await filter.click(); taps++; }
  await click(p, free, "/torrents?promo=free");
  await filter.waitFor();
  check(`${w} 免费筛选点击数`, taps, 1);
  const toolsTop = await y(p.locator(".torrents-tools"));
  pages.push({ w, toolsTop });
  check(`${w} 免费筛选后工具栏在首屏`, toolsTop < 740, true);
  await go(p, empty, ".ux-empty__cta");
  const clear = p.locator(".ux-empty__cta");
  pages.push({ w, clearTop: await y(clear) });
  if (m) await shot(p.locator(".ux-empty"), "empty");
  await click(p, clear, await clear.getAttribute("href"));
  check(`${w} 清空条件并保持卡片视图`, pathOf(p), "/torrents?view=card");
  await go(p, uploads, ".pgstats");
  const list = p.locator("#main-content");
  const next = list.getByText("下一页", { exact: true });
  if (m) {
    const first = list.locator(".trow-card").first();
    await first.waitFor();
    const rows = await list.locator(".trow-card").count();
    const total = Number(await list.locator(".pgstats .v").first()
      .innerText());
    pages.push({ w, rows, total });
    await p.screenshot({ path: resolve(out, "uploads.png"),
      clip: { x: 0, y: 98, width: w, height: 474 } });
  }
  check(`${w} 发布列表可翻页`, await next.count(), 1);
  const edit = list.getByText("编辑", { exact: true }).first();
  check(`${w} 发布列表可直接编辑`, await edit.count() ?
    (await edit.getAttribute("href")).endsWith("?edit=1") : false, true);
  if (run === "after") {
    const name = m ? ".trow-card" : "tbody a";
    const item = list.locator(name).first();
    const old = await item.getAttribute("href");
    await click(p, next, uploads + "&page=2");
    await list.locator(".pgstats").waitFor();
    check(`${w} 翻页换记录`, await item.getAttribute("href") !== old, true);
    await p.goBack();
    await list.locator(".pgstats").waitFor();
    check(`${w} 后退恢复第一页`, await item.getAttribute("href"), old);
    await edit.click();
    const modal = p.getByRole("dialog", { name: /编辑/ });
    await modal.waitFor();
    check(`${w} 编辑弹窗`, await modal.isVisible(), true);
    await p.keyboard.press("Escape");
    await modal.waitFor({ state: "hidden" });
  }
  await go(p, "/torrent/40", m ? ".td-actionbar .js-td-more" : ".td-head");
  if (m) {
    const bar = p.locator(".td-actionbar");
    await shot(bar, "actions");
    const star = bar.locator("button").first();
    const initial = await star.getAttribute("aria-pressed");
    const toggle = async () => {
      await Promise.all([
        p.waitForResponse(r =>
          /\/(wishlist|bookmark)$/.test(new URL(r.url()).pathname) &&
          ["PUT", "POST"].includes(r.request().method())),
        star.tap(),
      ]);
      if (run === "after") {
        await bar.locator('button[aria-busy=false][aria-pressed]').waitFor();
      }
      return star.getAttribute("aria-pressed");
    };
    const on = await toggle();
    check("收藏接口", writes[0]?.path, "/api/v1/torrents/40/bookmark");
    check("收藏开关", on, String(initial !== "true"));
    if (run === "after") {
      check("再次点击恢复", await toggle(), initial);
      check("失败回滚", await toggle(), initial);
      check("请求开关与界面相符", writes.length === 3 && writes.every((r, i) =>
        r.method === "PUT" &&
        String(r.on) === (i === 1 ? initial : on)), true);
    }
  }
  check(`${w} 下载前直达客户端指南`, await p.locator(
    '.td-head a[href="/clients"]:visible').count(), 1);
  await p.close();
}
try {
  if (!process.env.PT_LAYOUT_ONLY) {
    const ctx = { open, go, check, pages, out, run };
    await Promise.all([tasks(390), tasks(1440), typing(ctx)]);
    if (run === "after") await Promise.all([navigate(ctx), allUploads(ctx)]);
  }
  if (run === "after") {
    check("跨尺寸布局异常", await layout({ open, go, out }), 0);
  }
  check("浏览器异常", errors.length, 0);
} finally {
  await writeFile(resolve(out, "results.json"), JSON.stringify({
    run, build: await readFile(".next/BUILD_ID", "utf8"),
    browser: browser.version(), checks, pages, writes, errors,
  }, null, 2));
  await browser.close();
}
if (run === "after" && checks.some(c => !c.pass)) process.exitCode = 1;
