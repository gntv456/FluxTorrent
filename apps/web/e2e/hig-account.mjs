/** 本机账户页回归。仅 404 访问使用本地测试账号，不提交实际页面表单。 */
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const run = process.argv[2];
const base = new URL(process.env.E2E_BASE_URL);
if (!["localhost", "127.0.0.1"].includes(base.hostname) ||
  !["before", "after"].includes(run)) throw Error("local only: before|after");
const out = resolve("../../_shots/hig-account", run);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.E2E_CHANNEL ?? "msedge",
});
const rows = [];
const pages = ["login", "register", "forgot", "reset", "email-verify",
  "apply", "self-unban", "missing-example"];
const profiles = [
  [390, 844, "zh-CN", false, false],
  [1440, 900, "zh-CN", false, false],
  [320, 700, "en", true, false],
  [390, 844, "zh-CN", false, true],
  [768, 1024, "ja", true, false],
];
const jobs = profiles.flatMap(p => pages.map(name => [name, ...p]));
const auth = await fetch(new URL("/api/v1/auth/login", base), {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({
    username: process.env.E2E_USER ?? "root",
    password: process.env.E2E_PASSWORD ?? "password123",
  }),
}).then(r => r.json());
if (!auth.data?.token) throw Error(`Local login failed: ${auth.code}`);

function measure() {
  const els = s => [...document.querySelectorAll(s)]
    .filter(x => x.getClientRects().length);
  const rect = x => x.getBoundingClientRect();
  const fields = els(".bz-fields input");
  const card = els(".bz-login-card")[0];
  const action = els(".bz-submit")[0];
  const brand = els(".bz-login-intro-brand")[0];
  const tray = els(".bz-login-lang-row")[0];
  const links = els(".auth-card__links a, .bz-assist-desktop a," +
    " .bz-m-help a, .ui-empty__action a, .bz-login-card a[href='/forgot']");
  return {
    lang: document.documentElement.lang,
    theme: document.documentElement.dataset.theme,
    root: getComputedStyle(document.documentElement).fontSize,
    overflow: document.documentElement.scrollWidth - innerWidth,
    cardOverflow: card ? card.scrollWidth - card.clientWidth : 0,
    h1: els("h1").length,
    main: els("main").length,
    brandOverlap: !!(brand && tray && rect(brand).bottom > rect(tray).top &&
      rect(brand).top < rect(tray).bottom &&
      rect(brand).right > rect(tray).left),
    submitBottom: action && Math.round(rect(action).bottom),
    register: els("a[href='/register']").length,
    links: links.map(x => [x.getAttribute("href"), Math.round(rect(x).height)]),
    labels: fields.filter(el => [...el.labels].some(label =>
      [...label.querySelectorAll("span"), label].some(s =>
        s.textContent.trim() && rect(s).height >= 10 &&
        !s.querySelector("input") && getComputedStyle(s).clipPath === "none")
    )).length,
    fields: fields.length,
    controlOverflow: els("main button,main a, .bz-field, .bz-actions")
      .filter(x => rect(x).width > 1 && (rect(x).right > innerWidth + 1 ||
        rect(x).left < -1 || (x.clientWidth &&
          x.scrollWidth > x.clientWidth + 1)))
      .map(x => x.className),
    inputs: els("main input:not([type=checkbox]),main textarea")
      .map(x => [Math.round(rect(x).height), getComputedStyle(x).fontSize]),
  };
}

async function visit([name, width, height, lang, dark, large]) {
  const theme = dark ? "brand-night" : "brand";
  const id = `${name}-${width}${large ? "-large" : ""}`;
  const row = { id, errors: [] };
  const ctx = await browser.newContext({
    viewport: { width, height }, hasTouch: width <= 768,
    serviceWorkers: "block", colorScheme: dark ? "dark" : "light",
    reducedMotion: "reduce", locale: lang,
  });
  try {
    const cookies = [["flux.locale", lang]];
    const missing = name === "missing-example";
    if (missing) {
      cookies.push(["flux_token", auth.data.token], ["flux.session", "1"]);
    }
    await ctx.addCookies(cookies.map(([name, value]) =>
      ({ name, value, url: base.origin })));
    const page = await ctx.newPage();
    page.setDefaultTimeout(9000);
    page.on("pageerror", e => row.errors.push(e.message.slice(0, 120)));
    page.on("response", r => {
      const path = new URL(r.url()).pathname;
      if (path.startsWith("/_next/static/") && r.status() >= 400) {
        row.errors.push(`${r.status()} ${path}`);
      }
    });
    await page.addInitScript(t => localStorage.setItem("flux-theme", t), theme);
    const profile = !missing && page.waitForResponse(r =>
      new URL(r.url()).pathname === "/api/v1/site-profile");
    const res = await page.goto(new URL(`/${name}`, base).href);
    row.status = res?.status();
    row.path = new URL(page.url()).pathname;
    await page.locator(missing ? ".ui-empty" : ".bz-login-card").waitFor();
    if (name === "login") await page.locator("#login-username").waitFor();
    if (name === "register") await page.locator(".auth-card__desc").waitFor();
    if (profile) await (await profile).finished();
    if (name === "apply") {
      await page.locator(".bz-login-card [role=status]").waitFor({
        state: "hidden",
      });
    }
    if (large) await page.addStyleTag({
      content: "html {font-size: 200% !important}",
    });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(async () => {
      const bg = document.querySelector(".bz-login-page-bg");
      if (!bg) return;
      const image = new Image();
      image.src = getComputedStyle(bg).backgroundImage.slice(5, -2);
      await image.decode();
    });
    await page.evaluate(() => new Promise(done =>
      requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    Object.assign(row, await page.evaluate(measure));
    await page.screenshot({ path: `${out}/${id}.png`, fullPage: true });
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    row.violations = axe.violations.map(v => ({
      id: v.id, impact: v.impact, nodes: v.nodes.map(n => n.target),
    }));
    row.incomplete = axe.incomplete.map(v => v.id);
    if (name === "login") {
      await page.locator("#login-username").fill("TideDemo");
      await page.locator("#login-password").fill("example-only");
      await page.locator(".bz-totp-toggle").press("Enter");
      const field = page.locator("#login-totp");
      await field.waitFor();
      row.focused = await field.evaluate(el => document.activeElement === el);
      row.otp = await field.getAttribute("autocomplete");
      await field.fill("012345");
      const filled = await page.evaluate(measure);
      row.filledLabels = filled.labels;
      await page.screenshot({
        path: `${out}/${id}-filled.png`, fullPage: true,
      });
    }
    if (row.lang !== lang || row.theme !== theme ||
      row.path !== `/${name}` || row.status !== (missing ? 404 : 200) ||
      (large && row.root !== "32px")) row.errors.push("profile mismatch");
  } catch (error) {
    row.errors.push(error.message.slice(0, 220));
  } finally {
    await ctx.close();
    rows.push(row);
  }
}

try {
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (jobs.length) await visit(jobs.shift());
  }));
} finally {
  await browser.close();
}
rows.sort((a, b) => a.id.localeCompare(b.id));
const failed = rows.filter(r => r.errors.length || r.h1 !== 1 ||
  r.main !== 1 || r.overflow || r.cardOverflow || r.brandOverlap ||
  r.controlOverflow.length || r.violations.length ||
  r.links.some(([, h]) => h < 44) ||
  (r.path === "/login" && (r.register !== 1 || !r.focused ||
    r.otp !== "one-time-code" || r.filledLabels !== 3)));
await writeFile(`${out}/results.json`, JSON.stringify(rows, null, 2));
console.log({ run, visits: rows.length, failed: failed.map(r => r.id) });
if (run === "after" && failed.length) process.exitCode = 1;
