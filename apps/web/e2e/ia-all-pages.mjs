/** 全站页面级 IA smoke test。运行：node e2e/ia-all-pages.mjs */
import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const base = new URL(
  process.env.E2E_BASE_URL ?? "http://127.0.0.1:3266",
);
if (!["localhost", "127.0.0.1"].includes(base.hostname)) {
  throw Error("local only");
}
const out = resolve(process.env.IA_ALL_OUT ?? "../../_shots/ia/all-pages");
await mkdir(out, { recursive: true });

const manifestPath = resolve(".next/server/app-paths-manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const appRoutes = Object.keys(manifest)
  .filter((p) => p.endsWith("/page"))
  .map((p) => p.slice(0, -"/page".length))
  .filter((p) => p !== "/_not-found")
  .map((p) => p.replace(/^\/\((?:main|auth)\)\//, "/")
    .replace(/^\/\((?:main|auth)\)$/, "/"));

const toStatic = (route) => {
  if (route.includes("[")) return null;
  if (route === "/") return "/";
  return route.replace(/\/\(shell\)/g, "");
};
const seed = [...new Set(appRoutes.map(toStatic).filter(Boolean))];
// Legacy redirects and top-level operational pages are included.
const skip = new Set(["/maintenance", "/offline", "/setup"]);
const queue = seed.filter((p) => !skip.has(p));
const seen = new Set();
const results = [];
const errors = [];
const browser = await chromium.launch({
  channel: process.env.E2E_CHANNEL ?? "msedge",
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  serviceWorkers: "block",
  reducedMotion: "reduce",
});
const login = await fetch(new URL("/api/v1/auth/login", base), {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    username: process.env.E2E_USER ?? "root",
    password: process.env.E2E_PASSWORD ?? "password123",
  }),
}).then((r) => r.json());
if (!login.data?.token) throw Error(`Local login: ${login.code}`);
await context.addCookies([
  ["flux_token", login.data.token],
  ["flux.session", "1"],
  ["flux.locale", "zh-CN"],
].map(([name, value]) => ({ name, value, url: base.origin })));

const isInternal = (href) => href && href.startsWith("/")
  && !href.startsWith("//")
  && !href.startsWith("/api/")
  && !href.startsWith("/_next/");
const normalize = (href) => {
  try {
    const u = new URL(href, base);
    if (u.origin !== base.origin) return null;
    u.hash = "";
    // Keep query parameters because tabs and filters are IA.
    return u.pathname + (u.search || "");
  } catch { return null; }
};
const isUseful = (path) => {
  if (!path || path === "/logout") return false;
  if (path.startsWith("/api/") || path.startsWith("/_next/")) return false;
  if (
    /\.(?:png|jpg|jpeg|gif|svg|ico|css|js|woff2?|webp|avif|txt|xml)$/.test(path)
  ) {
    return false;
  }
  return true;
};
const addLinks = (links) => {
  for (const href of links) {
    const path = normalize(href);
    if (!isUseful(path) || seen.has(path) || queue.includes(path)) continue;
    // Keep one URL per path and query family.
    const key = path.split("?")[0];
    const existing = [...seen, ...queue].find((p) => p.split("?")[0] === key);
    if (
      existing
      && /\/\d+(?:\?|$)/.test(path)
      && /\/\d+(?:\?|$)/.test(existing)
    ) continue;
    queue.push(path);
  }
};

while (queue.length && results.length < 180) {
  const path = queue.shift();
  if (seen.has(path)) continue;
  seen.add(path);
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (e) => pageErrors.push(`${e.name}: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  const started = Date.now();
  let status = null;
  let finalPath = null;
  let gotoError = null;
  try {
    const response = await page.goto(new URL(path, base).href, {
      waitUntil: "domcontentloaded", timeout: 30000,
    });
    status = response?.status() ?? null;
    await page.waitForFunction(
      () => document.querySelectorAll("h1").length > 0 ||
        /页面不存在|page not found/i.test(document.body?.innerText ?? ""),
      { timeout: 5000 },
    ).catch(() => {});
    await page.waitForTimeout(700);
    finalPath = new URL(page.url()).pathname + new URL(page.url()).search;
    const data = await page.evaluate(() => ({
      h1Count: document.querySelectorAll("h1").length,
      h1: [...document.querySelectorAll("h1")]
        .map((x) => x.textContent?.trim()).filter(Boolean).slice(0, 3),
      title: document.title,
      links: [...document.querySelectorAll("a[href]")]
        .map((a) => a.getAttribute("href")).filter(Boolean).slice(0, 400),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      mainCount: document.querySelectorAll("main").length,
      blank: !document.body?.innerText?.trim(),
      notFound: /页面不存在|page not found/i.test(
        document.body?.innerText ?? "",
      ),
    }));
    addLinks(data.links);
    const optionalGuard = path === "/education" && data.notFound;
    const knownMissingEntity = path.startsWith("/users/") && data.notFound;
    const redirect = finalPath !== path;
    results.push({
      path, finalPath, status, title: data.title, h1Count: data.h1Count,
      h1: data.h1, mainCount: data.mainCount, blank: data.blank,
      overflow: data.overflow, linkCount: data.links.length, optionalGuard,
      redirect, notFound: data.notFound, knownMissingEntity,
      pageErrors,
      consoleErrors: consoleErrors.slice(0, 5),
      ms: Date.now() - started,
    });
    console.log(
      `${status ?? "ERR"} ${path} -> ${finalPath} `
        + `h1=${data.h1Count} overflow=${data.overflow}`,
    );
  } catch (e) {
    gotoError = `${e.name}: ${e.message}`;
    results.push({
      path, finalPath, status, gotoError, pageErrors, consoleErrors,
      ms: Date.now() - started,
    });
    console.log(`FAIL ${path} ${gotoError}`);
  }
  if (pageErrors.length || consoleErrors.length || gotoError) {
    errors.push({ path, pageErrors, consoleErrors, gotoError });
  }
  await page.close();
}

await writeFile(
  resolve(out, "results.json"),
  JSON.stringify({
    generatedAt: new Date().toISOString(), browser: browser.version(),
    seededRoutes: seed.length, visited: results.length,
    discovered: seen.size - seed.length, results, errors,
  }, null, 2) + "\n",
);
await browser.close();
const bad = results.filter((r) =>
  r.status && r.status >= 400 || r.gotoError || r.pageErrors?.length ||
  (r.notFound && !r.optionalGuard && !r.knownMissingEntity) ||
  (!r.redirect && r.blank) ||
  (!r.redirect && !r.optionalGuard && r.h1Count === 0) || r.overflow > 0,
);
console.log(
  `\nVisited ${results.length}; queue remaining ${queue.length}; `
    + `bad ${bad.length}; errors ${errors.length}`,
);
if (bad.length) process.exitCode = 1;

