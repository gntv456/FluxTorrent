/** 本地生产构建后：node e2e/hig-pages.mjs before|after
 *  只读：登录测试账号，不提交表单。截图只保留指定样本。 */
import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const run = process.argv[2] ?? "after";
const base = new URL(process.env.E2E_BASE_URL ?? "http://127.0.0.1:3266");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) {
  throw Error("local only");
}
if (!["before", "after"].includes(run)) throw Error("before | after");
const dir = resolve(process.env.HIG_OUT ?? "../../_shots/hig", run);
await mkdir(dir, { recursive: true });
const manifest = JSON.parse(await readFile(
  ".next/server/app-paths-manifest.json", "utf8",
));
const paths = Object.keys(manifest).filter(p =>
  p.endsWith("/page") && !p.includes("[") && p !== "/_not-found/page",
).map(p => p.replace(/\/\([^)]+\)/g, "").slice(0, -5) || "/").sort();
const guest = new Set([
  "/login", "/forgot", "/reset", "/register", "/email-verify",
  "/appeals", "/apply", "/self-unban", "/setup", "/maintenance", "/offline",
]);
const samples = [
  "/", "/torrents", "/forums", "/mail", "/upload", "/my", "/admin",
  "/login", "/bank", "/checkin", "/help", "/games", "/users/1",
  "/torrent/40", "/mail?v=notices", "/torrents?official=1",
];
const routes = [...new Set([...samples, ...paths])];
const redirects = {
  "/me": "/users/", "/messages": "/mail", "/notifications": "/mail",
  "/contactstaff": "/mail", "/staffbox": "/mail", "/reports": "/cheaterbox",
  "/farm": "/games/farm", "/games/jgg": "/games/mole",
  "/games/jgg/records": "/games/mole/records",
  "/admin/users": "/admin?tool=users",
  "/users/1/torrentlist": "/users/1?tab=seeding",
};
const auth = await fetch(new URL("/api/v1/auth/login", base), {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({
    username: process.env.E2E_USER ?? "root",
    password: process.env.E2E_PASSWORD ?? "password123",
  }),
}).then(r => r.json());
if (!auth.data?.token) throw Error(`Login failed: ${auth.code}`);

function measure() {
  const root = document.documentElement;
  const all = s => [...document.querySelectorAll(s)];
  const visible = s => all(s).filter(x => x.getClientRects().length);
  const size = s => visible(s).map(x => {
    const b = x.getBoundingClientRect();
    return [Math.round(b.width), Math.round(b.height)];
  });
  const title = document.querySelector(".pghd h1")?.textContent.trim();
  const crumb = document.querySelector(".pghd .pg-eyebrow")?.textContent;
  const toolbar = visible(".torrents-tools, .torrents-toolbar")[0];
  const header = visible(".tide-header")[0];
  const shell = visible(".mobile-tabbar")[0];
  return {
    theme: root.dataset.theme,
    overflow: root.scrollWidth - innerWidth,
    blank: !document.body.innerText.trim(),
    missing: /页面不存在|page not found/i.test(document.body.innerText),
    h1: all("h1").length,
    duplicate: !!title && !!crumb && crumb.split(" / ").at(-1) === title,
    headerOverflow: visible(".pghd").some(x => x.scrollWidth > x.clientWidth),
    toolbarHidden: toolbar ? toolbar.scrollWidth - toolbar.clientWidth : null,
    selects: size(".torrents-view-select"),
    mail: size(".mail__side .mail__nav"),
    tabbar: size(".mobile-tabbar a"),
    tabbarBackground: shell && getComputedStyle(shell).backgroundColor,
    headerBlur: header && getComputedStyle(header).backdropFilter,
    posters: visible("a.poster-card").length,
    unique: new Set(visible("a.poster-card").map(a => a.href)).size,
    titles: visible("a.poster-card .latest-info b")
      .filter(b => b.textContent.trim() === b.closest("a").title).length,
    ribbon: size(".poster-marquee-wrap[aria-hidden]"),
    names: visible("a.poster-card").filter(a => [...a.querySelectorAll("*")]
      .some(x => x.textContent.trim() && x.getClientRects().length &&
        getComputedStyle(x).opacity !== "0" &&
        x.checkVisibility({ opacityProperty: true }))).length,
    invalidPressedLinks: visible("a[aria-pressed]").length,
    clippedStreak: visible(".mhome-strip__txt > :is(b,i)")
      .filter(el => el.scrollWidth > el.clientWidth).length,
    cards: visible(".trow-card").length,
  };
}

const browser = await chromium.launch({
  channel: process.env.E2E_CHANNEL ?? "msedge",
});
const results = [];
const examples = new Map([
  ["wiki", "/wiki"], ["users", "/users/1"],
  ["users/torrentlist", "/users/1/torrentlist"],
  ["admin/users", "/admin/users/1"], ["admin", "/admin/users"],
  ["torrent", "/torrent/40"],
]);
for (const [key, path] of Object.entries(
  JSON.parse(process.env.E2E_ROUTE_SAMPLES || "{}"),
)) {
  if (new URL(path, base).origin !== base.origin) throw Error("local only");
  examples.set(key.split("/[")[0].slice(1), path);
}
const findDetails = new RegExp(
  "^/(artists|collections|networks|works|subtitles|forums|" +
  "subtitle-groups|forums/topic)/\\d+$",
);
const jobs = [
  [390, "brand", routes], [1440, "brand", routes],
  [320, "brand-night", samples], [1280, "brand-night", samples],
  [768, "brand", samples],
].flatMap(([width, theme, list]) => list.map(path => ({ width, theme, path })));

async function visit({ path, width, theme }) {
  const errors = [];
  const page = await browser.newPage({
    viewport: { width, height: width < 768 ? 844 : 900 },
    hasTouch: width <= 768, reducedMotion: "reduce", serviceWorkers: "block",
    colorScheme: theme === "brand" ? "light" : "dark",
  });
  page.on("pageerror", e => errors.push(e.message.slice(0, 180)));
  page.on("response", r => {
    const url = new URL(r.url());
    if (url.pathname.startsWith("/_next/static/") && r.status() >= 400) {
      errors.push(`${r.status()} ${url.pathname}`);
    }
  });
  const row = { path, width, theme, errors };
  try {
    await page.route("**/*", (r) => {
      const req = r.request();
      return new URL(req.url()).origin === base.origin &&
        ["GET", "HEAD"].includes(req.method())
        ? r.continue()
        : r.abort();
    });
    const cookies = [["flux.locale", "zh-CN"]];
    if (!guest.has(path)) {
      cookies.push(["flux_token", auth.data.token], ["flux.session", "1"]);
    }
    await page.context().addCookies(cookies.map(([name, value]) =>
      ({ name, value, url: base.origin })));
    await page.addInitScript(t => localStorage.setItem("flux-theme", t), theme);
    const res = await page.goto(new URL(path, base).href, {
      waitUntil: "domcontentloaded", timeout: 30000,
    });
    row.status = res?.status();
    if (redirects[path]) {
      await page.waitForURL(url =>
        (url.pathname + url.search).startsWith(redirects[path]), {
        timeout: 15000, waitUntil: "domcontentloaded",
      });
      await page.waitForFunction(() => document.body.innerText.trim() &&
        document.querySelectorAll("h1").length === 1,
      null, { timeout: 12000 });
    }
    await page.waitForFunction(() =>
      document.querySelector("h1") || document.body.innerText.length > 10,
    null, { timeout: 5000 }).catch(() => {});
    if (samples.includes(path)) {
      await page.waitForLoadState("load", { timeout: 8000 }).catch(() => {});
      await page.evaluate(() => document.fonts.ready);
    }
    if (path === "/torrents" && width < 768) {
      await page.locator(".trow-card").first().waitFor({ timeout: 10000 });
    }
    await page.waitForTimeout(samples.includes(path) ? 1350 : 450);
    row.destination = new URL(page.url()).pathname;
    if (redirects[path]) row.query = new URL(page.url()).search;
    row.ui = await page.evaluate(measure);
    if (width === 390 && run === "after") {
      const links = await page.locator("a[href]").evaluateAll(anchors =>
        anchors.filter(a => a.origin === location.origin).map(a => a.pathname));
      for (const link of links) {
        const key = findDetails.exec(link)?.[1] ??
          (/^\/p\/[^/]+$/.test(link) ? "p" : null);
        if (key && !examples.has(key)) examples.set(key, link);
      }
    }
    if (samples.includes(path) && width !== 768 && !process.env.HIG_NO_SHOTS) {
      const name = path.slice(1).replace(/\W/g, "-") || "home";
      await page.screenshot({
        path: resolve(dir, `${name}-${width}.png`), animations: "disabled",
      });
    }
  } catch (e) {
    errors.push(e.message.slice(0, 180));
  } finally {
    await page.close();
  }
  results.push(row);
  if (results.length % 25 === 0) console.log("Visited", results.length);
}

async function worker() {
  while (jobs.length) await visit(jobs.shift());
}
try {
  await Promise.all(Array.from({ length: 2 }, worker));
  const failed = results.filter(r => !r.status || r.status >= 400 ||
    r.errors.length || r.ui?.blank || r.ui?.overflow > 0 ||
    r.ui?.headerOverflow || (r.ui?.missing && r.path !== "/education") ||
    r.ui?.theme !== r.theme || (run === "after" && (
      r.ui.duplicate || r.ui.clippedStreak || r.ui.toolbarHidden > 0 ||
      (r.path === "/help" && r.ui.h1 !== 1) ||
      (r.width < 768 && [...r.ui.selects, ...r.ui.mail]
        .some(([w, h]) => w < 44 || h < 44)) ||
      (r.path === "/" && r.width >= 1024 && (!r.ui.posters ||
        r.ui.unique !== r.ui.posters || r.ui.titles !== r.ui.posters))
    )));
  const report = {
    browser: browser.version(), build: await readFile(".next/BUILD_ID", "utf8"),
    paths, samples, count: results.length, failed,
    results: results.sort((a, b) =>
      a.width - b.width || a.path.localeCompare(b.path)),
  };
  await writeFile(resolve(dir, "results.json"),
    JSON.stringify(report, null, 2));
  console.log("Static paths", paths.length, "visits", results.length,
    "failures", failed.map(r => [r.path, r.width, r.status, r.errors]));
  if (run === "after" && failed.length) process.exitCode = 1;
  if (run === "after") {
    const extra = results.length;
    const tested = new Set(samples);
    // 站内无链接时只验证路由和缺失数据页，不计为详情内容验证。
    const probes = [];
    for (const kind of ["artists", "collections", "works", "subtitles"]) {
      if (!examples.has(kind)) {
        const path = `/${kind}/1`;
        examples.set(kind, path);
        probes.push(path);
      }
    }
    // 版块页中才有帖子链接。每种动态模板只抽一个站内链接。
    for (const path of examples.values()) {
      if (tested.has(path)) continue;
      tested.add(path);
      for (const width of [390, 1440]) {
        await visit({ path, width, theme: "brand" });
      }
    }
    const details = results.slice(extra);
    await writeFile(resolve(dir, "details.json"), JSON.stringify({
      examples: Object.fromEntries(examples), probes, details,
    }, null, 2));
    const broken = details.filter(r => !r.status ||
      (r.status >= 400 && !(probes.includes(r.path) && r.status === 404)) ||
      (r.ui?.missing && !probes.includes(r.path)) ||
      r.errors.length || r.ui?.blank || r.ui?.overflow || r.ui?.headerOverflow);
    console.log("Extra visits", details.length, "failures", broken.length);
    if (broken.length) process.exitCode = 1;
  }
} finally {
  await browser.close();
}
