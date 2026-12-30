/** Reproduce discovery, validation and return journeys without writing data. */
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
async function check(width, theme) {
  const p = await make(width, theme);
  const add = (test, actual, expected = true) =>
    cases.push({
      width,
      theme,
      test,
      actual,
      expected,
      pass: actual === expected,
    });
  const open = async (path) => {
    await p.goto(new URL(path, base).href, {
      waitUntil: "domcontentloaded",
    });
    await p.waitForTimeout(500);
  };
  const input = p.locator("#subtitles-search");
  const first = p.locator('.subtitles-wrap a[href^="/subtitles/"]').first();
  try {
    await open("/subtitles");
    await first.waitFor();
    await p
      .locator(".subtitles-search-form option")
      .nth(6)
      .waitFor({ state: "attached" });
    await shot(p, `subtitle-${width}`);
    add(
      "filters-fit",
      await p
        .locator(".subtitles-search-form")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
      0,
    );
    add("search-hint", !!(await input.getAttribute("placeholder")));
    const jump = p.locator('a[href="#subtitle-requests"]');
    add("request-shortcut", await jump.isVisible());
    if (await jump.isVisible()) {
      await jump.click();
      await p.locator("#subtitle-requests").waitFor();
      add(
        "request-in-view",
        await p.locator("#subtitle-requests h2").evaluate((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.top > 0 &&
            r.bottom < innerHeight - 60 &&
            el.contains(document.elementFromPoint(r.left + 10, r.top + 10))
          );
        }),
      );
      await p.evaluate(() => window.scrollTo(0, 0));
    }
    await input.fill("AqSub");
    await p.waitForTimeout(950);
    await first.click();
    await p.locator(".subtitles-head strong").waitFor();
    await p.locator('main nav a[href^="/subtitles"]').first().click();
    await first.waitFor();
    add("return-query", await input.inputValue(), "AqSub");
    await input.fill("UX-none-91299");
    await p.waitForTimeout(1000);
    await shot(p, `empty-${width}`);
    const reset = p.locator(".subtitles-search-form button[type=reset]");
    add("empty-reset", await reset.isVisible());
    if (await reset.isVisible()) {
      await reset.click();
      await first.waitFor();
      add("reset-results", await input.inputValue(), "");
    }
    await p.route(
      /\/api\/v1\/subtitles\?.*search=TestFail/,
      (r) =>
        r.fulfill({ status: 503, json: { code: 500, message: "test" } }),
      { times: 1 },
    );
    await input.fill("TestFail");
    await p.locator(".subtitles-wrap [role=alert]").first().waitFor();
    const retry = p.locator(".subtitles-wrap [role=alert] button").first();
    add("failed-retry", await retry.isVisible());
    add(
      "error-not-empty",
      !(await p.locator(".subtitles-wrap").innerText()).includes(
        "暂无字幕",
      ),
    );
    if (await retry.isVisible()) {
      await retry.click();
      await p
        .locator(".subtitles-wrap [role=alert]")
        .first()
        .waitFor({ state: "hidden" });
      add("retry-keeps-query", await input.inputValue(), "TestFail");
    }
    await open("/users?sort=uploaded");
    const form = p.locator('form[action="/users"]');
    await form.locator("input[name=q]").fill("root");
    await form.locator("button[type=submit]").click();
    await p.waitForURL((u) => u.searchParams.get("q") === "root");
    add("keep-sort", new URL(p.url()).searchParams.get("sort"), "uploaded");
    await open("/bank");
    const amount = p.locator("input.bank-input").first();
    await amount.waitFor();
    const label = p.locator("label").filter({ hasText: "金额" }).first();
    if (await label.isVisible()) await label.click();
    add(
      "label-focus",
      await amount.evaluate((el) => el === document.activeElement),
    );
    await open("/links/apply");
    const fields = p.locator(
      ".linkapply input:not([type=reset],[type=submit]),.linkapply textarea",
    );
    await fields.first().waitFor();
    await shot(p, `links-${width}`);
    add(
      "required",
      await fields.evaluateAll(
        (els) => els.filter((e) => e.required).length,
      ),
      5,
    );
    add(
      "optional-title",
      !(await fields
        .nth(2)
        .evaluate(
          (el) =>
            el.required ||
            !!el
              .closest("tr, .linkapply__field")
              ?.querySelector(".req-star"),
        )),
    );
    add(
      "tap-size",
      await fields.evaluateAll((els) =>
        els.every((el) => el.offsetHeight >= (innerWidth < 768 ? 44 : 28)),
      ),
    );
    await fields.first().fill("Example");
    await p.locator(".linkapply [type=reset]").click();
    await fields.nth(1).fill("https://example.org");
    add("reset-stays-empty", await fields.first().inputValue(), "");
    await fields.first().fill("Example");
    await fields.nth(3).fill("Demo");
    await fields.nth(4).fill("demo@example.org");
    await fields.last().fill("short");
    add(
      "short-reason-invalid",
      await fields.last().evaluate((el) => !el.checkValidity()),
    );
    await fields
      .last()
      .fill("Testing rejection without persisting any data.");
    await p.route("**/api/v1/links/apply", (r) =>
      r.fulfill({
        status: 400,
        json: { code: 400, message: "Test error" },
      }),
    );
    await p.locator(".linkapply [type=submit]").click();
    await p.locator(".linkapply__msg").waitFor();
    add("failed-draft", await fields.first().inputValue(), "Example");
    add(
      "alert",
      await p.locator(".linkapply__msg").getAttribute("role"),
      "alert",
    );
  } catch (e) {
    add("journey-error", e.message.split("\n")[0].slice(0, 100), "");
    console.error(width, e.message.slice(0, 300));
  } finally {
    await p.close();
  }
}
try {
  for (const width of [390, 1440, 320, 768]) {
    await check(
      width,
      [320, 768].includes(width) ? "brand-night" : "brand",
    );
  }
  const failed = cases.filter((c) => !c.pass);
  await save("return", {
    browser: browser.version(),
    build,
    cases,
    writes,
    failed,
  });
  console.log(
    "checks",
    cases.length,
    "failed",
    failed.length,
    "writes",
    writes.length,
  );
  if (run === "after" && failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
