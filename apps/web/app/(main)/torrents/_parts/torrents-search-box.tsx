/**
 * 种子列表页搜索盒（从 app/(main)/torrents/page.tsx 按域拆出）：
 * TorrentsSearchBox = 常驻搜索行 + 已选条件摘要条 + 折叠高级面板外壳；
 * 0118 语义分组卡片在 ./torrents-adv-groups.tsx。
 * 无 hooks：保持 server component，数据由页面注入。
 */

import type { Dict } from "@/i18n/zh-CN";
import type {
  SectionDictRow,
  SectionKindMeta,
  TorrentsSP,
} from "./torrents-utils";
import type { TorrentChip } from "./torrents-chips";
import { emptyClearHref } from "./torrents-empty-context";
import { TorrentsAdvGroups } from "./torrents-adv-groups";
import { TorrentsAdvGroupsTail } from "./torrents-adv-groups-tail";
import { AdvGear } from "./torrents-adv-gear";
import { SearchSuggest } from "./search-suggest";
import { AdvCollapseButton } from "./adv-collapse-button";
import { AdvDetails } from "./adv-details";

const SEARCH_FORM_FIELDS = new Set([
  "group", "view", "limit", "search", "search_area", "search_mode",
  "p", "cursor", "dir", "adv",
]);

export interface TorrentsSearchBoxProps {
  dict: Dict;
  sp: TorrentsSP;
  categories: { id: number; label: string }[];
  /** 分类图标键 / 分类色（分类 chip 图标位；0166/0183 下发数据的透传。
   *  可选：缺省即不上图标，纯文本 chip 兜底） */
  catIcons?: Record<number, string>;
  catColors?: Record<number, string>;
  tags: { id: number; name: string; kind: string }[];
  /** 平行数组（0160 P2）：与 tags 下标对齐 'attribute'|'content'；缺省全 attribute */
  tagGroups?: string[];
  secDict: Record<string, SectionDictRow[]> | null;
  dimKinds: SectionKindMeta[];
  selectedCats: Set<number>;
  chips: TorrentChip[];
  advancedOpen: boolean;
  /** true（默认访问）= 服务端未渲染面板 body（首屏瘦身）；展开走 adv=1 取内容 */
  advLazy: boolean;
  nonSearchChips: number;
  showImdb: boolean;
  withParam: (sp: TorrentsSP, key: string, value: string | undefined) => string;
}

export function TorrentsSearchBox(props: TorrentsSearchBoxProps) {
  const {
    dict,
    sp,
    categories,
    catIcons,
    catColors,
    tags,
    tagGroups,
    secDict,
    dimKinds,
    selectedCats,
    chips,
    advancedOpen,
    advLazy,
    nonSearchChips,
    showImdb,
    withParam,
  } = props;
  const t2 = dict.torrents2;
  const resetHref = emptyClearHref(sp);
  // 折叠态没有筛选控件，提交关键词时仍须带回当前筛选。展开后
  // 同名参数由实际控件提交；旧年级链接没有控件，继续保留。
  const hiddenFilters = Object.entries(sp).filter(([key, value]) =>
    value && (
      advLazy ? !SEARCH_FORM_FIELDS.has(key) : key === "grade_id"
    ),
  );

  return (
    <form action="/torrents" method="get" className="torrent-search-box">
      {/* 表单只提交自身字段：编排/视图/条数是展示态，提交搜索时原样带回，
          否则聚合/卡片墙一应用筛选就掉回默认视图。 */}
      {sp.group === "1" && (
        <input type="hidden" name="group" value="1" />
      )}
      {sp.view && <input type="hidden" name="view" value={sp.view} />}
      {sp.limit && (
        <input type="hidden" name="limit" value={sp.limit} />
      )}
      {hiddenFilters.map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {/* ── 常驻搜索行 ── */}
      <div className="tsb-bar">
        <label className="tsb-field tsb-field--scope">
          <span className="tsb-field__label">{t2.scope}</span>
          <select
            name="search_area"
            defaultValue={sp.search_area ?? "0"}
            aria-label={t2.scope}
          >
            <option value="0">{t2.areaTitle}</option>
            <option value="1">{t2.areaDescr}</option>
            <option value="3">{t2.areaUploader}</option>
            <option value="5">{t2.areaFiles}</option>
            {/* IMDb 范围随站点元数据源显隐（与上传页条目输入同口径） */}
            {showImdb && <option value="4">IMDb</option>}
          </select>
        </label>
        <label htmlFor="searchinput" className="sr-only">
          {t2.searchTitle}
        </label>
        <input
          id="searchinput"
          name="search"
          type="text"
          className="tsb-input"
          defaultValue={sp.search}
          placeholder={t2.keywordPh}
          aria-label={t2.searchTitle}
          autoComplete="off"
          data-autofocus
        />
        {/* 联想下拉（0283 P0-2）：overlay 定位挂在输入框下方，不改表单语义 */}
        <SearchSuggest />
        <label className="tsb-field tsb-field--mode">
          <span className="tsb-field__label">{t2.mode}</span>
          <select
            name="search_mode"
            defaultValue={sp.search_mode ?? "0"}
            aria-label={t2.mode}
          >
            <option value="0">{t2.modeAnd}</option>
            <option value="2">{t2.modeExact}</option>
          </select>
        </label>
        <button
          type="submit"
          className="brand-button tsb-submit"
          data-ux-event="search_submit"
        >
          {t2.searchBtn}
        </button>
        {/* 高级搜索触发器：紧跟「给我搜」之后的小齿轮按钮（同类站口径），
            点击开合下方 details 面板（client 组件内 document.getElementById） */}
        <AdvGear label={t2.advanced} badge={nonSearchChips} />
      </div>

      {/* ── 已选条件摘要（可单个移除） ── */}
      {chips.length > 0 && (
        <div className="tsb-active">
          <span className="tsb-active__title">{t2.activeTitle}</span>
          <div className="tsb-active__list">
            {chips.map((c) => (
              <a
                key={c.id}
                href={c.href}
                className="tsb-active__chip"
                title={t2.removeFilter}
              >
                <span>{c.text}</span>
                <span className="tsb-active__x" aria-hidden="true">
                  ×
                </span>
              </a>
            ))}
          </div>
          <a href={resetHref} className="tsb-active__clear">
            {t2.clearAll}
          </a>
        </div>
      )}

      {/* ── 高级搜索面板（0147：触发入口只剩常驻行的齿轮按钮，原 summary
            整行隐藏——details 仅作开合容器；有筛选条件时默认展开）。
            IA-4（W-20）：面板头补「已选 N 项」计数徽标 + 一键收起钮——
            展开多组筛选后不用再滚回顶部找齿轮。
            受控壳 AdvDetails：软导航（换 URL）后按服务端判定回收/重开，
            手开的 DOM 状态不再跨导航粘滞（2026-11-09）。 */}
      <AdvDetails open={advancedOpen} lazy={advLazy}>
        <summary className="tsb-adv__summary" title={t2.advanced}>
          <span className="tsb-adv__icon" aria-hidden="true">
            ⚙
          </span>
          <span>{t2.advanced}</span>
          {nonSearchChips > 0 && (
            <span
              className="tsb-adv__badge"
              aria-label={t2.advSelected.replace("{n}", String(nonSearchChips))}
            >
              {nonSearchChips}
            </span>
          )}
        </summary>
        <div className="tsb-adv__body">
          {advLazy ? (
            /* 懒面板（2026-11-27 首屏瘦身）：386 个筛选 chip 占 payload
               ~150KB，默认访问不下发；展开时 AdvDetails 带 adv=1 硬导航，
               服务端按该信号渲染完整面板（advAutoOpen 对 adv=1 恒开） */
            <p className="tsb-adv__hint">{t2.advHint}</p>
          ) : (
            <>
          <div className="tsb-adv__head">
            <p className="tsb-adv__hint">{t2.advHint}</p>
            {/* onClick 抽到客户端组件 AdvCollapseButton：本文件是 server
                component，内联事件会让整页 /torrents 落进 RSC 错误边界 */}
            <AdvCollapseButton label={t2.advCollapse} />
          </div>

          <TorrentsAdvGroups
            dict={dict}
            sp={sp}
            categories={categories}
            catIcons={catIcons}
            catColors={catColors}
            tags={tags}
            secDict={secDict}
            dimKinds={dimKinds}
            selectedCats={selectedCats}
            withParam={withParam}
          />

          <TorrentsAdvGroupsTail
            dict={dict}
            sp={sp}
            categories={categories}
            tags={tags}
            tagGroups={tagGroups}
            secDict={secDict}
            dimKinds={dimKinds}
            selectedCats={selectedCats}
            withParam={withParam}
          />

          {/* 面板操作条 */}
          <div className="tsb-actions">
            <a href={resetHref} className="tsb-reset">
              {t2.advReset}
            </a>
            <button type="submit" className="brand-button">
              {t2.advApply}
            </button>
          </div>
            </>
          )}
        </div>
      </AdvDetails>
    </form>
  );
}
