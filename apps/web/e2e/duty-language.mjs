import {browser,build,make,save,go,shot,writes} from './admin-browser.mjs';
const cases=[];
const terms=[['zh-CN','审种'],['zh-TW','審種'],['en','review queue'],
  ['ja','審査待ち']];
async function test(w,theme,scale,locale,term){
 const p=await make(w,theme,locale);
 try {
  await go(p,'/admin');
  if(scale===2)await p.addStyleTag({content:'html{font-size:200%!important}'});
  if(w<1024)await p.locator('.pghd [aria-expanded]').last().tap();
  const nav=p.locator('.ux-tool-nav:visible');
  const input=nav.locator('input');
  await input.fill(term);
  const first=nav.locator('.ux-nav-item').first();
  await first.waitFor();
  const detail=await first.evaluate(el=>{
   const nav=el.closest('nav');
   const s=getComputedStyle(el);
   const label=el.querySelector('span:not([aria-hidden])');
   return {first:label.innerText,theme:document.documentElement.dataset.theme,
    overflow:document.documentElement.scrollWidth-innerWidth,
    navOverflow:nav.scrollWidth-nav.clientWidth,
    labelOverflow:label.scrollWidth-label.clientWidth,
    height:el.offsetHeight,font:s.fontSize,fg:s.color,bg:s.backgroundColor,
    tip:getComputedStyle(el.querySelector('.text-sub')).color};
  });
  if(locale==='zh-CN')await shot(nav,`search-${theme}-${w}-${scale}`);
  await input.press('ArrowDown');
  const focused=await first.evaluate(el=>el===document.activeElement);
  await first.press('Enter');
  await p.waitForTimeout(390);
  const opened=p.url().endsWith('tool=reviews');
  cases.push({w,theme,scale,locale,term,focused,opened,detail,
   pass:focused&&opened&&!detail.overflow&&!detail.navOverflow&&
    !detail.labelOverflow&&detail.height>=44&&detail.theme===theme});
 }catch(e){cases.push({w,locale,term,pass:false,error:e.message.slice(0,150)})}
 finally{await p.close()}
}
try{
 for(const [locale,term] of terms){
  await Promise.all([test(390,'brand',1,locale,term),
   test(1440,'brand-night',1,locale,term)]);
 }
 for(const w of [320,768,1280])await test(w,'brand-night',2,'zh-CN','审种');
 const failed=cases.filter(c=>!c.pass);
 await save('language',{build,cases,failed,writes});
 console.log(cases.length,failed);
 if(failed.length||writes.length)process.exitCode=1;
}finally{await browser.close()}
