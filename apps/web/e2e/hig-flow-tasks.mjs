export async function payments({page,go,check,setPrice,downloads,fail,shot}){
  const p=await page(390);
  await go(p,'/my/torrentlist','.trow-card');
  const toggle=p.locator('.trow-toggle').first();
  const dl=p.locator('.trow-swipe__act').first();
  const alert=p.getByRole('alertdialog');
  const isDownload=r=>new URL(r.url()).pathname.endsWith('/download');
  const tapAndWait=async el=>{
    const done=p.waitForResponse(isDownload);
    await el.tap();return new URL((await done).url());
  };
  const closed=()=>p.locator('.trow-toggle[aria-expanded=false]').first()
    .waitFor();
  await toggle.press('Enter');
  await dl.waitFor();
  await p.keyboard.press('Tab');
  check('键盘打开操作后 Tab 到下载',await dl.evaluate(
    el=>el===document.activeElement));
  const before=downloads();
  await p.keyboard.press('Enter');await alert.waitFor();
  check('金额及资源名称同时显示',/海洋观察.*75/.test(await alert.innerText()));
  await p.keyboard.press('Escape');await alert.waitFor({state:'hidden'});
  check('取消付费不发下载',downloads(),before);
  check('取消后焦点回到下载',await dl.evaluate(e=>e===document.activeElement));
  await dl.tap();await alert.waitFor();
  await alert.locator('button').first().tap();
  check('点取消也不会下载',downloads(),before);
  await dl.tap();await alert.waitFor();
  const paid=await tapAndWait(alert.locator('button').last());
  await closed();
  check('付费下载带上已确认的金额',paid.searchParams.get('expected_price'),'75');
  check('确认只发一次下载',downloads()-before,1);
  check('成功后焦点返回行操作',await toggle.evaluate(
    el=>el===document.activeElement));
  for(const [label,price] of [['零标价',{price:0}],
    ['已购',{price:75,purchased:true}],['本人',{price:75,is_owner:true}]]){
    const n=downloads();setPrice(price);
    await toggle.tap();
    const response=p.waitForResponse(isDownload);
    await dl.evaluate(el=>{el.click();el.click();});
    const url=new URL((await response).url());
    await closed();
    check(label+'不接受额外扣款',url.searchParams.get('expected_price'),'0');
    check(label+'不弹付费且防连点',downloads()===n+1&&!await alert.count());
  }
  const count=downloads();setPrice({});
  await toggle.tap();
  const detail=p.waitForResponse(r=>r.url().endsWith('/detail'));
  await dl.tap();await detail;
  await p.locator('.trow-swipe__act:enabled').first().waitFor();
  check('未取得价格时中止',downloads(),count);
  setPrice({price:0});fail(true);
  await tapAndWait(dl);
  await p.locator('.trow-swipe__act:enabled').first().waitFor();
  check('下载失败原位可重试',await dl.isVisible()&&await dl.isEnabled());
  fail(false);await tapAndWait(dl);await closed();
  check('失败后重试成功收起',downloads()-count,2);
  await toggle.tap();await p.locator('.is-fav.trow-swipe__act').tap();
  await closed();await dl.waitFor({state:'hidden'});
  check('收藏后收起',!await dl.isVisible());
  await p.close();
  const wide=await page(1440);setPrice({price:75});
  await go(wide,'/torrents','.torrents-actions');
  const btn=wide.locator('.torrents-actions button').first();
  const n=downloads();await btn.click();
  await wide.getByRole('alertdialog').waitFor();
  check('桌面列表核价后等待确认',downloads(),n);
  await shot(wide.getByRole('alertdialog'),'desktop-charge');
  await wide.keyboard.press('Escape');await wide.close();
}
