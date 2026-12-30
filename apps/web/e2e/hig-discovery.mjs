/** Local audit: run from apps/web with E2E_BASE_URL and ADMIN_OUT. */
import { AxeBuilder } from "@axe-core/playwright";
import { readFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import {
  browser,
  build,
  make,
  save,
  base,
  out,
  writes,
} from "./admin-browser.mjs";

const paths = Object.keys(
  JSON.parse(
    await readFile(".next/server/app-paths-manifest.json", "utf8"),
  ),
)
  .filter((k) => k.endsWith("/page") && !k.startsWith("/_"))
  .map((k) => k.slice(0, -5).replace(/\/\([^)]+\)/g, "") || "/")
  .sort();
const samples = {
  "/wiki/[[...slug]]": "/wiki",
  "/admin/[...slug]": "/admin/users",
  "/p/[slug]": "/p/help-01-join",
  "/torrent/[id]": "/torrent/40",
  "/artists/[id]": "/artists/10",
  "/works/[id]": "/works/n604f4a7fd3df5f48cf60dcf235433da8",
  "/forums/topic/[id]": "/forums/topic/357",
  "/networks/[id]": "/networks/92",
  "/subtitle-groups/[id]": "/subtitle-groups/50",
  "/subtitles/[id]": "/subtitles/708",
  ...JSON.parse(process.env.E2E_ROUTE_SAMPLES || "{}"),
};
const arcade = "/arcade/fishing/index.html";
const guest = new Set([
  "/login", "/forgot", "/apply", "/email-verify", "/register", "/reset",
  "/self-unban", "/setup", "/appeals", "/maintenance", "/offline",
  "/ban-log", "/rules", "/faq", "/help",
]);
const rules = [
  "button-name",
  "input-button-name",
  "link-name",
  "label",
  "select-name",
  "aria-input-field-name",
  "aria-toggle-field-name",
  "image-alt",
  "aria-command-name",
  "duplicate-id-aria",
  "nested-interactive",
];
const jobs = [390, 1440].flatMap((width) =>
  [...paths, arcade, "/missing-example"].map((key) => ({ width, key })),
);
const rows = [];
await mkdir(resolve(out, "review"), { recursive: true });
async function visit({ width, key }) {
  const url = samples[key] ?? key.replace("[id]", "1");
  const p = await make(width);
  const row = { width, key, url, errors: [], http: [] };
  p.on("pageerror", (e) => row.errors.push(e.name));
  p.on("response", (r) => {
    if (r.status() < 400) return;
    const path = new URL(r.url()).pathname;
    if (path.startsWith("/api/")) row.http.push([path, r.status()]);
  });
  try {
    if (new URL(url, base).origin !== base.origin) throw Error("Local only");
    if (guest.has(url))
      await p.context().clearCookies({ name: /flux_token|flux.session/ });
    const res = await p.goto(new URL(url, base).href, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    row.status = res?.status();
    if (
      [
        "/me",
        "/messages",
        "/notifications",
        "/staffbox",
        "/contactstaff",
        "/reports",
        "/farm",
        "/games/jgg",
        "/games/jgg/records",
        "/users/1/torrentlist",
        "/admin/users",
      ].includes(url)
    ) {
      await p.waitForURL((u) => u.pathname !== url, {
        waitUntil: "domcontentloaded",
      });
    }
    if (url !== arcade)
      await p
        .locator("h1")
        .first()
        .waitFor({ state: "attached", timeout: 5500 });
    await p.waitForTimeout(650);
    row.to = new URL(p.url()).pathname;
    row.destination = row.to + new URL(p.url()).search;
    Object.assign(
      row,
      await p.evaluate(() => {
        const main = document.querySelector("main") ?? document.body;
        const controls = [
          ...main.querySelectorAll(
            "a[href],button,summary,input,select,textarea,[role=button]",
          ),
        ].filter(
          (e) =>
            e.checkVisibility({ opacityProperty: true }) && !e.disabled,
        );
        return {
          controls: controls.length,
          heading: document.querySelector("h1")?.textContent?.trim(),
          failed: /加载失败|请求失败|页面出错|系统异常/.test(main.innerText),
          gated: /本站未开放|未启用此功能|无权访问/.test(main.innerText),
          h1: document.querySelectorAll("h1").length,
          missing: /页面不存在|page not found/i.test(main.innerText),
          skip:
            !!document.querySelector('a[href="#main-content"]') &&
            document.querySelectorAll("#main-content").length === 1,
          overflow: document.documentElement.scrollWidth - innerWidth,
          blank: !main.innerText.trim() && !main.querySelector("canvas"),
        };
      }),
    );
    const result = await new AxeBuilder({ page: p })
      .setLegacyMode(true)
      .options({
        runOnly: { type: "rule", values: rules },
        resultTypes: ["violations"],
      })
      .analyze();
    row.issues = result.violations.map((v) => ({
      rule: v.id,
      total: v.nodes.length,
      selectors: v.nodes.slice(0, 6).map((n) => n.target),
    }));
    if (row.issues.length)
      console.log(
        width,
        url,
        row.issues.map((i) => i.rule + ":" + i.total),
      );
    const name = key.slice(1).replace(/\W/g, "-") || "home";
    await p.screenshot({
      path: resolve(out, "review", `${name}-${width}.jpg`),
      quality: 65,
      caret: "initial",
      animations: "disabled",
      mask: [
        p.locator(
          ".up-tracker__url,input:not([type=button]),textarea," +
          "code,pre,[href^='mailto:']",
        ),
      ],
      maskColor: "#cbd5e1",
    });
  } catch (e) {
    row.errors.push(e.name);
    console.log(url, e.message.split("\n")[0].slice(0, 130));
  } finally {
    await p.close();
  }
  rows.push(row);
  if (rows.length % 30 === 0) console.log("visited", rows.length);
}
try {
  await Promise.all(
    Array.from({ length: 2 }, async () => {
      while (jobs.length) await visit(jobs.shift());
    }),
  );
  await save("discovery", {
    build,
    browser: browser.version(),
    rules,
    paths,
    writes,
    rows,
  });
  const failed = rows.filter(
    (r) =>
      r.errors.length ||
      r.issues?.length ||
      r.failed ||
      r.http.some(([, status]) => status >= 500) ||
      (r.to === "/login" && r.url !== "/login") ||
      (r.missing && r.url !== "/missing-example") ||
      r.blank ||
      r.overflow ||
      (r.key !== arcade && (!r.skip || r.h1 !== 1)) ||
      r.status >= 500,
  );
  console.log(
    "visits",
    rows.length,
    "review",
    failed.map((r) => [r.key, r.width]),
  );
  if (failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
