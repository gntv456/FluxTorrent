import { browser, build, make, save, go, shot, panel, base, writes }
  from "./admin-browser.mjs";
const rows = [];
const errors = [];
const selectors = {
  settings: "nav button[aria-current]",
  userdetail: '[role=tab]', torrents: '[role=tab]',
  p2tools: '[role=tab]', content: '[role=tab]',
  jixiao: 'button[aria-pressed]', userlogs: 'button[aria-pressed]',
  opsbroadcast: 'button[aria-pressed]', promoops: 'button[aria-pressed]',
  reviews: 'button[aria-pressed]', freeleech: 'summary',
};
const paths = Object.fromEntries(panel.entries.map(e=>[e.tab_key,e.url]));
paths.userdetail = "/admin/users/1";
async function test(width) {
  const p = await make(width);
  p.on("pageerror", e => errors.push(e.name));
  try {
    for (const [key, selector] of Object.entries(selectors)) {
      try {
        await go(p, paths[key]);
        const root = p.locator(".admin-panel-content");
        const items = root.locator(selector);
        await items.first().waitFor();
        const count = await items.count();
        if (key === "settings") {
          const field = root.locator('input[placeholder]:visible').first();
          await field.fill("xyz-unmatched");
        }
        for (let i=0; i<count; i++) {
          const item = items.nth(i);
          const title = (await item.innerText()).trim().slice(0,38);
          await item.click();
          await p.waitForTimeout(290);
          const selected = await item.evaluate(b => b.matches(
            '[aria-current=true],[aria-selected=true],[aria-pressed=true]',
          ) || !!b.parentElement.open);
          const state = await root.evaluate(el=>({
            overflow: document.documentElement.scrollWidth - innerWidth,
            contentOverflow: el.scrollWidth - el.clientWidth,
            error: /加载失败|操作失败|无权访问/.test(el.innerText),
            fields: el.querySelectorAll('input,select,textarea').length,
          }));
          const group = new URL(p.url()).searchParams.get("group");
          rows.push({width,key,title,selected,group,...state});
        }
        console.log(width,key,count);
      } catch(e) {errors.push([width,key,e.message.split("\n")[0]]);}
    }
    for (const view of ["inbox", "alerts"]) {
      await go(p,"/admin");
      const link = p.locator(`.admin-panel-content a[href="/mail?v=${view}"]`);
      await link.click();
      await p.waitForURL(new URL(`/mail?v=${view}`,base).href);
      await p.waitForTimeout(600);
      const selected = await p.locator(".mail__nav").evaluateAll(list =>
        list.some(b=>b.matches('.is-active,[aria-current=page]') &&
          /用户来信|系统告警/.test(b.textContent)));
      rows.push({width,key:"mail",title:view,selected,
        overflow: await p.evaluate(()=>document.body.scrollWidth-innerWidth)});
    }
    await go(p,"/admin?tool=perm");
    const f=p.locator('.admin-panel-content input[type=search]').first();
    const matrix = p.locator(".ux-admin-matrix");
    const controls = matrix.locator("input[type=checkbox]");
    await controls.first().waitFor();
    const all = await controls.count();
    await f.fill("torrent.review");
    await p.locator(".admin-panel-content select").first().selectOption({
      index:1,
    });
    await p.waitForTimeout(240);
    const one = await controls.count();
    const box = await controls.first().locator("..").boundingBox();
    const name = await controls.first().getAttribute("aria-label");
    rows.push({width,key:"perm",title:"torrent.review",all,one,box,
      selected:all>1 && one===1 && !!name &&
        box.width>=(width===390?44:28) && box.height>=(width===390?44:28),
      overflow: await p.evaluate(()=>document.body.scrollWidth-innerWidth)});
    await shot(matrix.locator(".."),`permissions-${width}`);
  } catch(e) {errors.push([width,e.message.slice(0,100)]);}
  finally {await p.close();}
}
try {
  await Promise.all([test(390),test(1440)]);
  const failed=rows.filter(r=>!r.selected||r.error||r.overflow>0);
  console.log("rows",rows.length,"failed",failed,"errors",errors);
  await save("sections",{build,rows,failed,errors,writes});
  if(errors.length||failed.length||writes.length) process.exitCode=1;
} finally {await browser.close();}
