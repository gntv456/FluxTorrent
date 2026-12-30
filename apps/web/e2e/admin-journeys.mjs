import { browser, build, make, panel, go, save, writes, run, shot }
  from "./admin-browser.mjs";
const results = [];
function check(name, actual, expected = true) {
  results.push({ name, actual, expected, pass: actual === expected });
  console.log(name, actual);
}
const tools = p => p.locator("nav.ux-tool-nav:visible");
const area = p => p.locator(".admin-panel-content");
const by = (loc, name) => loc.getByRole("button", { name }).first();
const wait = p => p.waitForTimeout(340);
const ok = (r, data) => r.fulfill({ json: { code: 0, data, message: "ok" } });
const fail = r => r.fulfill({status: 503,json:{code: 5000,message:"test"}});
const reviewCalls = [];
async function queue(p) {
  await p.route("**/api/v1/admin/overview", r => ok(r, {
    pending_reviews: 53, open_reports: 3, users: 500, torrents: 31,
  }));
  await p.route("**/api/v1/admin/reviews?*", r => {
    const q = new URL(r.request().url()).searchParams;
    const offset = Number(q.get("offset"));
    const total = q.get("status") === "4" ? 2 : 53;
    reviewCalls.push(offset);
    const items = Array.from({length:Math.min(50,total-offset)}, (_,i) => ({
      id: i + offset + 40, name: "Demo " + (i + 1 + offset),
      size: 123456789, created_at: "2026-12-22T12:00:00Z", owner_id: 2,
    }));
    return ok(r, { offset, total, limit: 50, items });
  });
}
async function desk(p) {
  await queue(p);
  let broken = true;
  await p.route("**/api/v1/admin/appeals",r => broken ? fail(r) : ok(r, []));
  await go(p, "/admin");
  const main = area(p);
  const nav = tools(p);
  const head = main.locator("h2").filter({ hasText: "待办队列" });
  await shot(head.locator(".."),"dashboard");
  check("待审总数",(await by(main,/待审种子/).innerText()).match(/\d+/)?.[0],"53");
  check("工作台客服入口",await main.locator('a[href="/mail?v=inbox"]').count(),1);
  check("工作台告警入口",await main.locator('a[href="/mail?v=alerts"]').count(),1);
  await by(main, /待处理申诉/).click();
  await wait(p);
  await shot(main,"appeals");
  check("申诉故障不显示空队列", !(await main.innerText()).includes("暂无申诉"));
  const retry = by(main,/重试/);
  check("申诉故障可重试", await retry.isVisible());
  broken = false;
  if (await retry.isVisible()) await retry.click();
  await wait(p);
  check("申诉恢复后显示真实空态",(await main.innerText()).includes("暂无申诉"));
  const input = nav.locator("input").first();
  await input.fill("种子审核");
  await input.press("Enter");
  await wait(p);
  check("搜索回车直达审核", p.url().endsWith("tool=reviews"));
  if (!p.url().endsWith("tool=reviews")) await by(nav,/种子审核/).click();
  await by(main,/下一页/).click();
  await main.getByText("Demo 51",{exact:true}).waitFor();
  await by(main,/上一页/).click();
  await wait(p);
  check("末页回上一页偏移",reviewCalls.at(-1),0);
  await by(main,/^暂缓$/).click();
  await wait(p);
  check("暂缓计数文案不混入待审",!(await main.innerText()).includes("待审 2 条"));
  check("暂缓时侧栏仍显示待审总数",(await nav.locator(".is-active").innerText())
    .includes("53"));
  await input.fill("用户查询");
  await by(nav,/用户查询/).click();
  await wait(p);
  await p.goBack({waitUntil:"domcontentloaded"});
  await wait(p);
  check("浏览器后退还原审核工具", p.url().endsWith("tool=reviews"));
  check("后退保留暂缓视图",await by(main,/恢复待审/).isVisible());
  await p.goForward({waitUntil:"domcontentloaded"});
  await wait(p);
  check("浏览器前进还原用户查询",p.url().endsWith("tool=users"));
}
async function mobile(p) {
  await go(p,"/admin?tool=perm");
  const toggle = p.locator('.pghd button[aria-expanded]').last();
  await toggle.tap();
  const drawer = p.locator('[role=dialog]');
  await drawer.locator("input").first().waitFor();
  await wait(p);
  await shot(drawer,"drawer");
  const field = drawer.locator("input").first();
  await field.fill("工单");
  check("工单可从后台检索",await drawer.locator(".ux-nav-item").count()>0);
  await field.fill("no-such-999");
  await wait(p);
  check("无匹配时提供清除",await by(drawer,/清除/).isVisible());
  await field.press("Escape");
  await wait(p);
  check("Esc 清除且保留抽屉",await drawer.isVisible() && !await field.inputValue());
  await p.setViewportSize({width:1280,height:880});
  await wait(p);
  check("宽屏自动收起抽屉",!await drawer.isVisible());
  check("解除页面锁定",await p.evaluate(()=>document.body.style.overflow!=="hidden"));
}
async function limited(p) {
  const hits = [];
  p.on("request",r=>{
    const u = new URL(r.url());
    const watch = /admin\/(reviews|appeals|stats|audit|deny-reasons|backups)$/;
    if (watch.test(u.pathname))
      hits.push(u.pathname);
  });
  await p.route("**/api/v1/admin/staffpanel", r => ok(r, {
    class_id: 95, role:"administrator", entries: panel.entries.filter(e=>
      ["overview","users","reports"].includes(e.tab_key)),
  }));
  await go(p,"/admin");
  const nav = tools(p);
  await nav.locator("input").first().fill("ops");
  await wait(p);
  check("受限菜单不补回运维面板",await nav.locator(".ux-nav-item").count(),0);
  check("受限总览只提供获准队列",!await by(area(p),/待审种子|申诉|作弊探测/).count());
  await go(p,"/admin?tool=reviews");
  check("不可用深链可以返回工作台",await by(area(p),/返回后台/).isVisible());
  check("不请求菜单未授权的队列与审计",hits.length,0);
}
try {
  for (const fn of [desk,mobile,limited]) {
    const p = await make(fn===mobile ? 390 : 1440);
    try { await fn(p); } catch(e) {
      console.log(e.stack.slice(0,420));check(fn.name+" 异常",false);
    } finally { await p.close(); }
  }
  await save("journeys",{build,browser:browser.version(),results,writes});
  if (run === "after" && results.some(r=>!r.pass)) process.exitCode=1;
} finally { await browser.close(); }
