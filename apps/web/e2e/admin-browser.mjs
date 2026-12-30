import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
export const run = process.argv[2] ?? "after";
if (!["before", "after"].includes(run)) throw Error("before | after");
export const base = new URL(process.env.E2E_BASE_URL ??
  `http://127.0.0.1:${run === "before" ? 3281 : 3282}`);
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw Error("local");
export const out = resolve(
  process.env.ADMIN_OUT ?? "../../_shots/hig-admin", run,
);
await mkdir(out, { recursive: true });
export const save = (key, data) => writeFile(resolve(out, key + ".json"),
  JSON.stringify(data, null, 2) + "\n");
const login = await fetch(new URL("/api/v1/auth/login", base), {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({
    username: process.env.E2E_USER ?? "root",
    password: process.env.E2E_PASSWORD ?? "password123",
  }),
}).then(r => r.json());
if (!login.data?.token) throw Error(`Local login: ${login.code}`);
export const panel = await fetch(new URL("/api/v1/admin/staffpanel", base),
  { headers: { authorization: `Bearer ${login.data.token}` } })
  .then(r => r.json()).then(r => r.data);
export const build = (await readFile(".next/BUILD_ID", "utf8")).trim();
export const browser = await chromium.launch({ channel: "msedge" });
export const writes = [];
export async function make(width, theme = "brand", locale = "zh-CN") {
  const page = await browser.newPage({
    viewport: { width, height: width < 768 ? 844 : 900 },
    hasTouch: width <= 768, reducedMotion: "reduce", serviceWorkers: "block",
  });
  page.setDefaultTimeout(9500);
  await page.context().addCookies([
    ["flux_token", login.data.token], ["flux.session", "1"],
    ["flux.locale", locale],
  ].map(([name, value]) => ({ name, value, url: base.origin })));
  await page.addInitScript(t => localStorage.setItem("flux-theme", t), theme);
  await page.route("**/*", r => {
    const u = new URL(r.request().url());
    if (u.origin !== base.origin) return r.abort();
    if (["GET", "HEAD"].includes(r.request().method())) return r.continue();
    writes.push(u.pathname);
    return r.fulfill({ status: 403, json: { code: 2003, message: "test" } });
  });
  return page;
}
export async function go(p, url) {
  await p.goto(new URL(url, base).href, { waitUntil: "domcontentloaded" });
  await p.locator(".ux-nav-group").first().waitFor({ state: "attached" });
  await p.waitForTimeout(280);
  await p.locator('.admin-panel-content [aria-busy=true]').first()
    .waitFor({ state: "hidden", timeout: 3500 }).catch(() => {});
}
export const shot = (loc, key) => loc.screenshot({
  path: resolve(out, key + ".png"), animations: "disabled",
});
