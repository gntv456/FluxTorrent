"use client";

import type { RefObject } from "react";
import { FormatPicker } from "./format-picker";
import { useI18n } from "@/i18n/client";
import { useConfirm, AskDialog } from "@/components/ui/use-confirm";
import { FormRow, fieldCls } from "@/components/upload-form-parts";
import { bbcodeToMarkdown } from "@/lib/bbcode-to-md";

/** 发布表单·简介与 BBCode 工具条（从 upload-form.tsx 按域拆出，300 行门禁）：
 *  NP bbcode 口径工具条（颜色/字体/字号/B/I/U/S/链接/图片/引用/代码/表情）
 *  + 简介 textarea。descr 状态与 descrRef 由主表单传入（submit 读取）。 */

export function UploadDescrBlock({
  descr,
  setDescr,
  descrRef,
}: {
  descr: string;
  setDescr: React.Dispatch<React.SetStateAction<string>>;
  descrRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const { dict } = useI18n();
  // P2 清偿：图片 URL 采集（window.prompt 退役 → ConfirmDialog 输入槽）
  const ask = useConfirm();

  // BBCode 工具条（NP bbcode 口径）：包住选区 / 插入
  function bbWrap(open: string, close: string, ph = "") {
    const el = descrRef.current;
    const s = el?.selectionStart ?? descr.length;
    const e = el?.selectionEnd ?? descr.length;
    const sel = descr.slice(s, e) || ph;
    setDescr(descr.slice(0, s) + open + sel + close + descr.slice(e));
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.selectionStart = s + open.length;
      el.selectionEnd = s + open.length + sel.length;
    });
  }
  function bbInsert(txt: string) {
    const el = descrRef.current;
    const s = el?.selectionStart ?? descr.length;
    const e = el?.selectionEnd ?? s;
    setDescr(descr.slice(0, s) + txt + descr.slice(e));
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = s + txt.length;
    });
  }
  const bbBtn = "bb-tool";
  const et = dict.forums3;
  // 色板（NP 颜色面板口径）：色块按钮，点击包住选区。
  // W-36：BBCode 色板是「用户内容词汇」——写进简介的 [color=red] 在
  // 夜间主题也必须是红，不随主题换肤；色值以 CSS 变量集中在 base.css
  // --content-bb-* 层（明暗同值，改色只动令牌层一处）。
  // 第三项 = 色块上的字用深墨：亮色块（橙黄金绿青粉天蓝 + 白）配白字只有 1.38~3.90
  // （2026-12-21 展开态扫描 /upload），改配 bb-ink 墨字后全部 ≥4.54；其余保持白字。
  const BB_COLORS: [string, string, boolean][] = [
    ["--content-bb-ink", dict.upload.bbColorBlack, false],
    ["--content-bb-gray", dict.upload.bbColorGray, false],
    ["--content-bb-white", dict.upload.bbColorWhite, true],
    ["--content-bb-red", dict.upload.bbColorRed, false],
    ["--content-bb-red-deep", dict.upload.bbColorCrimson, false],
    ["--content-bb-orange", dict.upload.bbColorOrange, true],
    ["--content-bb-yellow", dict.upload.bbColorYellow, true],
    ["--content-bb-gold", dict.upload.bbColorGold, true],
    ["--content-bb-green", dict.upload.bbColorGreen, true],
    ["--content-bb-teal", dict.upload.bbColorTeal, true],
    ["--content-bb-blue", dict.upload.bbColorBlue, false],
    ["--content-bb-indigo", dict.upload.bbColorIndigo, false],
    ["--content-bb-purple", dict.upload.bbColorPurple, false],
    ["--content-bb-pink", dict.upload.bbColorPink, true],
    ["--content-bb-brown", dict.upload.bbColorBrown, false],
    ["--content-bb-sky", dict.upload.bbColorSky, true],
  ];
  const BB_EMOJIS = [
    "😄",
    "😂",
    "🥰",
    "😮",
    "😭",
    "😅",
    "😡",
    "👍",
    "🙏",
    "🎉",
    "🔥",
    "❤️",
    "🤔",
    "💯",
    "🍺",
  ];

  return (
    <FormRow label={dict.upload.descr}>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="bb-tools" role="group" aria-label={dict.upload.descr}>
          <FormatPicker
            name="bb-panel"
            title={dict.upload.bbColor}
            label={<>🎨 {dict.upload.bbColor}</>}
            triggerClass={bbBtn}
          >
            <div className="bb-panel bb-colors">
              {BB_COLORS.map(([token, label, darkInk]) => (
                <button
                  key={token}
                  type="button"
                  title={label}
                  className="bb-swatch"
                  style={{
                    background: `var(${token})`,
                    color: darkInk
                      ? "var(--content-bb-ink)"
                      : "var(--content-bb-white)",
                  }}
                  onClick={e => {
                    const css = getComputedStyle(e.currentTarget);
                    const color = css.getPropertyValue(token).trim();
                    bbWrap(`[color=${color}]`, "[/color]");
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </FormatPicker>
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) bbWrap(`[font=${e.target.value}]`, "[/font]");
            }}
            className={bbBtn}
            title={dict.upload.bbFont}
          >
            <option value="">{dict.upload.bbFont}</option>
            <option value="SimSun">{dict.upload.bbFontSimSun}</option>
            <option value="KaiTi">{dict.upload.bbFontKaiTi}</option>
            <option value="SimHei">{dict.upload.bbFontSimHei}</option>
            <option value="serif">Serif</option>
            <option value="monospace">{dict.upload.bbFontMono}</option>
          </select>
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) bbWrap(`[size=${e.target.value}]`, "[/size]");
            }}
            className={bbBtn}
            title={dict.upload.bbSize}
          >
            <option value="">{dict.upload.bbSize}</option>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={`${bbBtn} font-black`}
            onClick={() => bbWrap("[b]", "[/b]")}
            title={et.etBold}
            aria-label={et.etBold}
          >
            B
          </button>
          <button
            type="button"
            className={`${bbBtn} italic`}
            onClick={() => bbWrap("[i]", "[/i]")}
            title={et.etItalic}
            aria-label={et.etItalic}
          >
            I
          </button>
          <button
            type="button"
            className={`${bbBtn} underline`}
            onClick={() => bbWrap("[u]", "[/u]")}
            title={et.etUnderline}
            aria-label={et.etUnderline}
          >
            U
          </button>
          <button
            type="button"
            className={`${bbBtn} line-through`}
            onClick={() => bbWrap("[s]", "[/s]")}
            title={et.etStrike}
            aria-label={et.etStrike}
          >
            S
          </button>
          <button
            type="button"
            className={bbBtn}
            onClick={() => bbWrap("[url]", "[/url]", "https://")}
            title={dict.upload.bbLink}
            aria-label={dict.upload.bbLink}
          >
            🔗
          </button>
          <button
            type="button"
            className={bbBtn}
            title={dict.upload.bbImg}
            aria-label={dict.upload.bbImg}
            onClick={() =>
              ask.open({
                title: dict.upload.bbImg,
                label: dict.upload.bbImg,
                run: (u) => {
                  if (u.trim()) bbInsert(`[img]${u.trim()}[/img]`);
                },
              })
            }
          >
            🖼️
          </button>
          <button
            type="button"
            className={bbBtn}
            onClick={() => bbWrap("[quote]", "[/quote]")}
            title={dict.upload.bbQuote}
            aria-label={dict.upload.bbQuote}
          >
            ❝
          </button>
          <button
            type="button"
            className={bbBtn}
            title={dict.upload.bbCode}
            aria-label={dict.upload.bbCode}
            onClick={() =>
              bbWrap(
                "[code]",
                "[/code]",
                "MediaInfo / General / Complete name …",
              )
            }
          >
            {"</>"}
          </button>
          <FormatPicker
            name="bb-panel"
            title={dict.upload.bbEmoji}
            label="😀"
            triggerClass={bbBtn}
          >
            <div className="bb-panel">
              {BB_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  className="bb-face"
                  onClick={() => bbInsert(em)}
                >
                  {em}
                </button>
              ))}
            </div>
          </FormatPicker>
          {/* 0424 同类站对标：BBCode 一键转 Markdown（转种场景最高频摩擦点） */}
          <button
            type="button"
            className={bbBtn}
            title={dict.upload.bb2mdHint}
            aria-label={dict.upload.bb2mdHint}
            onClick={() => setDescr(bbcodeToMarkdown(descr))}
          >
            ⇄ MD
          </button>
        </div>
        <textarea
          ref={descrRef}
          name="descr"
          aria-label={dict.upload.descr}
          value={descr}
          onChange={(e) => setDescr(e.target.value)}
          placeholder={dict.upload.descrPlaceholder}
          rows={9}
          maxLength={30000}
          className={fieldCls}
        />
        <span className="text-xs text-sub">
          {dict.upload.descrHint} · BBCode:{" "}
          <code>[b][i][color=][size=][url][img][quote][code]</code>
        </span>
      </div>
      <AskDialog {...ask} />
    </FormRow>
  );
}
