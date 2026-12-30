/** Run alongside the after journeys with the same local test session. */
import { resolve } from "node:path";
import { writeFile } from "node:fs/promises";

const uploads = "/my/torrentlist?kind=uploads";
const targets = [
  ["/", ".mhome-pt a"],
  ["/my", ".uc-pt a"],
  ["/torrents", ".pt-filters > a, .pt-filters summary"],
  ["/torrent/40", ".td-guides a, .td-actionbar button, .td-bookmark," +
    " .td-curate :is(input, select, button)"],
  [uploads, ".pt-review .pt-edit, .pt-pager a[href]"],
];
const variants = [
  [320, "zh-CN", "brand-night"], [390, "zh-CN", "brand"],
  [768, "zh-CN", "brand"], [1440, "zh-CN", "brand-night"],
  [390, "en", "brand"], [320, "en", "brand-night", 2],
];
function measure(nodes) {
  return nodes.map(n => {
    n.scrollIntoView({ block: "center", behavior: "instant" });
    const { x, y, width: w, height: h } = n.getBoundingClientRect();
    const hit = document.elementFromPoint(x + w / 2, y + h / 2);
    return {
      w: +w.toFixed(2), h: +h.toFixed(2),
      hit: n.contains(hit), inside: x >= -0.5 && x + w <= innerWidth + 0.5,
      clipped: n.scrollWidth - n.clientWidth > 1,
    };
  });
}

export async function layout({ open, go, out }) {
  const rows = [];
  const jobs = variants.flatMap(v => targets.filter(([path]) =>
    path !== "/" || v[0] < 768).map(t => [v, t]));
  async function worker() {
    while (jobs.length) {
      const [[w, lang, theme, scale = 1], [path, selector]] = jobs.shift();
      const p = await open(w, lang, theme);
      const row = { w, lang, theme, scale, path };
      rows.push(row);
      const els = p.locator(selector).filter({ visible: true });
      try {
        const ready = path === "/torrent/40" && w < 768
          ? ".td-actionbar .js-td-more" : selector;
        await go(p, path, path === uploads ? ".pgstats" : ready);
        if (scale === 2) await p.addStyleTag({
          content: "html{font-size:200%!important}",
        });
        await els.first().waitFor();
        await p.waitForTimeout(700);
        Object.assign(row, await p.evaluate(() => {
          const root = document.documentElement;
          return {
            themeSeen: root.dataset.theme,
            langSeen: root.lang, font: getComputedStyle(root).fontSize,
            overflow: root.scrollWidth - innerWidth,
            healthClipped: [...document.querySelectorAll(".td-vitals__health")]
              .some(el => el.scrollWidth > el.clientWidth + 1),
          };
        }));
        row.controls = await els.evaluateAll(measure);
        const min = w <= 768 ? 44 : 28;
        row.pass = row.controls.length > 0 &&
          row.controls.every(c => c.hit && c.inside && !c.clipped &&
            c.w >= min && c.h >= min) &&
          row.overflow === 0 && !row.healthClipped && row.themeSeen === theme &&
          row.langSeen.startsWith(lang.split("-")[0]) &&
          (scale !== 2 || row.font === "32px");
        if (w === 320 || !row.pass) {
          await p.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
          const slug = path.split("?")[0].split("/").at(-1) || "home";
          const name = `${lang}-${w}-${slug}`;
          await p.screenshot({ path: resolve(out, name + ".png") });
        }
      } catch (e) {
        row.pass = false;
        row.error = e.message.slice(0, 120);
      } finally {
        await p.close();
      }
    }
  }
  await Promise.all([worker(), worker()]);
  await writeFile(resolve(out, "layout.json"), JSON.stringify(rows, null, 2));
  for (const row of rows.filter(r => !r.pass)) {
    console.log("Inspect:", row.path, row.w, row.lang, row.error);
  }
  return rows.filter(r => !r.pass).length;
}
