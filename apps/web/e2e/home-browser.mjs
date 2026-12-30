/** 在 apps/web 下分别启动 node e2e/home-fixture.mjs 和
 *  API_SERVER_URL=http://127.0.0.1:18631 next dev -H 127.0.0.1 -p 3361，
 *  再运行 node e2e/home-browser.mjs。只使用本机的测试账号和模拟接口。 */
import { chromium } from "@playwright/test";
import { interactions } from "./home-interactions.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const base = "http://127.0.0.1:3361";
const out = resolve("../../_shots/home-audit");
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.E2E_CHANNEL || "msedge",
});
const results = [];
const jobs = [
  [390],
  [1440],
  [320, "normal", "en", "brand-night", 2],
  [768, "normal", "ja"],
  [1024, "normal", "zh-TW", "brand-night"],
  [1440, "narrow", "en"],
  [320, "normal", "zh-CN", "shanhaijing-light"],
  [390, "hidden"],
  [1440, "hidden"],
  [390, "off"],
  [390, "none"],
  [390, "dead"],
  [1440, "empty"],
  [390, "failure"],
  [1440, "latestfail"],
  [390, "duplicate"],
  [1440, "restricted"],
  [390, "makeup"],
  [390, "history"],
  [1440, "covers"],
  [1440, "quiet"],
  [390, "moderator"],
  [1440, "staff"],
  [390, "risk"],
  [390, "ordered"],
];
const run = Date.now();
async function test(
  width,
  mode = "normal",
  lang = "zh-CN",
  theme = "brand",
  scale = 1,
) {
  const id = `${mode}-${width}-${lang}-${theme}`;
  const row = { id, errors: [], axe: [], missing: [] };
  results.push(row);
  const token = `${mode}.${run}.${id}`;
  const fixture = async (path) =>
    (
      await fetch(`http://127.0.0.1:18631/api/v1/${path}`, {
        headers: { authorization: `Bearer ${token}` },
      }).then((r) => r.json())
    ).data;
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
    hasTouch: width < 768,
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  try {
    await context.addCookies(
      [
        ["flux_token", token],
        ["flux.session", "1"],
        ["flux.locale", lang],
      ].map(([name, value]) => ({ name, value, url: base })),
    );
    await page.addInitScript(
      ([value, scenario]) => {
        if (scenario === "history") {
          for (const user of [91, 92])
            localStorage.setItem(
              `flux-recent-views:${user}`,
              JSON.stringify([
                { id: user, name: `Resource ${user}`, at: Date.now() },
              ]),
            );
        }
        localStorage.setItem("flux-theme", value);
        localStorage.setItem("flux-onboarding-skipped", "1");
      },
      [theme, mode],
    );
    page.on("pageerror", (e) => row.errors.push(e.message.slice(-2000)));
    page.on("console", (msg) => {
      if (
        msg.type() === "error" &&
        /hydration|cannot be a|hydrated/i.test(msg.text())
      )
        row.errors.push(msg.text().slice(-2200));
    });
    page.on("response", (response) => {
      if (response.status() === 404)
        row.missing.push(new URL(response.url()).pathname);
    });
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base || url.pathname.endsWith("/stream"))
        return route.abort();
      if (url.pathname === "/mock-0.svg")
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" ' +
            'width="4" height="6"><rect width="4" height="6"/></svg>',
        });
      if (url.pathname === "/mock-1.svg") return route.abort();
      return route.continue();
    });
    await page.goto(base, { waitUntil: "domcontentloaded", timeout: 90000 });
    const main = page.locator("main");
    if (mode === "restricted") {
      await main.locator('a[href="/my?tab=security"]').waitFor();
      assert.equal(await main.locator(".home-stack").count(), 0);
      return;
    }
    if (mode === "failure" || mode === "latestfail") {
      const retry = main.getByRole("button", { name: "重试", exact: true });
      await retry.waitFor();
      assert.equal(await main.locator(".ux-catguide").count(), 0);
      await fixture("fixture-recover");
      await retry.click();
      await main.locator(".poster-card").first().waitFor();
    }
    await main.locator(".home-stack").waitFor({ state: "attached" });
    await page.locator(".usermenu__trigger").first().waitFor();
    // SSR 的可见内容早于事件绑定。等待会员引导组件完成首次本地偏好读取。
    if (!["hidden", "none", "off"].includes(mode)) {
      await page.waitForFunction(() =>
        Boolean(localStorage.getItem("flux-onboarding:91")),
      );
    }
    if (width < 768 && !["hidden", "none", "off"].includes(mode)) {
      await main.locator(".mhome-strip:not(.ux-strip--desktop)").waitFor();
    }
    await page.addStyleTag({
      content: "nextjs-portal{display:none!important}",
    });
    if (scale !== 1)
      await page.addStyleTag({ content: "html{font-size:200%!important}" });
    await page.evaluate(() => document.fonts.ready);
    if (mode === "normal" && width === 1440) {
      await main.locator(".shoutbox__empty")
        .filter({ hasText: /还没有人/ }).waitFor();
      await main.locator(".funbox__empty:not([role])").waitFor();
    }
    if (scale !== 1) {
      const txt = await main.locator(".mhome-strip__txt").boundingBox();
      assert.ok(
        txt.width > width / 2,
        "Large text collapsed in attendance strip",
      );
    }
    const body = await main.innerText();
    assert.doesNotMatch(body, /undefined|NaN|\{magic\}/);
    const state = await fixture("fixture-state");
    assert.ok(state.gets.includes("home"), "not using isolated fixture");
    if (["hidden", "off", "none"].includes(mode)) {
      assert.ok(!state.gets.some((p) => p.startsWith("torrents?")));
      assert.equal(
        await main
          .locator(
            ".latest-resources, .ux-catguide, .mhome-strip, " +
              ".mhome-quick__item.is-live, .shoutbox",
          )
          .count(),
        0,
      );
      if (mode !== "off") {
        assert.equal(
          await main
            .locator(".home-news, .mhome-news-top, .mhome-hero, .ux-cockpit")
            .count(),
          0,
        );
      }
      if (mode === "none")
        assert.equal(
          await main.locator(".home-cell, .mhome-quick, .shj-hero__jade")
            .count(),
          0,
        );
      return;
    }
    if (["dead", "empty"].includes(mode)) {
      const latest = main.locator(".latest-resources");
      assert.equal(await main.locator(".ux-catguide").count(), 1);
      await latest
        .locator(
          mode === "dead"
            ? 'a[href="/torrents?alive=0"]'
            : 'a[href="/upload"]',
        )
        .waitFor();
      assert.equal(
        await latest.locator(".ux-catguide a").first().getAttribute("href"),
        `/torrents?category_id=2${mode === "dead" ? "&alive=0" : ""}`,
      );
      return;
    }
    assert.ok(
      state.gets.some(
        (url) => url.startsWith("torrents?") && url.includes("sort=created"),
      ),
    );
    await main.locator('.poster-card[href="/torrent/1"]').waitFor();
    assert.equal(await main.locator(".poster-card").count(), 12);
    assert.equal(await main.locator("h1").count(), 1);
    Object.assign(
      row,
      await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        theme: document.documentElement.dataset.theme,
        lang: document.documentElement.lang,
        clipped: [
          ...document.querySelectorAll(
            "main :is(button,dd,h2,a,.home-cell,.home-site-data__item)",
          ),
        ]
          .filter(
            (el) =>
              el.clientWidth &&
              el.scrollWidth > el.clientWidth + 2 &&
              !el.closest(".sr-only"),
          )
          .map((el) => `${el.className}:${el.scrollWidth - el.clientWidth}`)
          .slice(0, 10),
      })),
    );
    await page.screenshot({
      path: resolve(out, `${id}.png`),
      caret: "initial",
      fullPage: true,
    });
    assert.equal(row.overflow, 0);
    assert.equal(row.lang, lang);
    assert.equal(row.theme, theme);
    await interactions({ mode, width, page, main, row, fixture });
  } catch (e) {
    row.errors.push(String(e).slice(0, 420));
  } finally {
    console.log(row.errors.length ? "FAIL" : "OK", JSON.stringify(row));
    await context.close();
  }
}
async function worker() {
  while (jobs.length) await test(...jobs.shift());
}
try {
  await Promise.all([worker(), worker(), worker()]);
  await writeFile(
    resolve(out, "results.json"),
    JSON.stringify(results, null, 2),
  );
  if (
    results.some(
      (r) =>
        r.errors.length ||
        r.axe.length ||
        r.clipped?.length ||
        r.missing.length,
    )
  )
    process.exitCode = 1;
} finally {
  await browser.close();
}
