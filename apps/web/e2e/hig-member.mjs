import {
  browser,
  make,
  run,
  save,
  build,
  writes,
  shot,
  base,
} from "./admin-browser.mjs";
const cases = [];
for (const width of [390, 1440]) {
  const p = await make(width);
  await p.route(/\/api\/v1\/me$/, async (r) => {
    const res = await r.fetch();
    const json = await res.json();
    Object.assign(json.data, { id: 777777, class_id: 1 });
    await r.fulfill({ response: res, json });
  });
  const row = { width };
  try {
    await p.goto(base.origin + "/subtitles");
    const flag = p.locator(".subtitles-report").first();
    await flag.waitFor({ timeout: 20000 });
    await p.waitForTimeout(550);
    row.label = await flag.getAttribute("title");
    row.noModify = await p
      .locator(".subtitles-report")
      .evaluateAll(
        (els) =>
          els.length > 0 &&
          els.every((e) => e.textContent.trim() === "\u2691"),
      );
    await flag.click();
    await p.waitForTimeout(350);
    row.dialog = await p.locator("[role=alertdialog]").isVisible();
    await shot(p, `report-${width}`);
    await p.keyboard.press("Escape");
    await p.waitForTimeout(350);
    row.closed = !(await p.locator("[role=alertdialog]").isVisible());
    row.focus = await flag.evaluate((el) => el === document.activeElement);
  } catch (e) {
    row.error = e.name;
    await shot(p, `debug-${width}`);
    console.error(e.message.slice(0, 140));
  }
  cases.push(row);
  await p.close();
}
await browser.close();
console.log(cases, writes.length);
await save("member", { build, cases, writes });
if (
  run === "after" &&
  cases.some((c) => !c.noModify || !c.dialog || !c.closed || !c.focus)
)
  process.exitCode = 1;
