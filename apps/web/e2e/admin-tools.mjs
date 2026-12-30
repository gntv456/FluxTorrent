import { browser, build, make, panel, go, save, writes, run }
  from "./admin-browser.mjs";
const entries = [...panel.entries, {
  tab_key: "userdetail", name: "用户详情", url: "/admin/users/1",
}];
const jobs = [390, 1440].flatMap(w => entries.map(e => [w, e]));
const rows = [];
function inspect() {
  const root = document.querySelector(".admin-panel-content");
  const vis = el => el.getClientRects().length;
  const controls = [...root.querySelectorAll(
    'button,select,summary,input:not([type=hidden]),textarea',
  )].filter(vis);
  const small = controls.filter(el => {
    if (el.matches('input:is([type=checkbox],[type=radio])') &&
      el.labels?.length) el = el.labels[0];
    const r = el.getBoundingClientRect();
    return Math.min(r.width, r.height) < (innerWidth < 768 ? 43.9 : 27.9);
  });
  const active = document.querySelector(".ux-nav-item[aria-current]");
  const b = active?.getBoundingClientRect();
  const txt = root.innerText.trim();
  return {
    title: document.querySelector("h1")?.innerText,
    current: active?.querySelector("span:not([aria-hidden])")?.textContent,
    inView: !!b && b.top >= 0 && b.bottom <= innerHeight &&
      active.contains(document.elementFromPoint(b.x + 12, b.y + b.height/2)),
    overflow: document.documentElement.scrollWidth - innerWidth,
    contentOverflow: Math.max(0, root.scrollWidth - root.clientWidth),
    blank: !txt || txt === "…" || txt.includes("暂无可用管理入口"),
    error: /加载失败|请求失败|无权访问|操作失败/.test(txt),
    controls: controls.length, small: small.length,
    samples: [...new Set(small.map(x => x.tagName + ":" +
      x.className.slice(0, 38) + ":" + x.offsetWidth + "x" + x.offsetHeight))]
      .slice(0, 4),
  };
}
async function visit(width, entry) {
  const p = await make(width);
  p.setDefaultNavigationTimeout(30000);
  const errors = [];
  const key = entry.tab_key;
  p.on("pageerror", e => errors.push(e.name));
  p.on("response", r => {
    if (r.status() >= 400 && r.url().includes("/api/v1/admin/")) {
      errors.push(r.status() + " " + new URL(r.url()).pathname);
    }
  });
  const row = { width, key, errors };
  try {
    await go(p, entry.url);
    await p.waitForTimeout(450);
    await p.waitForFunction(() => {
      const root = document.querySelector(".admin-panel-content");
      const text = root?.innerText.trim();
      return text && text !== "…" && !root.querySelector('[aria-busy=true]');
    }, null, { timeout: 8500 });
    if (width >= 1024) {
      await p.waitForFunction(() => {
        const item = document.querySelector(".ux-nav-item[aria-current]");
        if (!item) return false;
        const r = item.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + 12, r.y + r.height / 2);
        return item.contains(hit);
      }, null, { timeout: 4000 });
    }
    Object.assign(row, await p.evaluate(inspect));
    if (width === 390) {
      await p.locator('.pghd button[aria-expanded]').last().tap();
      await p.locator('[role=dialog] .ux-nav-item[aria-current]').first()
        .waitFor({timeout: 2000});
      await p.waitForTimeout(100);
      const mobile = await p.evaluate(() => {
        const el = document.querySelector(
          '[role=dialog] .ux-nav-item.is-active');
        const r = el.getBoundingClientRect();
        return {
          current: el.querySelector("span:not([aria-hidden])").textContent,
          inView: el.contains(document.elementFromPoint(r.x+12,r.y+r.height/2)),
          target: [r.width,r.height],
        };
      });
      Object.assign(row, mobile);
    }
  } catch (e) { errors.push(e.message.split("\n")[0].slice(0, 90)); }
  finally { await p.close(); }
  rows.push(row);
  if (rows.length % 20 === 0) console.log(rows.length, key, errors);
}
async function worker() {
  while (jobs.length) await visit(...jobs.shift());
}
try {
  await Promise.all(Array.from({ length: 2 }, worker));
  const failed = rows.filter(r => r.errors.length || r.blank || r.error ||
    r.overflow || r.contentOverflow || r.small ||
    !r.current || !r.title || !r.inView);
  await save("tools", { browser: browser.version(), build, writes,
    entries: entries.map(({info, ...e}) => e),
    rows: rows.sort((a,b) => a.width-b.width || a.key.localeCompare(b.key)),
    failed: failed.map(r => [r.width,r.key]),
  });
  console.log("rows",rows.length,"issues",failed.length,"writes",writes.length);
  if (run === "after" && failed.length) process.exitCode = 1;
} finally { await browser.close(); }
