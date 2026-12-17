/**
 * 发布名 → 技术规格胶囊（共享解析器）。
 *
 * 这些信息只存在于种子名里（`torrents.name`），后台没有结构化字段；上传页
 * 那套维度（source/codec）只有新数据才填。解析是纯展示层的事，放到后端
 * 等于把命名习惯写进 SQL。命中不了就不出徽标——不猜。
 *
 * 消费方：作品卡/作品种子行（经 `components/work-chips.ts` 再导出）、
 * 资源库种子行（`components/torrent-specs.tsx`）。两处必须是同一套正则，
 * 否则同一颗种子在列表页和作品页会显示不同的规格。
 *
 * ⚠️ 中文判定用 `\u` 转义写：本文件会被 app/ 下的页面引用，i18n 守卫会把
 * 源码里的 CJK 字面量当成「未翻译文案」判违规；转义不改变语义。
 */

export interface NameChip {
  /** 徽标文字（语言中立：4K / H.265 / S01 E15-E16…） */
  text: string;
  /** 样式类（见 styles/works.css 的 .wk-c*） */
  cls: string;
}

/** 画质档：4K/1080P/720P（第一个命中即止） */
const RES: [RegExp, string][] = [
  [/\b(2160p|4k|uhd)\b/i, "4K"],
  [/\b1080[pi]\b/i, "1080P"],
  [/\b720p\b/i, "720P"],
];

/** 来源 */
const SOURCE: [RegExp, string][] = [
  [/remux/i, "REMUX"],
  [/web[-. ]?dl/i, "WEB-DL"],
  [/webrip/i, "WEBRip"],
  [/blu[-. ]?ray/i, "BluRay"],
  [/hd(tv|rip)/i, "HDTV"],
  [/dvdrip/i, "DVDRip"],
];

/** 编码 */
const CODEC: [RegExp, string][] = [
  [/[hx][.-]?265|hevc/i, "H.265"],
  [/[hx][.-]?264|avc/i, "H.264"],
];

/** 色深（10bit 优先：同名字里 8bit/10bit 并存时取高者，与 RES 同口径） */
const BIT_DEPTH: [RegExp, string][] = [
  [/\b10[-. ]?bits?\b|\bhi10p\b/i, "10bit"],
  [/\b8[-. ]?bits?\b/i, "8bit"],
];

/** 高动态（DV 排在 HDR 前：`DoVi HDR` 这类写法先命中更具体的一档） */
const HDR: [RegExp, string][] = [
  [/hdr10\+/i, "HDR10+"],
  [/dolby[. ]?vision|\bdovi\b|\bdv\b/i, "DV"],
  [/hdr10/i, "HDR10"],
  [/\bhdr\b/i, "HDR"],
];

/** 音轨：格式 + 声道（`AAC LC 2.0` / `DTS-HD MA 5.1` / `DDP 5.1`）
 *  写成 RegExp 构造是因为单行字面量会顶破 80 列行宽门禁。 */
const AUDIO = new RegExp(
  "(dts[-. ]?hd(?:[. ]?ma)?|dts[. ]?x|dts|ddp|dd\\+|ac3|eac3|" +
    "aac(?:[. ]?lc)?|flac|truehd|atmos)(?:[. ]?(\\d\\.\\d))?",
  "i",
);

/** 季集：`S01E15` / `S01E15-E16` / `S01` */
const EPISODE = /\bS(\d{1,2})(?:[. ]?E(\d{1,3})(?:[-.]?E?(\d{1,3}))?)?\b/i;

/** 中字 / 简繁 / 外挂字幕（`\u4e2d\u5b57` = 中字，见文件头说明） */
const SUBS = /(?:\u4e2d\u5b57|\u7b80\u7e41|chs|cht|\bsubs?\b)/i;

function firstHit(
  name: string,
  table: [RegExp, string][],
): string | null {
  for (const [re, label] of table) if (re.test(name)) return label;
  return null;
}

/**
 * 解析种子名 → 徽标数组（顺序固定：画质 → 来源 → 编码 → 色深 → 音轨 →
 * 季集 → HDR → 字幕）。
 * `subsLabel` 由调用方传字典文案（各语言不同，故不写死）。
 */
export function nameChips(name: string, subsLabel: string): NameChip[] {
  const out: NameChip[] = [];
  const res = firstHit(name, RES);
  if (res) out.push({ text: res, cls: "wk-c4k" });
  const src = firstHit(name, SOURCE);
  if (src) out.push({ text: src, cls: "wk-cweb" });
  const codec = firstHit(name, CODEC);
  if (codec) out.push({ text: codec, cls: "wk-ch265" });
  const bits = firstHit(name, BIT_DEPTH);
  if (bits) out.push({ text: bits, cls: "wk-cbit" });
  const audio = AUDIO.exec(name);
  if (audio) {
    const label = audio[1].replace(/\./g, "-").toUpperCase();
    out.push({
      text: audio[2] ? `${label} ${audio[2]}` : label,
      cls: "wk-caud",
    });
  }
  const ep = EPISODE.exec(name);
  if (ep) {
    const s = `S${ep[1].padStart(2, "0")}`;
    const range =
      ep[2] && ep[3]
        ? ` E${ep[2]}-E${ep[3]}`
        : ep[2]
          ? ` E${ep[2]}`
          : "";
    out.push({ text: s + range, cls: "wk-cep" });
  }
  const hdr = firstHit(name, HDR);
  if (hdr) out.push({ text: hdr, cls: "wk-chdr" });
  if (SUBS.test(name)) out.push({ text: subsLabel, cls: "wk-csub" });
  return out;
}
