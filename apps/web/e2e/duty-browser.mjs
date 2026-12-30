import { chromium } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
const mode = process.argv[2] ?? "after";
if (!["before", "after"].includes(mode)) throw Error("before | after");
const out = resolve("../../_shots/hig-duty", mode);
await mkdir(out, { recursive: true });
const api = "http://127.0.0.1:18286",
  web = "http://127.0.0.1:3287";
const site = await fetch(api + "/api/v1/site-profile").then((r) =>
  r.json(),
);
if (site.data?.brand !== "TIDE · UX") throw Error("isolated site only");
const build = (await readFile(".next/BUILD_ID", "utf8")).trim();
const browser = await chromium.launch({ channel: "msedge" });
const names = ["1", "91", "92", "93", "94", "95", "98", "99",
  "forum", "seed", "liaison", "up", "post", "deny"];
const roles = [],
  cases = [],
  errors = [],
  writes = [];
const check = (role, width, test, pass, data = {}) =>
  cases.push({ role, width, test, pass: !!pass, ...data });
async function login(role) {
  const res = await fetch(api + "/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      username: "duty" + role,
      password: "password123",
    }),
  }).then((r) => r.json());
  const token = res.data?.token;
  if (!token) throw Error("Login " + role + ": " + res.code);
  const get = async (path) => {
    const r = await fetch(api + "/api/v1/" + path, {
      headers: { authorization: `Bearer ${token}` },
    });
    return { status: r.status, data: (await r.json()).data };
  };
  const [access, panel, forum, seed] = await Promise.all(
    ["me/perms", "admin/staffpanel", "admin/forums", "seed-stats"].map(get),
  );
  const perms = access.data.perms;
  const entries = panel.data?.entries.map((e) => e.tab_key) ?? [];
  roles.push({
    role,
    perms,
    entries,
    panel: panel.status,
    forums: forum.status,
    seedstats: seed.status,
  });
  return { role, token, perms, entries };
}
async function pageFor(user, width) {
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    hasTouch: width < 1024,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(12000);
  await page.context().addCookies(
    [
      ["flux_token", user.token],
      ["flux.session", "1"],
      ["flux.locale", "zh-CN"],
    ].map(([name, value]) => ({ name, value, url: web })),
  );
  page.on("pageerror", (e) =>
    errors.push([user.role, width, e.message.slice(0, 90)]),
  );
  // Use the RSC test upstream and its real response.
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== web || u.pathname.endsWith("/stream"))
      return r.abort();
    if (!["GET", "HEAD"].includes(r.request().method())) {
      writes.push(u.pathname);
      return r.abort();
    }
    if (!u.pathname.startsWith("/api/")) return r.continue();
    try {
      const response = await r.fetch({
        url: api + u.pathname + u.search,
        headers: {
          ...r.request().headers(),
          authorization: `Bearer ${user.token}`,
        },
      });
      await r.fulfill({ response });
    } catch (e) {
      if (!page.isClosed()) {
        errors.push([user.role, width, u.pathname,
          e.message.split("\n")[0].slice(0, 90)]);
        await r.abort().catch(() => {});
      }
    }
  });
  return page;
}
export async function closePage(page) {
  await page.waitForLoadState("networkidle",{timeout:2500}).catch(()=>{});
  await page.close();
}
const shot = (p, key) =>
  p.screenshot({
    path: resolve(out, key + ".png"),
    animations: "disabled",
  });
export {
  login, pageFor, shot, check, build, browser, web, mode, out, names,
  cases, errors, roles, writes,
};
