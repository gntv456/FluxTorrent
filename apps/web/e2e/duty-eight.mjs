/** Isolated role checks. Requires the duty lab with two boards and a
 * pending/paused pair. API reads are real; the browser blocks writes. */
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  web, browser, build, pageFor, closePage, login, writes, errors, roles,
} from "./duty-browser.mjs";
const dir = resolve("../../_shots/hig-eight/after");
await mkdir(dir, { recursive: true });
const selected = process.argv[3]?.split(",");
const jobs = [], rows = [];
const plans = {
  seed: ["保种员", "/admin?tool=seedstats", "保种统计"],
  up: ["发布员·职务", "/upload", "发布资源"],
  91: ["发布员·等级", "/admin", "种子管理", "torrents"],
  review: ["种审员", "/admin", "待审种子", "reviews"],
  board: ["分版主", "/forums", "资源交流"],
  93: ["总版主", "/admin", "论坛管理", "forums"],
  94: ["管理员", "/admin", "用户查询", "users"],
  98: ["维护开发者", "/admin", "运维", "ops"],
  99: ["站长", "/admin", "站点设定", "settings"],
};
const btn = (root, name) =>
  root.getByRole("button", { name, exact:true }).first();
async function visit(k, user, width) {
  const [role, path, action, key] = plans[k];
  const p = await pageFor(user, width);
  p.setDefaultTimeout(6500);
  const bad = [], steps = [], urls = [];
  const row = { k, role, width, steps, urls, bad, pass:false };
  const admin = p.locator(".admin-panel-content");
  const expect = (name, ok) => {
    steps.push({ name, pass:!!ok });
    if (!ok) throw Error(name);
  };
  p.on("response", r => {
    const url = new URL(r.url());
    if (url.pathname.startsWith("/api/") && r.status() >= 400)
      bad.push([url.pathname, r.status()]);
  });
  const settle = async () => {
    await p.waitForFunction(() => {
      const h = document.querySelector("h1")?.innerText.trim();
      return !!h && !h.includes("正在获取") &&
        !document.querySelector("main [aria-busy=true]");
    }, null, {timeout:5000}).catch(()=>{});
    await p.waitForLoadState("networkidle", { timeout:4500 }).catch(()=>{});
    const url = new URL(p.url());
    urls.push(url.pathname + url.search);
    const info = await p.evaluate(() => ({
      h1:document.querySelectorAll("h1").length,
      overflow:document.documentElement.scrollWidth - innerWidth,
      body:!!document.body.innerText.trim(),
    }));
    expect(url.pathname + " · 标题和布局",
      info.h1 === 1 && !info.overflow && info.body);
  };
  const snap = async name => p.screenshot({
    path:resolve(dir, `${k}-${width}-${name}.png`),
    mask:[p.locator(".up-tracker__url")], maskColor:"#8995a5",
  });
  const go = async url => {
    await p.goto(web + url, { waitUntil:"domcontentloaded" });
    await settle();
  };
  try {
    if (path.startsWith("/admin")) {
      await go("/my");
      const mobile = width < 1024;
      await p.locator(mobile ? ".navdrawer-trigger:visible" :
        "button.usermenu__trigger:visible").first().click();
      const menu = p.locator(mobile ? ".navdrawer" : ".usermenu__links");
      const link = menu.locator(`a[href="${path}"]:visible`).first();
      await link.waitFor();
      expect("账号菜单只有获准的管理入口",
        await menu.locator('a[href^="/admin"]:visible').count() === 1);
      await link.click();
      await p.waitForURL(web + path);
      await settle();
    } else await go(path);
    if (k === "seed") {
      expect("统计表和保种入口", await admin.locator("table").count()===2 &&
        await admin.locator('a[href="/preserve"]').isVisible());
      expect("未显示完整后台", !await admin.locator(".ux-admin-queues").count());
      await admin.locator('a[href="/preserve"]').click();
      await p.waitForURL(web+"/preserve");
      await settle();
      expect("进入保种区", (await p.locator("h1").innerText()).includes("保种区"));
      await p.goBack();
      await admin.locator('a[href="/my/torrentlist"]').click();
      await p.waitForURL(web+"/my/torrentlist");
      await settle();
      expect("自己的做种列表", (await p.locator("h1").innerText()).includes("我的种子"));
      await go("/admin/settings");
      expect("受限页面有返回首页出口", await admin.locator('a[href="/"]').count());
    } else if (k === "up") {
      expect("发布提示包含免审条件",
        (await p.locator(".pghd").innerText()).includes("免审"));
      await p.locator('.pghd a[href*="kind=uploads"]').click();
      await p.waitForURL("**/my/torrentlist?kind=uploads");
      await p.locator("main").getByText(/审核样例/).first().waitFor();
      await settle();
      expect("发布记录包含样例",
        (await p.locator("main").innerText()).includes("审核样例"));
      await snap("uploads");
      await p.locator('.pghd a[href="/upload"]').click();
      await p.waitForURL(web+"/upload");
      await p.locator('input[type="file"]').first().waitFor({state:"attached"});
      expect("返回发布表单", await p.locator('input[type="file"]').count());
      await go("/admin");
      expect("独立发布职务无完整后台", await p.locator(".ux-admin-denied").count());
    } else if (k === "board") {
      const assigned=p.locator('nav[aria-label="我管理的版块"] a');
      expect("仅显示负责的资源交流版", await assigned.count()===1 &&
        await assigned.first().getAttribute("href")==="/forums/2");
      await assigned.click();
      await p.waitForURL(web+"/forums/2");
      await settle();
      const pick=p.locator(".fh-topic__pick").first();
      await pick.check();
      expect("选中后出现批量操作", await btn(p,"锁定").isEnabled());
      await snap("picked");
      await pick.uncheck();
      expect("取消选择不执行批量动作", !(await pick.isChecked()));
      await p.locator('a.fh-topic__t').first().click();
      await p.waitForURL("**/forums/topic/*");
      await p.locator("h1").filter({hasText:"值班样例 2"})
        .waitFor({state:"attached"});
      await settle();
      expect("本版主题有管理操作", await btn(p,"置顶").isVisible());
      await go("/forums/3");
      expect("其他版块无批量工具", !await p.locator(".fh-topic__pick").count());
      await p.locator('a.fh-topic__t').first().click();
      await p.waitForURL("**/forums/topic/*");
      await p.locator("h1").filter({hasText:"值班样例 3"})
        .waitFor({state:"attached"});
      await settle();
      expect("其他版无管理操作", !await btn(p,"置顶").count());
      await go("/admin/forums");
      expect("无全站论坛配置", await admin.locator('a[href="/"]').count());
    } else {
      const shortcut = admin.locator(".ux-admin-shortcuts button").first();
      const queue = admin.locator(".ux-admin-queues button").first();
      const item=k==="review" ? queue : shortcut;
      expect("常用任务靠前："+action, (await item.innerText()).includes(action));
      await item.click();
      await p.waitForURL(u=>u.searchParams.get("tool")===key ||
        u.pathname==="/admin/"+key);
      const ready = {
        91: '[role="tab"]', 93: "table", 94: "#admin-users-filters",
        98: "text=版本信息", 99: "text=基础设定", review: ".ux-review-actions",
      };
      await admin.locator(ready[k]).first().waitFor({state:"attached"});
      await settle();
      const text=await admin.innerText();
      expect("落点可用", !!text.trim()&&!/加载失败|没有访问权限|操作失败/.test(text));
      await snap("task");
      if(k==="review") {
        const dialog=p.getByRole("dialog"),ask=p.getByRole("alertdialog");
        await btn(admin,"种子审核详情").click();
        await btn(dialog,"拒绝").waitFor();
        expect("真实待审详情",(await dialog.innerText()).includes("审核样例 0"));
        await btn(dialog,"拒绝").click();
        await ask.getByRole("textbox").fill("隔离测试：请补充说明");
        await btn(ask,"取消").click();
        expect("手填拒因后取消，回到队列",await btn(admin,"种子审核详情").isVisible());
        await btn(admin,"暂缓").first().click();
        await btn(admin,"看详情").click();
        await dialog.locator("h4").waitFor();
        expect("暂缓记录只能查看",!await btn(dialog,"通过").count());
        await p.keyboard.press("Escape");
        await go("/admin?tool=ads");
        expect("无权旧书签提供返回出口",await btn(admin,"返回后台").isVisible());
        await btn(admin,"返回后台").click();
        await queue.waitFor();
        expect("工作台排除无权工具",
          await admin.locator(".ux-admin-shortcuts button").count()===1);
      } else if(k==="91") {
        expect("发布员仅有两个种子页签",await admin.getByRole("tab").count()===2);
        await admin.getByRole("tab").last().click();
        expect("操作记录可选中",
          await admin.getByRole("tab").last()
            .getAttribute("aria-selected")==="true");
      } else if(k==="93") {
        expect("全站版块结构可见",text.includes("新手报到")&&text.includes("资源交流"));
        await go("/forums/3");
        expect("跨版管理工具可见",await p.locator(".fh-topic__pick").count());
      } else if(k==="94") {
        const filter=admin.locator('input[placeholder="UID"]');
        if(!await filter.isVisible())await btn(admin,"展开筛选").click();
        await filter.fill("1");
        await filter.press("Enter");
        await admin.locator('a[href="/admin/users/1"]').first().click();
        await p.waitForURL("**/admin/users/1");
        await settle();
        expect("查看用户详情",(await admin.innerText()).includes("root"));
      } else if(k==="98") {
        expect("版本与备份入口",text.includes("版本信息")&&text.includes("备份"));
      } else if(k==="99") {
        expect("配置分区可用",text.includes("基础设定")&&text.includes("25 分区"));
      }
      if(["93","98","99"].includes(k)){
        await p.goBack({waitUntil:"domcontentloaded"});
        if(k==="93")await p.goBack({waitUntil:"domcontentloaded"});
        await shortcut.waitFor();
        const second={93:"规则管理",98:"数据库状态",99:"权限配置"}[k];
        await btn(admin,second).click();
        await p.locator("h1").filter({hasText:second}).waitFor();
        await settle();
        expect("返回工作台再打开"+second,
          (await p.locator("h1").innerText()).includes(second));
      }
    }
    expect("无异常 API 响应",bad.length===0);
    row.pass=true;
  }catch(e){
    row.error=e.message.split("\n")[0].slice(0,100);
    row.location=new URL(p.url()).pathname;
    if(row.location!=="/upload")await snap("debug").catch(()=>{});
  }finally{
    await closePage(p);
    rows.push(row);
    console.log(k, width, row.pass, row.error??"", row.bad);
  }
}
for(const k of Object.keys(plans)){
  if(selected&&!selected.includes(k))continue;
  const user=await login(k);
  for(const width of [390,1440])jobs.push(()=>visit(k,user,width));
}
async function worker(){while(jobs.length)await jobs.shift()()}
try{await Promise.all([worker(),worker(),worker()])}finally{
  await browser.close();
  const failed=rows.filter(r=>!r.pass);
  const file=selected?"partial.json":"tasks.json";
  await writeFile(resolve(dir,file),JSON.stringify({
    build,roles,rows,writes,errors,failed,browser:browser.version(),
  },null,2));
  if(failed.length||writes.length||errors.length)process.exitCode=1;
}
