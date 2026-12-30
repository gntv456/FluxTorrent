/** Compare the rendered swatch to the CSS color in the inserted BBCode. */
export async function swatches(buttons, trigger, input) {
  const results = [];
  for (const b of await buttons.all()) {
    await input.fill("TIDE");
    await input.selectText();
    await trigger.click();
    const expected = await b.evaluate(el => {
      function lum(rgb) {
        const [r, g, b] = rgb.match(/\d+/g).map(n => {
          const c = Number(n) / 255;
          return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
        });
        return .2126 * r + .7152 * g + .0722 * b;
      }
      const css = getComputedStyle(el);
      const bg = lum(css.backgroundColor), fg = lum(css.color);
      return {
        label: el.innerText, color: css.backgroundColor,
        ratio: (Math.max(bg, fg) + .05) / (Math.min(bg, fg) + .05),
      };
    });
    await b.click();
    // The editor restores the selection on the next frame. Let it finish
    // before starting a fresh edit, including under parallel page load.
    await input.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const inserted = await input.evaluate(t => {
      const value = t.value.match(/^\[color=(.+?)\]TIDE\[\/color\]$/);
      const span = document.createElement("span");
      span.style.color = value?.[1] ?? "";
      return span.style.color;
    });
    results.push({ ...expected, inserted });
  }
  return results;
}
