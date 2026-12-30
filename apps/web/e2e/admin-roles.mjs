import {browser,build,go,make,save,panel,base,writes}
  from './admin-browser.mjs';
import {readFile} from 'node:fs/promises';
// 菜单用中文 i18n 词条覆盖两个数据库展示名。
const titleOf=e=>({ops:"运维",freeleech:"免费 / 促销状态"})[e.tab_key]??e.name;
const cases=[];
const errors=[];
const roles=[
  ['种子审核',['reviews','reports','trumps'],['torrent.review']],
  ['客服',['users','appeals'],['appeal.handle','staff.message']],
  ['内容与论坛',['forums','torrents','faq','rules'],[]],
  ['用户管理',['users','userlogs','warned','hrpardon'],[]],
  ['运营',['promoops','freeleech','opsbroadcast','tasks'],[]],
  ['维护',['audit','ops','settings','perm'],['settings.manage','audit.view']],
  ['个人撤权',['audit','reviews','appeals','ops','homelayout','viewlayout'],[]],
];
const check=(name,ok,extra={})=>cases.push({name,pass:!!ok,...extra});
const ok=(r,data)=>r.fulfill({json:{code:0,message:'ok',data}});
const nav='nav.ux-tool-nav:visible';
async function group(width) {
  const p=await make(width);
  p.on('pageerror',e=>errors.push(e.name));
  let perms=[],entries=[];
  await p.route('**/api/v1/admin/staffpanel',r=>ok(r,{
    role:'administrator',class_id:98,entries,
  }));
  await p.route('**/api/v1/me/perms',r=>ok(r,{perms,roles:[]}));
  try {
    for(const [name,keys,allowed] of roles){
      perms=['staff.panel',...allowed];
      entries=panel.entries.filter(e=>['overview',...keys].includes(e.tab_key));
      await go(p,'/admin');
      if(width<1024)await p.locator('.pghd [aria-expanded]').last().tap();
      const drawer=p.locator(nav);
      await drawer.locator('.ux-nav-group').first().waitFor();
      const closed=drawer.locator('.ux-nav-group[aria-expanded=false]');
      const groups=drawer.locator('.ux-nav-group');
      for(const button of await groups.all()){
        if(await button.getAttribute('aria-expanded')==='false'){
          await button.click();
        }
      }
      await closed.first().waitFor({state:'detached'});
      const current=await drawer.locator('.ux-nav-item').evaluateAll(items=>
        items.map(e=>e.querySelector('span:not([aria-hidden])').textContent));
      const expect=entries.filter(e=>name!=='个人撤权'||e.tab_key==='overview')
        .map(titleOf);
      if(allowed.includes('staff.message'))expect.push('用户来信','系统告警');
      const diff=expect.filter(label=>!current.includes(label));
      const extra=current.filter(label=>!expect.includes(label));
      check(name,!diff.length&&!extra.length,{width,expect,current,diff,extra});
    }
  } finally {await p.close();}
}
async function examples(width) {
  const p=await make(width);
  p.on('pageerror',e=>errors.push(e.name));
  try {
    for(const [path,prefix] of [
      ['artists?kind=author&limit=100','artists'],['works?limit=10','works'],
    ]){
      const url=new URL('/api/v1/'+path,base);
      const {data}=await p.request.get(url.href).then(r=>r.json());
      const item=data.items[0];
      const sample=`/${prefix}/${item.id??item.key}`;
      const res=await p.goto(new URL(sample,base).href);
      await p.locator('h1').first().waitFor();
      await p.waitForTimeout(500);
      const measure=await p.evaluate(()=>({
        overflow:document.documentElement.scrollWidth-innerWidth,
        versions:document.querySelectorAll(".wk-vrow").length,
        torrents:document.querySelectorAll('a[href^="/torrent/"]').length,
        missing:/页面不存在|page not found/i.test(document.body.innerText),
      }));
      const status=res.status();
      const urlDetail=new URL('/api/v1'+sample,base);
      const entity=await p.request.get(urlDetail.href).then(r=>r.json());
      const associated=entity.data?.items?.length;
      const entityTitle=await p.locator('h1').first().innerText();
      const real=prefix==='artists'
        ? entityTitle===entity.data.name && measure.torrents===associated &&
          (associated>0 || await p.getByText("暂无关联种子").isVisible())
        : associated>0 && measure.versions>0 && !!entityTitle &&
          await p.locator('.wk-hero-title h1').isVisible();
      check('真实详情 '+prefix,status===200 && !measure.overflow &&
        !measure.missing && real,
        {width,sample,status,associated,...measure});
      if(prefix==='artists'){
        const link=p.locator('a[href="/artists?kind=author"]').first();
        await link.click();
        await p.locator(`[data-artist-id="${item.id}"]`).waitFor();
        check('作者返回原分类',await p.locator('h1').first().innerText()==='作者',
          {width});
      }
    }
  }finally{await p.close();}
}
async function links(){
  const p=await make(1440);
  try {
    const legacy=await readFile(
      'app/(main)/admin/_parts/legacy-tool.ts','utf8');
    const aliases=[...legacy.matchAll(/^  (\w+): "(\w+)",/gm)];
    for(const [,from,to] of aliases){
      await go(p,`/admin?tool=${from}`);
      const target=panel.entries.find(e=>e.tab_key===to);
      const title=await p.locator('h1').first().innerText();
      check(`旧书签 ${from}`,title===titleOf(target),{from,to,title});
    }
    await go(p,'/admin?tool=unknown-tool');
    const back=p.locator('.admin-panel-content').getByText('返回后台');
    await back.click();
    await p.locator('.ux-admin-queues').waitFor();
    check('无效书签回到工作台',p.url().endsWith('tool=overview'));
    for(const key of ['settings','forums']){
      await go(p,`/admin?tool=${key}`);
      await p.waitForURL(new URL(`/admin/${key}`,base).href);
      check(`独立工具 ${key}`,p.url().endsWith(`/admin/${key}`));
    }
  }finally{await p.close()}
}
try {
  await Promise.all([examples(390),examples(1440)].map(
    promise=>promise.catch(e=>errors.push(e.message.slice(0,120)))));
  await Promise.all([group(390),group(1440),links()].map(
    promise=>promise.catch(e=>errors.push(e.message.slice(0,120)))));
  const failed=cases.filter(c=>!c.pass);
  console.log(cases.length,failed,errors);
  await save('roles',{build,cases,failed,errors,writes});
  if(errors.length||failed.length||writes.length)process.exitCode=1;
}finally{await browser.close()}
