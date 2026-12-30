/** Run from apps/web with the seeded local data. No content is submitted. */
import { swatches } from "./hig-swatch.mjs";
import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const stage = process.argv[2] ?? "after";
const base = new URL(process.env.E2E_BASE_URL ?? "http://127.0.0.1:3273");
if (!["127.0.0.1", "localhost"].includes(base.hostname) ||
    !["before", "after"].includes(stage)) throw Error("local before|after");
const out = resolve(process.env.HIG_OUT ?? "../../_shots/hig-touch", stage);
await mkdir(out, { recursive: true });
const login = await fetch(new URL("/api/v1/auth/login", base), {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({
    username: process.env.E2E_USER ?? "root",
    password: process.env.E2E_PASSWORD ?? "password123",
  }),
}).then(r => r.json());
if (!login.data?.token) throw Error("Missing local session");
const browser = await chromium.launch({ channel: "msedge" });
const rows = [];
const jobs = [
  [320, "zh-CN", "brand-night", 1], [390, "zh-CN", "brand", 1],
  [768, "zh-CN", "brand", 1], [1440, "zh-CN", "brand-night", 1],
  [390, "en", "brand", 1], [320, "en", "brand-night", 2],
].flatMap(v => ["/forums/topic/357", "/forums/new", "/upload", "/shop", "/"]
  .map(path => [...v, path]));

async function visit([width, lang, theme, scale, path]) {
  const page = await browser.newPage({
    viewport: { width, height: width < 768 ? 844 : 960 },
    hasTouch: width < 1000, reducedMotion: "reduce", serviceWorkers: "block",
  });
  page.setDefaultTimeout(4500);
  const checks = {};
  const areas = {};
  const errors = [];
  const row = { path, width, lang, theme, scale, areas, checks, errors };
  rows.push(row);
  page.on("pageerror", e => errors.push(e.message.slice(0, 120)));
  await page.route("**/api/v1/**", route => {
    const req = route.request();
    if (req.method() === "GET") return route.continue();
    if (/shop\/buy|\/reply|\/shout|\/upload/.test(req.url())) {
      errors.push("Unexpected submission");
    }
    return route.abort();
  });
  const loc = s => page.locator(s);
  const center = el => el.evaluate(e =>
    e.scrollIntoView({ block: "center", behavior: "instant" }));
  async function inspect(name, el) {
    await el.first().waitFor({ state: "visible" });
    const items = await el.evaluateAll(nodes => nodes.map(n => {
      n.scrollIntoView({ block: "center", behavior: "instant" });
      const { x, y, width: w, height: h } = n.getBoundingClientRect();
      const hit = document.elementFromPoint(x + w / 2, y + h / 2);
      return {
        w: +w.toFixed(2), h: +h.toFixed(2),
        font: parseFloat(getComputedStyle(n).fontSize),
        inside: x >= -0.5 && x + w <= innerWidth + 0.5,
        hit: n.contains(hit),
      };
    }));
    areas[name] = items;
    const size = width < 1000 ? 44 : 28;
    checks[name] = items.length > 0 && items.every(i =>
      i.inside && i.hit && i.w >= size && i.h >= size);
  }
  async function shot(name, el) {
    if (lang !== "zh-CN" || width === 768) return;
    await center(el);
    await page.waitForTimeout(100);
    const box = await el.boundingBox();
    const x = Math.max(0, Math.floor(box.x));
    const y = Math.max(0, Math.floor(box.y));
    const clip = {
      x, y, width: Math.min(width - x, Math.ceil(box.width)),
      height: Math.min(page.viewportSize().height - y, Math.ceil(box.height)),
    };
    await page.screenshot({
      path: resolve(out, `${name}-${width}.png`), clip, animations: "disabled",
    });
  }
  try {
    await page.context().addCookies([
      ["flux_token", login.data.token], ["flux.session", "1"],
      ["flux.locale", lang],
    ].map(([name, value]) => ({ name, value, url: base.origin })));
    await page.addInitScript(t => localStorage.setItem("flux-theme", t), theme);
    await page.goto(new URL(path, base).href, { timeout: 25000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(750);
    if (scale > 1) await page.addStyleTag({
      content: "html{font-size:200%!important}",
    });
    checks.context = await page.evaluate(([theme, lang]) =>
      document.documentElement.dataset.theme === theme &&
      document.documentElement.lang.startsWith(lang.split("-")[0]),
    [theme, lang]);
    if (path === "/forums/new") {
      const tabs = loc(".tp-edcard__tab");
      const input = loc(".tp-edcard__area");
      await inspect("tabs", tabs);
      await input.fill("TIDE");
      await input.selectText();
      await loc(".tp-ed__bar > button").nth(1).click();
      await tabs.last().click();
      checks.preview = await loc(".tp-edcard__prev strong").innerText()
        .then(text => text === "TIDE").catch(() => false);
      await tabs.first().click();
      checks.preserved = await input.inputValue() === "**TIDE**";
      checks.selected = await tabs.first().getAttribute("aria-pressed")
        === "true";
      await loc(".tp-ed__emoji summary").click();
      const emoji = loc(".tp-ed__emoji-btn");
      await inspect("picker", emoji);
      await emoji.last().click();
      checks.insert = (await input.inputValue()).includes("🫡");
      await shot("new", loc(".tp-edcard"));
    } else if (path.startsWith("/forums")) {
      await inspect("post", loc(
        ".tp-headmenu__trigger,main article a[title],main article button",
      ));
      await loc("main button").filter({
        hasText: /快速回复|Quick reply/i,
      }).last().click();
      const bar = loc(".tp-ed__bar");
      const keys = bar.locator(":scope > button[title]");
      const input = loc("[role=dialog] textarea").first();
      await inspect("format", bar.locator(
        ":scope > button[title],summary",
      ));
      checks.names = await keys.evaluateAll(a => a.length >= 10 &&
        a.every(b => b.getAttribute("aria-label") === b.title));
      await input.fill("TIDE");
      await input.selectText();
      await keys.nth(5).click();
      await page.waitForTimeout(100);
      checks.code = await input.evaluate(t =>
        t.value.includes("```\nTIDE\n```") &&
        t.value.slice(t.selectionStart, t.selectionEnd) === "TIDE");
      await shot("reply", loc("[role=dialog]").first());
      await input.fill("");
      await keys.nth(8).click();
      await page.waitForTimeout(100);
      checks.mention = await input.evaluate(t =>
        t.value.startsWith("@") && t.selectionStart === 1 &&
        t.selectionEnd > 1 && document.activeElement === t);
      const trigger = bar.locator(".tp-ed__emoji summary");
      await trigger.click();
      const emoji = bar.locator(".tp-ed__emoji-btn");
      await inspect("emoji", emoji);
      await emoji.first().focus();
      await page.keyboard.press("Escape");
      checks.dismiss = await page.evaluate(() => {
        const b = document.querySelector(".tp-ed__emoji summary");
        return !!b && !b.parentElement.open && document.activeElement === b;
      });
    } else if (path === "/upload") {
      const input = loc("textarea[name=descr]");
      const tools = input.locator("..").locator("div").first();
      await inspect("tools", tools.locator(
        ":scope > button,:scope > select,summary",
      ));
      const palettes = tools.locator("details");
      for (const [i, name] of ["colors", "faces"].entries()) {
        const group = palettes.nth(i);
        const trigger = group.locator("summary");
        const buttons = group.locator("button");
        await input.fill("TIDE");
        await input.selectText();
        await trigger.click();
        await inspect(name, buttons);
        await shot(name, input.locator(".."));
        await buttons.first().focus();
        await page.keyboard.press("Escape");
        checks[`${name}Esc`] = await trigger.evaluate(el =>
          !el.parentElement.open && document.activeElement === el);
        if (await group.getAttribute("open") === null) await trigger.click();
        await buttons.last().click();
        await page.waitForTimeout(100);
        checks[`${name}Insert`] = await input.evaluate((t, i) =>
          t === document.activeElement && (i === 0
            ? /^\[color=.+\]TIDE\[\/color\]$/.test(t.value)
            : t.value === "🍺"), i);
        if (await group.getAttribute("open") !== null) await trigger.click();
        if (i === 0 && stage === "after") {
          const results = await swatches(buttons, trigger, input);
          row.palette = results;
          checks.palette = results.length === 16 && results.every(c =>
            c.inserted === c.color && c.ratio >= 4.5);
        }
      }
    } else if (path === "/shop") {
      const card = loc(".ui-cfm");
      const open = loc(".gcard:has([data-group=gift]) button:enabled").last();
      await open.focus();
      await page.keyboard.press("Enter");
      await card.evaluate(el =>
        Promise.all(el.getAnimations().map(a => a.finished)));
      await inspect("gift", card.locator("button,input"));
      const ok = card.locator(".ui-cfm__btn--neutral");
      const to = card.locator("input[type=text]").first();
      checks.empty = await ok.isDisabled();
      await to.fill("   ");
      checks.spaces = await ok.isDisabled();
      await to.fill("Example");
      checks.valid = await ok.isEnabled();
      const qty = card.locator("input[type=number]");
      await qty.fill("100");
      checks.short = await ok.isDisabled() &&
        await card.locator(".ui-cfm__actions").count() === 1;
      await shot("gift", card);
      await qty.fill("1");
      checks.restore = await ok.isEnabled();
      checks.dialogWidth = await card.evaluate(n =>
        n.scrollWidth <= n.clientWidth + 1);
      await page.keyboard.press("Escape");
      checks.return = await open.evaluate(el => document.activeElement === el);
    } else {
      row.caption = await loc(".mhome-news-top__badge:visible," +
        ".mhome-strip__gain:visible,.cp-trigger__hint:visible," +
        ".ux-chip:visible,.ux-cockpit__stat dd small:visible")
        .evaluateAll(xs => xs.map(x =>
          parseFloat(getComputedStyle(x).fontSize)));
      checks.caption = row.caption.every(f => f >= 12);
      const quick = loc("button.mhome-quick__item:visible");
      if (await quick.count()) await quick.click();
      const trigger = loc(".shoutbox__form:visible button").filter({
        hasText: "🙂",
      }).first();
      const input = loc(".shoutbox__form:visible input").first();
      await input.fill("T_X");
      await input.evaluate(el => el.setSelectionRange(1, 2));
      await trigger.click();
      const panel = trigger.locator("..").locator("div").first();
      await inspect("chat", panel.locator("button"));
      await shot("chat", panel);
      await panel.locator("button").first().click();
      checks.insert = await input.evaluate(el => el.value === "T😀X" &&
        document.activeElement === el);
      await trigger.click();
      await panel.locator("button").first().focus();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(100);
      checks.dismiss = await page.evaluate(() =>
        document.activeElement.matches(
          ".shoutbox__form [aria-expanded=false]"));
      if (width < 768) {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(100);
        checks.sheet = await loc(".bsheet-root").count() === 0 &&
          await quick.evaluate(el => document.activeElement === el);
      }
    }
    checks.width = await page.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth);
  } catch (e) {
    errors.push(e.message.slice(0, 220));
  } finally {
    await page.close();
  }
  console.log(path, width, lang, Object.keys(checks).filter(k => !checks[k]),
    errors);
}
try {
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (jobs.length) await visit(jobs.shift());
  }));
  const failed = rows.filter(r => r.errors.length ||
    Object.values(r.checks).includes(false));
  const report = {
    browser: browser.version(), build: await readFile(".next/BUILD_ID", "utf8"),
    failed: failed.length, rows,
  };
  await writeFile(resolve(out, "results.json"),
    JSON.stringify(report, null, 2));
  if (stage === "after" && failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
