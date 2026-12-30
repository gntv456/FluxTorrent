import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";

export async function navigate({ open, go, check, pages }) {
  const p = await open(390);
  for (const [from, section, count] of [
    ["/", ".mhome-pt", 3], ["/my", ".uc-pt", 8],
    ["/torrent/40", ".td-guides", 2],
  ]) {
    const reached = [];
    for (let i = 0; i < count; i++) {
      await go(p, from, section);
      const a = p.locator(section + " a").nth(i);
      const href = await a.getAttribute("href");
      await a.tap();
      await p.waitForURL(u => u.pathname + u.search === href);
      await p.locator("#main-content h1").first()
        .waitFor({ state: "attached" });
      await p.waitForTimeout(300);
      const ok = await p.locator("#main-content").evaluate(e =>
        e.innerText.trim().length > 0 &&
        !/页面不存在|请先登录|加载失败/.test(e.innerText));
      reached.push({ href, ok });
    }
    pages.push({ from, reached });
    check(`${from} 逐个轻点入口并到达目标`, reached.filter(r => r.ok).length,
      count);
  }
  await p.close();
  const desktop = await open(1440);
  await go(desktop, "/my", ".uc-pt");
  const a = desktop.locator(".uc-pt a").first();
  await a.focus();
  await desktop.keyboard.press("Tab");
  const focused = desktop.locator(".uc-pt a:focus");
  const url = await focused.getAttribute("href");
  check("个人任务键盘焦点可见", await focused.evaluate(el => {
    const s = getComputedStyle(el);
    return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 1)
      || s.boxShadow !== "none";
  }), true);
  await desktop.keyboard.press("Enter");
  await desktop.waitForURL(u => u.pathname + u.search === url);
  check("Tab 后 Enter 打开下载列表", url.endsWith("tab=leeching"), true);
  await desktop.close();
}

export async function typing({ open, go, check, out, run }) {
  const p = await open(390);
  const typed = [];
  for (const [path, sel] of [
    ["/requests", ".request-center__search input"],
    ["/subtitles", "#subtitles-search"],
    ["/mail?v=pm", ".mail__search"],
  ]) {
    await go(p, path, sel);
    const el = p.locator(sel).first();
    await el.pressSequentially("Tide42", { delay: 50 });
    const now = await el.inputValue();
    await p.waitForTimeout(700);
    const later = await el.inputValue();
    typed.push({ path, now, later });
    check(`${path} 连续输入即时回显`, now, "Tide42");
    check(`${path} 停止输入后保留`, later, "Tide42");
  }
  await writeFile(resolve(out, "typing.json"), JSON.stringify(typed, null, 2));
  if (run === "after") {
    await go(p, "/torrents?search=NoResult42", ".ux-empty");
    await p.locator('.ux-empty a[href^="/requests"]').tap();
    const search = p.locator(".request-center__search input");
    await search.waitFor();
    check("求种保留关键词", await search.inputValue(), "NoResult42");
    await p.locator(".request-center__filter--primary").tap();
    const title = p.locator('input[maxlength="200"]').first();
    check("发布求种预填标题", await title.inputValue(), "NoResult42");
    await title.fill("Edited");
    await search.fill("Other");
    await p.waitForTimeout(600);
    check("修改筛选不覆盖编辑中的标题", await title.inputValue(), "Edited");
  }
  await p.close();
}

export async function allUploads({ open, go, check, pages }) {
  const p = await open(390);
  const start = "/my/torrentlist?kind=uploads";
  await go(p, start, ".pt-review");
  const stat = p.locator(".pgstats .v");
  const total = Number((await stat.first().innerText()).replaceAll(",", ""));
  const pending = Number(await stat.nth(1).innerText());
  const ids = new Set();
  const sizes = [];
  let badges = 0;
  do {
    const links = await p.locator(".trow-card").evaluateAll(nodes =>
      nodes.map(a => a.pathname));
    links.forEach(path => ids.add(path));
    sizes.push(links.length);
    badges += await p.locator(".pt-review").getByText("待审").count();
    const next = p.locator(".pt-pager a[href]").filter({ hasText: "下一页" });
    if (!await next.count() || sizes.length > Math.ceil(total / 50)) break;
    await next.tap();
    await p.waitForURL(`**/torrentlist?kind=uploads&page=${sizes.length + 1}`);
    await p.locator(".pt-review").first().waitFor();
  } while (true);
  pages.push({ sizes, pending, total });
  check("手机翻完全部发布页：去重后条数", ids.size, total);
  check("翻页无重复", sizes.reduce((a, b) => a + b, 0), ids.size);
  check("待审标识与汇总一致", badges, pending);
  await p.close();
}
