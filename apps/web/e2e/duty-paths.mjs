import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  login, pageFor, shot, check, build, browser, web, out, names,
  cases, errors, writes, closePage,
} from "./duty-browser.mjs";

async function member(user, w) {
  const p = await pageFor(user, w);
  const bad = [];
  const ok = (test, pass, info) => check(user.role, w, test, pass, info);
  p.on("response", r => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/") && r.status() >= 400)
      bad.push([u.pathname, r.status()]);
  });
  try {
    await p.goto(web + "/admin?tool=torrents", {waitUntil:"domcontentloaded"});
    const tabs = p.locator('.admin-panel-content [role="tab"]');
    await tabs.first().waitFor();
    const labels = await tabs.allTextContents();
    const allowed = k => user.perms.includes(k);
    const expect = 2 + Number(allowed("settings.manage")) +
      2 * Number(allowed("sparklog.view")) + Number(allowed("loginlogs.view"));
    ok("种子管理页签数量", labels.length === expect, {labels, expect});
    for (const tab of await tabs.all()) {
      const title = await tab.innerText();
      await tab.click();
      await p.waitForTimeout(380);
      const selected = await tab.getAttribute("aria-selected");
      ok(title, selected === "true" && !bad.length, {bad: bad.splice(0)});
    }
    if (["91", "99"].includes(user.role))
      await shot(p, `tabs-${user.role}-${w}`);
  } finally { console.log(user.role,w,cases.length); await closePage(p); }
}
async function detail(user, w) {
  const p = await pageFor(user, w);
  try {
    console.log("education",w);
    await p.goto(web + "/education",{waitUntil:"domcontentloaded"});
    console.log("stage",w);
    await p.locator('main a[href="/education?stage=2"]:visible').first()
      .click();
    await p.waitForURL("**/education?stage=2",{waitUntil:"domcontentloaded"});
    console.log("course",w);
    await p.locator('main a[href="/torrent/25"]:visible').first().click();
    await p.waitForURL("**/torrent/25",{waitUntil:"domcontentloaded"});
    console.log("detail",w);
    await p.locator("h1").filter({hasText:"Lesson 01"}).first().waitFor();
    console.log("back",w);
    await p.goBack({ waitUntil:"domcontentloaded" });
    const current = p.locator('main a[aria-current][href*="stage=2"]');
    await current.first().waitFor();
    console.log("restored",w);
    check(user.role,w,"学段 → 课程 → 后退",p.url().endsWith("?stage=2"));
  } finally { console.log(user.role,w,cases.length); await closePage(p); }
}
try {
  const jobs = [];
  for (const role of names.filter(r => /^9/.test(r))) {
    const user = await login(role);
    for (const w of [390,1440]) {
      jobs.push(() => member(user,w));
      if (role === "99") jobs.push(() => detail(user,w));
    }
  }
  async function worker() {
    while(jobs.length) await jobs.shift()().catch(e =>
      errors.push(e.message.slice(0,220)));
  }
  await Promise.all([worker(),worker()]);
} finally {
  await browser.close();
  const failed = cases.filter(c => !c.pass);
  await writeFile(resolve(out,"paths.json"),JSON.stringify({
    build,cases,failed,errors,writes,
  },null,2));
  console.log(cases.length,failed,errors,writes);
  if(failed.length || errors.length || writes.length)process.exitCode=1;
}
