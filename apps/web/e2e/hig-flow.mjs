import { sizes } from "./hig-flow-layout.mjs";
import { payments } from "./hig-flow-tasks.mjs";
/** Local-only Edge checks. Never send download or mutation requests. */
import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
const mode = process.argv[2] || "after";
const base = new URL(process.env.E2E_BASE_URL || "http://127.0.0.1:3277");
if (!['before','after'].includes(mode) || base.hostname !== '127.0.0.1') {
  throw Error('local checks only');
}
const out = resolve(process.env.FLOW_OUT ?? '../../_shots/hig-flow',mode);
await mkdir(out,{recursive:true});
const auth = await fetch(new URL('/api/v1/auth/login',base),{
  method:'POST',headers:{'content-type':'application/json'},
  body: JSON.stringify({ username:process.env.E2E_USER ?? 'root',
    password:process.env.E2E_PASSWORD ?? 'password123' })
}).then(r=>r.json());
if (!auth.data?.token) throw Error(`Login: ${auth.code}`);
const b = await chromium.launch({channel:'msedge'});
const checks=[], errors=[], requests=[], metrics=[];
const check=(task,actual,expected=true)=>{
  const pass=actual===expected;
  checks.push({task,actual,expected,pass});
  console.log(pass?'OK':'FAIL',task,actual);
};
const shot=(el,key)=>el.screenshot({path:resolve(out,key+'.png'),
  animations:'disabled'});
let detail={price:75,is_owner:false,purchased:false};
let failDownload=false;
const downloads=()=>requests.filter(r=>r.path.endsWith('/download')).length;
async function page(width,lang='zh-CN',theme='brand') {
  const p=await b.newPage({viewport:{width,height:844},hasTouch:width<=768,
    reducedMotion:'reduce',serviceWorkers:'block',acceptDownloads:false});
  p.setDefaultTimeout(20000);
  await p.context().addCookies([['flux_token',auth.data.token],
    ['flux.session','1'],['flux.locale',lang]].map(([name,value])=>
    ({name,value,url:base.origin})));
  await p.addInitScript(t=>{
    localStorage.setItem('flux-theme',t);
    const click=HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click=function(){
      if(!this.href.startsWith('blob:')) click.call(this);
    };
  },theme);
  p.on('pageerror',e=>errors.push([width,new URL(p.url()).pathname,e.name]));
  await p.route('**/*',async r=>{
    if(new URL(r.request().url()).origin!==base.origin)return r.abort();
    if(!new URL(r.request().url()).pathname.startsWith('/api/v1/')){
      return r.request().method()==='GET'?r.continue():r.abort();
    }
    const req=r.request(), path=new URL(req.url()).pathname;
    const method=req.method();
    const ok=data=>r.fulfill({json:{code:0,data}});
    if(path.endsWith('/download')){
      requests.push({path,method,failDownload});
      await new Promise(done=>setTimeout(done,180));
      return failDownload?r.fulfill({status:500,json:{code:1000}}):
        r.fulfill({body:'mock',contentType:'application/x-bittorrent'});
    }
    if(method!=='GET'){
      requests.push({path,method});
      return ok({bookmarked:true});
    }
    if(path==='/api/v1/me/torrentlist')return ok({total:1,per:50,page:1,
      rows:[{torrent_id:512,name:'TIDE · 海洋观察 2026',seeders:6,leechers:1,
        size:2147483648,price:75,promotion:'free'}]});
    if(/^\/api\/v1\/torrents\/\d+\/detail$/.test(path)){
      requests.push({path,method,detail});return ok(detail);
    }
    if(lang==='en' && path==='/api/v1/me/settings'){
      const response=await r.fetch(),json=await response.json();
      json.data.site_language=lang;return r.fulfill({response,json});
    }
    return r.continue();
  });
  return p;
}
async function go(p,path,sel){
  await p.goto(new URL(path,base).href,{waitUntil:'domcontentloaded'});
  await p.locator(sel).first().waitFor();
  await p.evaluate(()=>document.fonts.ready);
  await p.waitForTimeout(320);
}
const hit=el=>el.evaluate(e=>{
  const {x,y,width:w,height:h}=e.getBoundingClientRect();
  return e.contains(document.elementFromPoint(x+w/2,y+h/2));
});
async function swipe(p,el){
  const session=await p.context().newCDPSession(p);
  const box=await el.boundingBox();
  const x=box.x+box.width*.73,y=box.y+box.height*.5;
  const touch=(type,d)=>session.send('Input.dispatchTouchEvent',{
    type,touchPoints:d==null?[]:[{x:x-d,y,id:1}]
  });
  await touch('touchStart',0);
  for(const dx of [12,33,55,80,100,125,138])await touch('touchMove',dx);
  await touch('touchEnd');await session.detach();await p.waitForTimeout(300);
}
async function baseline(){
  const p=await page(390);
  await go(p,'/torrents','.trow-card');
  await shot(p,'browse');
  const opener=p.locator('.search-fab, .tsb-launch').first();
  check('资源搜索有常显文字',await p.locator('.tsb-launch:visible').count(),1);
  await opener.tap();
  const input=p.locator('#searchinput');
  await input.fill('Tide42');
  await p.selectOption('[name=search_area]','1');
  await p.selectOption('[name=search_mode]','2');
  await shot(p,'query');
  const events=[];
  p.on('request',r=>{if(r.url().includes('adv='))events.push('GET adv');});
  p.on('framenavigated',f=>events.push(new URL(f.url()).pathname));
  await p.locator('.tsb-adv-btn').tap();
  await p.locator('#tsb-adv[open] .tsb-actions')
    .waitFor({state:'attached',timeout:14000}).catch(async e=>{
      console.log(events);await shot(p,'failed');throw e;
    });
  await p.waitForLoadState('load');await p.waitForTimeout(550);
  await shot(p,'advanced');
  check('展开高级搜索后面板仍可操作',await input.isVisible());
  check('展开保留关键词',await input.inputValue(),'Tide42');
  check('展开保留范围',await p.inputValue('[name=search_area]'),'1');
  check('展开保留匹配方式',await p.inputValue('[name=search_mode]'),'2');
  if(mode==='after'){
    check('加载高级面板不提交草稿',new URL(p.url()).search,'');
    await p.locator('.tsb-adv__collapse').tap();
    await p.locator('.tsb-adv-btn').tap();
    const names=await p.locator('.torrent-search-box').evaluate(form=>{
      const data=new FormData(form);
      return ['search','search_area','search_mode']
        .map(k=>data.getAll(k).length);
    });
    check('展开后没有重复提交搜索字段',names.join(','),'1,1,1');
    await p.locator('.tsb-actions button').tap();
    await p.waitForURL(u=>u.searchParams.get('search')==='Tide42');
    check('提交范围与匹配方式',new URL(p.url()).searchParams
      .get('search_area')+':'+new URL(p.url()).searchParams
      .get('search_mode'),'1:2');
  }
  await go(p,'/torrents?search=Tide42&promo=free&view=card','.torrents-tools');
  await shot(p,'conditions');
  check('结果页直接移除两项条件',await p.locator(
    '.tsb-active__chip:visible').count(),2);
  if(mode==='after'){
    await p.locator('.tsb-active__chip').first().tap();
    await p.waitForURL(u=>!u.searchParams.has('search'));
    check('只移除关键词，保留促销和视图',new URL(p.url()).search,
      '?promo=free&view=card');
    await p.goBack();await p.locator('.tsb-active__clear').tap();
    await p.waitForURL(u=>u.search==='?view=card');
    check('后退恢复后清空，保留视图',new URL(p.url()).search,'?view=card');
  }
  await go(p,'/my/torrentlist','.trow-card');
  const row=p.locator('.trow-swipe').first();
  const dl=row.locator('.trow-swipe__act').first();
  check('有手势以外的行操作入口',await row.locator(
    '.trow-toggle:visible').count(),1);
  await swipe(p,row.locator('.trow-swipe__front'));
  await shot(p,'swipe');
  const reachable=await hit(dl);
  check('左滑后下载可点',reachable);
  metrics.push({reachable,button:await dl.boundingBox()});
  const trace=[];
  await p.exposeFunction('trackGesture',kind=>trace.push(kind));
  await dl.evaluate(el=>{
    for(const type of ['pointerdown','pointerup','click']){
      el.addEventListener(type,()=>window.trackGesture(type));
    }
  });
  metrics.push({trace});
  if(reachable)await dl.tap();else await dl.evaluate(el=>el.click());
  if(mode==='after'){
    await p.getByRole('alertdialog').waitFor().catch(async e=>{
      console.log('Tap trace:',trace,'requests:',requests.length);
      await shot(p,'tap-error');throw e;
    });
  }
  else await p.waitForTimeout(450);
  check('未确认前不发下载请求',downloads(),0);
  check('确认显示 75 积分',await p.locator('[role=alertdialog]')
    .filter({hasText:'75'}).count(),1);
  await shot(p,'charge');
  await p.close();
}
async function links(){
  const p=await page(390);
  for(const [url,targets] of [
    ['/myhr',['/my/torrentlist','/account-health','/help#survival']],
    ['/contracts',['/my/torrentlist','/my/torrentlist?kind=uploads','/myhr']],
    ['/help',['/mail?v=tickets','/faq']]]){
    await go(p,url,'#main-content h1');
    await shot(p,url.slice(1));
    for(const target of targets){
      const a=p.locator(`#main-content a[href="${target}"]:visible`).first();
      const box=await a.count()?await a.boundingBox():null;
      metrics.push({url,target,box});
      check(`${url} 首屏可点 ${target}`,!!box&&box.y<740&&await hit(a));
      if(mode==='after'&&box){
        await a.tap();
        await p.waitForURL(u=>u.pathname+u.search+u.hash===target);
        await p.locator('#main-content').waitFor();
        await p.goBack();await p.waitForURL(u=>u.pathname===url);
        await a.waitFor();
        check(`${target} 打开并返回 ${url}`,new URL(p.url()).pathname,url);
      }
    }
  }
  await p.close();
}
try{
  const tools={page,go,out,check,shot,downloads,setPrice:v=>{detail=v;},
    fail:v=>{failDownload=v;}};
  const tasks=[baseline,links];
  if(mode==='after')tasks.push(payments,sizes);
  for(const run of tasks){
    if(process.env.FLOW_ONLY && run.name!==process.env.FLOW_ONLY)continue;
    try{await run(tools);}catch(e){ console.log(e.message.slice(0,320));
      errors.push([run.name,e.name]); }
  }
}finally{
  const build=await readFile(".next/BUILD_ID","utf8");
  const report=process.env.FLOW_ONLY||'results';
  await writeFile(resolve(out,report+'.json'),JSON.stringify({
    mode,build,browser:b.version(),checks,metrics,requests,errors},null,2));
  await b.close();
  if(errors.length||mode==='after'&&checks.some(c=>!c.pass))process.exitCode=1;
}
