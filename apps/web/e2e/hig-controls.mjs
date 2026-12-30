/** 与 hig-pages.mjs 共用地址与账号；拦截保存请求，不写入列偏好。 */
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const run = process.argv[2] ?? "after";
const base = new URL(process.env.E2E_BASE_URL ?? "http://127.0.0.1:3266");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) {
  throw Error("local only");
}
if (!["before", "after"].includes(run)) throw Error("before | after");
const dir = resolve("../../_shots/hig", run);
await mkdir(dir, { recursive: true });
const auth = await fetch(new URL("/api/v1/auth/login", base), {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({
    username: process.env.E2E_USER ?? "root",
    password: process.env.E2E_PASSWORD ?? "password123",
  }),
}).then(r => r.json());
if (!auth.data?.token) throw Error(`Login failed: ${auth.code}`);
const browser = await chromium.launch({
  channel: process.env.E2E_CHANNEL ?? "msedge",
});
const records = [];
async function check(width) {
  const page = await browser.newPage({
    viewport: { width, height: 844 }, hasTouch: width < 768,
    reducedMotion: "reduce", serviceWorkers: "block",
  });
  page.setDefaultTimeout(15000);
  await page.context().addCookies([
    ["flux_token", auth.data.token], ["flux.session", "1"],
    ["flux.locale", "zh-CN"],
  ].map(([name, value]) => ({ name, value, url: base.origin })));
  await page.addInitScript(() => localStorage.setItem("flux-theme", "brand"));
  const open = async path => {
    await page.goto(new URL(path, base).href);
    await page.locator(".thmenu__trigger svg").first().waitFor({
      state: "attached",
    });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
  };
  await open("/torrents");
  const trigger = page.locator(".torrents-colset__btn");
  await trigger.focus();
  await page.keyboard.press("Enter");
  const save = page.locator(".torrents-colset__save");
  await save.waitFor({ state: "attached" });
  const columns = await save.evaluate(b => {
    const rect = b.getBoundingClientRect();
    const target = document.elementFromPoint(
      rect.left + rect.width / 2, rect.top + rect.height / 2,
    );
    const dialog = b.closest('[role="dialog"]');
    return {
      hit: b.contains(target), height: rect.height,
      left: dialog.getBoundingClientRect().left,
      focusInside: dialog.contains(document.activeElement),
      label: dialog.getAttribute("aria-label"),
    };
  });
  await page.screenshot({ path: resolve(dir, `columns-${width}.png`) });
  if (run === "after") {
    const cancel = page.locator(".torrents-colset__cancel");
    const close = page.getByRole("dialog").getByRole("button").first();
    const focused = el => el.evaluate(x => document.activeElement === x);
    await cancel.focus();
    await page.keyboard.press("Tab");
    const forward = await focused(close);
    await page.keyboard.press("Shift+Tab");
    columns.wraps = forward && await focused(cancel);
    const box = page.getByRole("dialog").locator("input:enabled").first();
    const initial = await box.isChecked();
    await box.click();
    const changed = initial !== await box.isChecked();
    await cancel.click();
    await save.waitFor({ state: "detached" });
    await trigger.focus();
    await page.keyboard.press("Enter");
    await save.waitFor();
    columns.discarded = changed && initial === await box.isChecked();
  }
  await page.keyboard.press("Escape");
  await save.waitFor({ state: "detached" });
  const restored = await trigger.evaluate(x => document.activeElement === x);
  if (run === "after") {
    // 拦截真实保存请求，返回模拟失败以验证不丢失编辑，不写入账号。
    let payload;
    await page.route("**/api/v1/me/list-prefs*", async route => {
      payload = route.request().postDataJSON();
      await route.fulfill({ status: 503, json: { code: "TEST_ONLY" } });
    });
    await trigger.click();
    const box = page.locator(".torrents-colset__item input").first();
    const originallyChecked = await box.isChecked();
    await box.click();
    const response = page.waitForResponse(r =>
      r.url().includes("/api/v1/me/list-prefs"));
    await save.click();
    await response;
    await page.locator(".torrents-colset__save:enabled").waitFor();
    columns.payloadMatches = payload?.key === "hidden_cols" &&
      payload.value.includes("cat") === originallyChecked;
    columns.retainsOnError = originallyChecked !== await box.isChecked();
    await page.keyboard.press("Escape");
  }
  await open("/mail?v=tickets");
  const mailVisible = await page.locator(".mail__nav[aria-current]")
    .evaluate(a => {
      const row = a.closest("nav").getBoundingClientRect();
      const rect = a.getBoundingClientRect();
      return rect.left >= row.left && rect.right <= row.right;
    });
  await page.screenshot({ path: resolve(dir, `tickets-${width}.png`) });
  const cdp = await page.context().newCDPSession(page);
  const filter = async (name, value) => {
    const features = [{ name, value }];
    await cdp.send("Emulation.setEmulatedMedia", { features });
    await page.waitForFunction(q => matchMedia(q).matches,
      `(${name}:${value})`);
    await page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))));
    return page.locator(".tide-header")
      .evaluate(el => getComputedStyle(el).backdropFilter);
  };
  const blur = await filter("prefers-reduced-transparency", "reduce");
  const highContrast = await filter("prefers-contrast", "more");
  records.push({ width, columns, restored, mailVisible, blur, highContrast });
  await page.close();
}
async function zoomCheck(width) {
  const page = await browser.newPage({
    viewport: { width, height: 844 }, hasTouch: true,
    reducedMotion: "reduce", serviceWorkers: "block",
  });
  await page.context().addCookies([
    ["flux_token", auth.data.token], ["flux.session", "1"],
    ["flux.locale", "zh-CN"],
  ].map(([name, value]) => ({ name, value, url: base.origin })));
  const zooms = [];
  for (const path of ["/", "/mail?v=tickets", "/help", "/torrents"]) {
    await page.goto(new URL(path, base).href);
    await page.locator(".thmenu__trigger svg").first().waitFor({
      state: "attached",
    });
    await page.evaluate(() => {
      document.documentElement.style.setProperty("font-size", "200%",
        "important");
    });
    await page.waitForTimeout(550);
    const state = await page.evaluate(() => {
      const root = document.documentElement;
      const tabs = [...document.querySelectorAll(".mobile-tabbar > a")];
      const stats = [...document.querySelectorAll(".mhome-hero__stats dd")];
      return {
        size: getComputedStyle(root).fontSize,
        overflow: root.scrollWidth - innerWidth,
        readableStats: stats.filter(x => x.clientWidth &&
          x.scrollWidth <= x.clientWidth).length,
        hits: tabs.filter(a => {
          const b = a.getBoundingClientRect();
          return b.left >= 0 && b.right <= innerWidth && b.width >= 44 &&
            b.height >= 44 && a.contains(document.elementFromPoint(
              b.x + b.width / 2, b.y + b.height / 2,
            ));
        }).length,
      };
    });
    zooms.push({ path, width, ...state });
    const name = path.slice(1).split("?")[0] || "home";
    await page.screenshot({
      path: resolve(dir, `zoom-${name}-${width}.png`),
    });
  }
  await page.close();
  return zooms;
}
try {
  await Promise.all([320, 390, 1440].map(check));
  console.log(records);
  await writeFile(resolve(dir, "controls.json"),
    JSON.stringify(records, null, 2));
  if (run === "after" && records.some(r => !r.columns.hit ||
    !r.columns.payloadMatches || !r.columns.retainsOnError ||
    !r.columns.wraps || !r.columns.discarded || r.columns.height < 44 ||
    r.columns.left < 0 ||
    !r.columns.focusInside || !r.columns.label || !r.restored ||
    !r.mailVisible || r.blur !== "none" || r.highContrast !== "none")) {
    process.exitCode = 1;
  }
  if (run === "after") {
    const zooms = (await Promise.all([320, 390].map(zoomCheck))).flat();
    await writeFile(resolve(dir, "zoom.json"), JSON.stringify(zooms, null, 2));
    console.table(zooms);
    if (zooms.some(r => r.size !== "32px" || r.hits !== 5 || r.overflow ||
      (r.path === "/" && r.readableStats !== 3))) {
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
