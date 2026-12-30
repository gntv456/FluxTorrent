/** 本地验收：node e2e/ia-journeys.mjs before|after
 * 需测试栈（含电影分类、信箱和管理面板）。截图只截导航，不记录账号或正文。 */
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const run = process.argv[2] ?? "after";
if (!["before", "after"].includes(run)) throw Error("before | after");
const base = new URL(process.env.E2E_BASE_URL ?? "http://127.0.0.1:3266");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) {
  throw Error("local only");
}
const out = resolve(process.env.IA_OUT ?? `../../_shots/ia/${run}`);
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
const results = [];
const errors = [];
const check = (name, actual, expected) => {
  const pass = actual === expected;
  results.push({ name, actual, expected, pass });
  console.log(pass ? "OK" : "FAIL", name, actual);
};
const open = async (width, path) => {
  const page = await browser.newPage({
    viewport: { width, height: width < 700 ? 844 : 900 },
    hasTouch: width < 700, reducedMotion: "reduce", serviceWorkers: "block",
  });
  page.setDefaultTimeout(30000);
  page.on("pageerror", e => errors.push(e.name));
  await page.context().addCookies([
    ["flux_token", login.data.token], ["flux.session", "1"],
    ["flux.locale", "zh-CN"],
  ].map(([name, value]) => ({ name, value, url: base.origin })));
  await page.addInitScript(() => localStorage.setItem("flux-theme", "brand"));
  await page.goto(new URL(path, base).href, { waitUntil: "domcontentloaded" });
  await page.locator("button.usermenu__trigger").waitFor();
  return page;
};
const shot = (loc, name) => loc.screenshot({
  path: resolve(out, name + ".png"), animations: "disabled",
});
const settle = page => page.evaluate(() => new Promise(done =>
  requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function desktop() {
  const page = await open(1440, "/about");
  const category = await page
    .locator('.mainmenu a[href^="/torrents?category_id="]')
    .filter({ hasText: /^电影$/ }).first().getAttribute("href");
  const tasks = [
    ["通知", "/mail?v=notices", "notice"], ["私信", "/mail?v=pm"],
    ["联系管理组", "/mail?v=tickets"], ["我的收藏", "/me/subscriptions?tab=bookmarks"],
    ["我的种子", "/my/torrentlist"], ["修改密码", "/my?tab=security"],
    ["做种契约", "/contracts"], ["电影", category, "movies"],
    ["电影 官种", `${category}&official=1`], ["帮助中心", "/help"],
    ["签到", "/checkin"], ["获取 RSS", "/getrss"],
  ];
  for (const [q, expected, image] of tasks) {
    await page.keyboard.press("Control+k");
    const input = page.locator(".cp-input");
    await input.fill(q);
    await settle(page);
    if (image) await shot(page.locator(".cp-panel"), image);
    const selected = page.locator(".cp-opt.is-active");
    let actual = null;
    if (await selected.count()) {
      await page.keyboard.press("Enter");
      await page.waitForURL(url => url.pathname !== "/about");
      const url = new URL(page.url());
      actual = url.pathname + url.search;
      await page.goBack({ waitUntil: "domcontentloaded" });
      await page.waitForURL("**/about");
    } else await page.keyboard.press("Escape");
    check(`Ctrl+K → ${q}`, actual, expected);
  }
  await page.locator(".gsearch__btn").click();
  await page.locator(".gsearch__input").fill("ia-journey");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(850);
  check("收起内容搜索后不反弹", await page.locator(".gsearch__modal").count(), 0);
  await page.close();
}

async function mobile() {
  const page = await open(390, "/about");
  const drawer = page.locator(".navdrawer");
  const trigger = page.locator(".navdrawer-trigger");
  await trigger.tap();
  await drawer.waitFor();
  await settle(page);
  await shot(drawer.locator(".navdrawer__body"), "drawer");
  const more = drawer.locator('[aria-controls="navd-more"]');
  const collapsed = await more.getAttribute("aria-expanded") === "false";
  if (collapsed) await more.tap();
  await drawer.getByRole("button", { name: /帮助与支持/ }).tap();
  await drawer.locator('a[href="/help"]').tap();
  await page.waitForURL("**/help");
  check("手机从顶栏进入帮助中心的点击数", collapsed ? 4 : 3, 3);
  await page.close();
}

async function categorySwitch() {
  const page = await open(390, "/torrents");
  const drawer = page.locator(".navdrawer");
  const trigger = page.locator(".navdrawer-trigger");
  await trigger.tap();
  await drawer.waitFor();
  await settle(page);
  const movie = drawer.locator('a[href^="/torrents?category_id="]')
    .filter({ hasText: /^电影$/ }).first();
  const destination = await movie.getAttribute("href");
  let categoryFetched = false;
  await page.waitForLoadState("load");
  page.on("requestfinished", r => {
    if (r.url().includes("/torrents?category_id")) {
      categoryFetched = true;
    }
  });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  await movie.evaluate((a) =>
    a instanceof HTMLAnchorElement ? a.click() : null,
  );
  await page.waitForTimeout(6000);
  check(
    "手机选择电影分类",
    categoryFetched
      ? new URL(destination, base).search
      : new URL(page.url()).search,
    new URL(destination, base).search,
  );
  await page.close();
  const activePage = await open(390, destination);
  const activeTrigger = activePage.locator(".navdrawer-trigger");
  await activeTrigger.tap();
  const activeDrawer = activePage.locator(".navdrawer");
  await activeDrawer.waitFor();
  await settle(activePage);
  const activeMovie = activeDrawer.locator(
    'a[href^="/torrents?category_id="]',
  ).filter({ hasText: /^电影$/ }).first();
  check(
    "手机同路径切换分类后当前项",
    await activeMovie.getAttribute("aria-current"),
    "page",
  );
  check("手机横向溢出(px)", await activePage.evaluate(() =>
    document.documentElement.scrollWidth - innerWidth), 0);
  await activePage.close();
}

async function admin() {
  const page = await open(1440, "/admin");
  const input = page.getByRole("textbox", { name: "搜索管理工具" });
  await input.waitFor();
  await page.keyboard.press("Control+k");
  await settle(page);
  check(
    "后台快捷键只聚焦工具搜索",
    await input.evaluate(
      el => el === document.activeElement &&
        !document.querySelector(".cp-panel"),
    ),
    true,
  );
  await page.keyboard.press("Escape");
  await input.fill("站点配置");
  await settle(page);
  const nav = page.getByRole("navigation", { name: "管理功能导航" });
  await shot(nav, "admin");
  check("后台按子组找首页排版", await nav.locator(".ux-nav-item")
    .filter({ hasText: /首页排版/ }).count(), 1);
  await input.fill("站点配置 首页");
  await settle(page);
  check("后台组合检索首页排版", await nav.locator(".ux-nav-item")
    .filter({ hasText: /首页排版/ }).count(), 1);
  await page.close();
}

try {
  await categorySwitch();
  await desktop();
  await mobile();
  await admin();
  check("浏览器未捕获异常", errors.length, 0);
  await writeFile(resolve(out, "results.json"), JSON.stringify({
    run, browser: browser.version(), results,
  }, null, 2) + "\n");
  if (run === "after" && results.some(r => !r.pass)) process.exitCode = 1;
} finally {
  await browser.close();
}
