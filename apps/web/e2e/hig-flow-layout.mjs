import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

function inspect(nodes) {
  return nodes.map(el=>{
    const {x,y,width:w,height:h}=el.getBoundingClientRect();
    return {name:el.className,w,h,y,hit:el.contains(document.elementFromPoint(
      x+w/2,y+h/2)),inside:x>=-0.5 && x+w<=innerWidth+0.5,
      clip:el.scrollWidth-el.clientWidth>1};
  });
}
export async function sizes({page,go,shot,out,check}){
  const rows=[];
  const variants=[[320,'zh-CN','brand-night'],[390,'zh-CN','brand'],
    [768,'zh-CN','brand'],[1440,'zh-CN','brand-night'],[390,'en','brand'],
    [320,'en','brand-night',2]];
  async function worker(){
    while(variants.length){
      const [width,lang,theme,scale=1]=variants.shift();
      const p=await page(width,lang,theme);
      const code=`${lang}-${width}`;
      const min=width<=768?44:28;
      async function visit(path,sel){
        await go(p,path,sel);
        if(scale===2)await p.addStyleTag({
          content:'html{font-size:200%!important}',
        });
        await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(260);
      }
      async function measure(name,sel){
        const controls=await p.locator(sel).filter({visible:true})
          .evaluateAll(inspect);
        const state=await p.evaluate(()=>{
          const d=document.documentElement;
          const s=document.querySelector('.tsb-sheet.is-open .tsb-sheet__body');
          return {overflow:d.scrollWidth-innerWidth,
            panel:s?s.scrollWidth-s.clientWidth:0,theme:d.dataset.theme,
            lang:d.lang,font:getComputedStyle(d).fontSize};
        });
        const pass=state.overflow===0&&state.panel===0&&
          state.lang.startsWith(lang.split('-')[0])&&state.theme===theme&&
          (scale===1||state.font==='32px')&&controls.length>0&&
          controls.every(c=>c.w>=min&&c.h>=min&&c.hit&&c.inside&&!c.clip);
        rows.push({name,width,lang,theme,scale,controls,state,pass});
        if(!pass)console.log('Inspect',code,name,state,controls.filter(c=>
          c.w<min||c.h<min||!c.hit||!c.inside||c.clip));
        if(width===320||!pass)await shot(p,`${code}-${name}`);
      }
      try{
        await visit('/torrents','.torrents-tools');
        if(width<768)await p.locator('.tsb-launch').tap();
        await measure('search','.tsb-sheet__close,.tsb-bar :is(button,'+
          'select,#searchinput)');
        await p.locator('.tsb-adv-btn').click();
        await p.locator('.tsb-actions').waitFor();
        if(width<768){
          await measure('advanced','.tsb-actions :is(button,a)');
          await p.keyboard.press('Escape');
          await p.locator('.tsb-sheet').waitFor({state:'hidden'});
          await visit('/my/torrentlist','.trow-toggle');
          await p.locator('.trow-toggle').tap();
          await measure('quick','.trow-toggle, .trow-swipe__act');
          await visit('/torrent/40','.td-actionbar .is-primary');
          await measure('detail','.td-actionbar button');
        }
        for(const path of ['/myhr','/contracts','/help']){
          await visit(path,'.pt-context');
          await measure(path.slice(1),'.pt-context a');
        }
      }catch(e){
        console.log('Error',code,e.message.slice(0,140));
        rows.push({code,pass:false,error:e.name});
      }finally{await p.close();}
    }
  }
  await Promise.all([worker(),worker()]);
  await writeFile(resolve(out,'layout.json'),JSON.stringify(rows,null,2));
  check('布局与命中：通过的组合',rows.filter(r=>r.pass).length,36);
}
