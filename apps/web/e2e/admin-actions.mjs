import {browser,build,go,make,save,shot,writes} from "./admin-browser.mjs";
const checks=[];
const errors=[];
const check=(name,ok)=>checks.push({name,pass:!!ok});
const ok=(r,data)=>r.fulfill({json:{code:0,message:"ok",data}});
const btn=(loc,name)=>loc.getByRole("button",{name,exact:true}).first();
async function decisions() {
  const p=await make(390);
  const admin=p.locator(".admin-panel-content");
  const ask=p.getByRole("alertdialog");
  const detail=p.getByRole("dialog");
  const row={id:40,name:"Demo",owner_id:2,size:4000000,
    created_at:"2026-12-25T12:00:00Z"};
  p.on("pageerror",e=>errors.push(e.name));
  await p.route("**/api/v1/admin/reviews?*",r=>ok(r,{
    items:[row],limit:50,offset:0,total:1,
  }));
  await p.route("**/api/v1/torrents/40/aggregate",r=>ok(r,{
    torrent:{...row,seeders:1,leechers:0},detail:{descr:""},files:[],
  }));
  await p.route("**/api/v1/admin/appeals",r=>ok(r,[{
    id:1,username:"Demo",kind:"ban",status:"open",body:"Demo",
    created_at:row.created_at,
  }]));
  try {
    await go(p,"/admin?tool=reviews");
    await btn(admin,"种子审核详情").click();
    await btn(detail,"拒绝").waitFor();
    check("审核详情加载",await detail.getByText("Demo",{exact:true}).count());
    await shot(detail,"review-390");
    await btn(detail,"拒绝").click();
    await btn(ask,"拒绝").click();
    await ask.getByRole("alert").waitFor();
    check("空拒因保留弹窗",await ask.isVisible());
    await ask.getByRole("textbox").fill("Demo");
    await btn(ask,"取消").click();
    check("取消拒绝回到原队列",await btn(admin,"种子审核详情").isVisible());
    await btn(admin,"本页全拒").click();
    await btn(ask,"取消").click();
    await admin.locator(".ux-review-actions").getByText("暂缓").click();
    await btn(ask,"取消").click();
    await btn(admin,"暂缓").click();
    await btn(admin,"看详情").click();
    await detail.locator("h4").waitFor();
    check("暂缓详情不可裁决",!await btn(detail,"通过").count());
    await p.keyboard.press("Escape");
    await go(p,"/admin?tool=appeals");
    await btn(admin,"通过").click();
    check("受理不自动解封",!await ask.getByRole("checkbox").isChecked());
    check("确认按钮为通过",await btn(ask,"通过").isVisible());
    await shot(ask,"appeal-390");
    await btn(ask,"取消").click();
    check("所有取消路径无提交",writes.length===0);
    await btn(admin,"驳回").click();
    await btn(ask,"驳回").click();
    await ask.getByRole("alert").waitFor();
    check("空申诉理由不提交",writes.length===0);
    await ask.getByRole("textbox").fill("Demo");
    await btn(ask,"驳回").click();
    await p.waitForTimeout(400);
    check("拦截失败保留批注",await ask.getByRole("textbox").inputValue()
      ==="Demo" && await ask.getByRole("alert").isVisible());
    check("仅拦截一次预期写请求",writes.length===1 &&
      writes[0]==="/api/v1/admin/appeals/handle");
    await btn(ask,"取消").click();
  } finally {await p.close();}
}
async function layout(width,lang,theme,scale) {
  const p=await make(width,theme,lang);
  p.on("pageerror",e=>errors.push(e.name));
  try {
    if(lang==="en") await p.route("**/api/v1/me/settings",async r=>{
      const response=await r.fetch();
      const json=await response.json();
      if(json.data) json.data.site_language="en";
      await r.fulfill({response,json});
    });
    for(const key of ["overview","reviews","perm","users","settings"]) {
      await go(p,"/admin?tool="+key);
      if(scale>1)await p.addStyleTag({
        content:"html{font-size:200%!important}",
      });
      await p.waitForTimeout(600);
      const main=p.locator(".admin-panel-content");
      const data=await main.evaluate(el=>({
        width:innerWidth,lang:document.documentElement.lang,
        theme:document.documentElement.dataset.theme,
        scale:parseFloat(
          getComputedStyle(document.documentElement).fontSize)/16,
        overflow:document.documentElement.scrollWidth-innerWidth,
        content:el.scrollWidth-el.clientWidth,
        header:document.querySelector(".pghd").scrollWidth-
          document.querySelector(".pghd").clientWidth,
        title:document.querySelector("h1").innerText,
      }));
      checks.push({name:key,...data,pass:data.lang.startsWith(lang) &&
        data.theme===theme && data.scale===scale && !data.overflow &&
        !data.content && !data.header});
      if(key==="overview") {
        const q=main.locator(".ux-admin-queues");
        await shot(q,"queues-"+width);
      }
    }
  } finally {await p.close();}
}
try {
  await decisions().catch(e=>errors.push(e.stack.slice(0,200)));
  await Promise.all([
    layout(320,"zh-CN","brand-night",1),layout(768,"en","brand",1),
    layout(1280,"en","brand-night",2),layout(390,"zh-CN","brand",2),
  ].map(p=>p.catch(e=>errors.push(e.message.slice(0,140)))));
  const failed=checks.filter(x=>!x.pass);
  await save("actions",{build,checks,writes,errors,failed});
  console.log(checks.length,failed,errors);
  if(errors.length||failed.length)process.exitCode=1;
} finally {await browser.close()}
