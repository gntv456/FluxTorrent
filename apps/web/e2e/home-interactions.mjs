import { AxeBuilder } from "@axe-core/playwright";
import assert from "node:assert/strict";

export async function interactions({
  mode,
  width,
  page,
  main,
  row,
  fixture,
}) {
  if (mode === "ordered") {
    const panels = [".latest-resources", ".mhome-news-top", ".mhome-hero",
      "#attendance"];
    let y = 0;
    for (const selector of panels) {
      const rect = await main.locator(selector).boundingBox();
      assert.ok(rect.y > y, selector);
      y = rect.y;
    }
  }
  if (mode === "risk") {
    const note = main.locator(".mhome-gauge__note.is-low");
    assert.match(await note.innerText(), /0\.125 低于.*0\.50，还差 0\.375/);
    assert.equal(await main.locator('.mhome-pt a[href="/myhr"]').count(), 1);
  }
  if (mode === "moderator" || mode === "staff") {
    if (width === 390) await main.locator(".mhome-quick__item.is-live").tap();
    const chat = page.locator(".shoutbox:visible");
    await chat.getByText("正在保种").waitFor();
    const clear = chat.getByRole("button", { name: "清空" });
    if (mode === "staff") {
      assert.equal(await clear.count(), 0);
    } else {
      await clear.tap();
      await page.getByText(/确定清空聊天室/).waitFor();
      await page.keyboard.press("Escape");
      await chat.getByText("正在保种").waitFor();
      await page.locator(".bsheet__close").tap();
      assert.ok(!(await fixture("fixture-state")).gets.includes(
        "shoutbox/clear",
      ));
    }
  }
  if (mode === "makeup") {
    await main.locator(".mhome-strip__txt").click();
    const sheet = page.locator(".bsheet-root");
    await sheet.locator("button[aria-expanded=false]").first().click();
    const choices = sheet.locator(".mhome-sheet__actions [aria-pressed]");
    await choices.nth(2).waitFor();
    assert.ok(await choices.first().isDisabled());
    await choices.nth(2).click();
    assert.equal((await fixture("fixture-state")).resubs.length, 0);
    const sync = page.waitForResponse((r) =>
      r.url().endsWith("home?after_attendance=1"),
    );
    await sheet.getByRole("button", { name: /确认使用/ }).click();
    await sync;
    await sheet.getByRole("button", { name: /补签.*×1/ }).waitFor();
    assert.equal((await fixture("fixture-state")).resubs.length, 1);
    await sheet.locator(".bsheet__close").tap();
    await main
      .locator(".mhome-strip__txt")
      .getByText(/累计 9/)
      .waitFor();
  }
  if (mode === "quiet") {
    for (const key of ["news", "lucky_draw"]) {
      assert.equal(await main.locator(`[data-sec="${key}"]`).count(), 0);
    }
    const panel = await main.locator("#attendance").boundingBox();
    assert.ok(panel.width > width * 0.8);
  }
  if (mode === "history") {
    const recent = main.locator(".ux-recent");
    await recent.locator('a[href="/torrent/91"]').waitFor();
    assert.doesNotMatch(await recent.innerText(), /Resource 92/);
    await recent.locator("button").tap();
    await recent.waitFor({ state: "detached" });
    assert.ok(
      await page.evaluate(() => localStorage.getItem("flux-recent-views:92")),
    );
  }
  if (mode === "covers") {
    const cards = main.locator(".poster-card");
    await cards.first().scrollIntoViewIfNeeded();
    await cards.nth(1).locator(".latest-mark").waitFor();
    assert.ok(
      await cards
        .first()
        .locator("img")
        .evaluate((img) => img.naturalWidth > 0),
    );
    await cards.nth(2).locator(".latest-mark").waitFor();
  }
  if (mode === "normal" && [390, 1440].includes(width)) {
    const open = main.locator("#ux-onboard-trigger");
    await open.click();
    await main.locator("#ux-onboard-title:focus").waitFor();
    await main.locator(".ux-onboard__skip").click();
    assert.ok(await open.evaluate((el) => document.activeElement === el));
    if (width === 390) {
      const chat = main.locator(".mhome-quick__item.is-live");
      await chat.tap();
      const close = page.locator(".bsheet__close");
      const rect = await close.boundingBox();
      assert.ok(rect.width >= 44 && rect.height >= 44);
      await close.tap();
      await page.locator(".bsheet-root").waitFor({ state: "detached" });
      assert.ok(await chat.evaluate((el) => document.activeElement === el));
    }
    const report = await new AxeBuilder({ page }).include("main").analyze();
    row.axe = report.violations.map((v) => [
      v.id,
      v.nodes.map((n) => n.target.join(" ")),
    ]);
    const button = main
      .locator(
        width === 390 ? ".mhome-news-top__head button" : ".home-news__item",
      )
      .first();
    if (width === 390) await button.click();
    const news =
      width === 390
        ? main.locator(".mhome-news-top__all button").first()
        : button;
    await news.click();
    await page.getByRole("dialog", { name: "字幕发布细则更新" }).waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".home-news-modal").waitFor({ state: "detached" });
    assert.ok(await news.evaluate((el) => el === document.activeElement));
    const range = main.locator(".home-resource-stats input[type=range]");
    await range.press("Home");
    assert.match(
      await range.getAttribute("aria-valuetext"),
      /合计 0|总计 0|总数 0|共 0/,
    );
    await main.locator(".mhome-strip__txt").click();
    await page.locator(".bsheet-root").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".bsheet-root").waitFor({ state: "detached" });
  }
  if (mode === "duplicate" || (width === 390 && mode === "normal")) {
    await main.locator(".mhome-strip__btn").evaluate((el) => {
      el.click();
      el.click();
    });
    await main.locator(".mhome-strip__btn.is-done").waitFor();
    await main
      .locator(".mhome-hero__spark")
      .getByText(/1,234,587/)
      .waitFor();
    const state = await fixture("fixture-state");
    assert.equal(state.writes, 1);
    assert.ok(state.gets.includes("home?after_attendance=1"));
    assert.equal(state.gets.filter((p) => p === "home").length, 1);
    await main.locator(".mhome-strip__btn.is-done").tap();
    await page.locator(".bsheet__close").tap();
  }
}
