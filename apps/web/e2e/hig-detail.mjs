/** Local seed detail: capture the same journeys on both production builds. */
import { base, browser, build, make, run, save, shot, writes }
  from "./admin-browser.mjs";
const source = "/torrents?search=e2e&view=card";
const checks = [], metrics = [], errors = [];
const test = (task, actual, expected = true) => {
  const pass = actual === expected;
  checks.push({ task, actual, expected, pass });
  console.log(pass ? "OK" : "FAIL", task, actual);
};
const open = async (width, theme, lang) => {
  const p = await make(width, theme, lang);
  p.setDefaultTimeout(20000);
  p.on("pageerror", e => errors.push([width, e.name]));
  await p.route("**/api/v1/torrents/*/download*", r => r.abort());
  return p;
};
async function ready(p) {
  await p.locator(".td-page .js-td-more:visible").waitFor();
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(450);
}
async function visit(width) {
  const p = await open(width);
  const check = (name, ...a) => test(`${width} ${name}`, ...a);
  await p.goto(new URL(source, base).href, { waitUntil: "domcontentloaded" });
  await p.locator('a[href^="/torrent/40"]:visible')
    .filter({ hasText: "e2e-regression-seed" }).first().click();
  await ready(p);
  await shot(p, `detail-${width}`);
  const stats = await p.evaluate(() => {
    const pos = s => {
      const el = document.querySelector(s);
      if (!el?.getClientRects().length) return null;
      const { top, bottom } = el.getBoundingClientRect();
      return [Math.round(top), Math.round(bottom)];
    };
    return {
      width: innerWidth, height: innerHeight, action: pos(".td-actionbar"),
      size: pos(".td-specs b"), work: pos(".td-head__work"),
      curate: pos(".td-curate input"), intro: pos("#td-sec-descr"),
      files: pos("#td-files"), overflow: document.body.scrollWidth - innerWidth,
      crumbs: [...document.querySelectorAll(".td-crumbs a")].map(a =>
        [a.textContent, a.pathname + a.search]),
    };
  });
  metrics.push(stats);
  check("首屏能看到大小", stats.size[1] < (stats.action?.[0] ?? stats.height));
  check("作品入口可见", !!stats.work);
  check("页面无横溢", stats.overflow, 0);
  if (width < 768) {
    check("简介入口在固定栏上方", stats.intro[1] < stats.action[0]);
    check("策展按需显示", stats.curate, null);
    for (const [i, id] of ["td-sec-descr", "td-files", "td-sec-subtitles",
      "td-sec-comments"].entries()) {
      const btn = p.locator(".td-anchor button").nth(i);
      await btn.tap();
      await p.waitForTimeout(950);
      const data = await p.evaluate(id => {
        const el = document.getElementById(id);
        const r = el.querySelector("summary").getBoundingClientRect();
        const nav = document.querySelector(".td-anchor");
        const top = nav.getBoundingClientRect();
        const bar = document.querySelector(".td-actionbar");
        return { id, open: el.open, y: r.y, anchorEnd: top.bottom,
          visible: r.y >= top.bottom &&
            r.bottom <= bar.getBoundingClientRect().y,
          selected: document.querySelector(".td-anchor .is-on")?.textContent };
      }, id);
      metrics.push(data);
      check(`展开 ${id}`, data.open && data.visible);
      check(`定位 ${id}`, await btn.getAttribute("aria-current"), "true");
      if (i === 1) await shot(p, "files-mobile");
    }
  } else {
    const tabs = p.locator(".td-tabs [role=tab]");
    const missing = await tabs.evaluateAll(els => els.filter(e =>
      !document.getElementById(e.getAttribute("aria-controls"))).length);
    check("未关联面板数", missing, 0);
    await tabs.first().focus();
    await p.keyboard.press("ArrowRight");
    check("方向键切到字幕", await tabs.nth(1).getAttribute("aria-selected"),
      "true");
    await p.keyboard.press("End");
    check("End 到末项", await tabs.last().getAttribute("aria-selected"), "true");
    await p.keyboard.press("Home");
    check("Home 到文件", await tabs.first().getAttribute("aria-selected"),
      "true");
  }
  await p.locator(".td-crumbs a").first().click();
  await p.waitForURL(u => u.pathname === "/torrents");
  check("返回原筛选和视图", new URL(p.url()).search, source.slice(9));
  await p.goto(new URL("/torrent/40#td-files", base).href);
  await ready(p);
  if (width < 768) check("文件直链自动展开",
    await p.locator("#td-files").evaluate(x => x.open));
  await p.close();
}
try {
  for (const w of [390, 1440]) await visit(w);
  test("浏览器异常", errors.length, 0);
} finally {
  await save("results", { build, browser: browser.version(), run, checks,
    metrics, errors, writes });
  await browser.close();
}
if (run === "after" && checks.some(t => !t.pass)) process.exitCode = 1;
