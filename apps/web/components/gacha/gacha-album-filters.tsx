"use client";

/**
 * 卡册筛选条拆件（gacha-stage 行数门 2171 贴顶，净增只许落拆出件）：
 * 原 alb-bar 一个块整体搬入——系列行 + 稀有度 chips + 搜索框。
 *
 * 系列词表来自 GET /gacha/series（repo::gacha_series，0532）；卡绑定走
 * cards/me 下发的 seriesValue 透传列。两个过滤维度相与（AND），在主组件
 * 的 filteredAlbum 上各有一条判据。系列计数是「已点亮/全档」进度（n/total），
 * 稀有度 chips 维持原口径（owned = !locked）。只渲染有卡的系列——零绑定
 * 词表不出 chip，站长建空系列不产生噪音；系列 chip 再点一次取消筛选。
 */
import { useEffect } from "react";
import { useI18n } from "@/i18n/client";
import { familyOf } from "@/components/gacha/gacha-card";
import { stageCopy } from "@/i18n/gacha-stage/stage-copy";
import { Icon } from "@/components/gacha/gacha-icons";
import type {
  StageAlbumRow,
  StageRarity,
  StageSeries,
} from "@/components/gacha/stage-types";

export function AlbumFilterBar({
  albumList,
  series,
  rarities,
  filter,
  setFilter,
  seriesSel,
  setSeriesSel,
  query,
  setQuery,
}: {
  albumList: StageAlbumRow[];
  series: StageSeries[];
  rarities: StageRarity[];
  filter: string;
  setFilter: (k: string) => void;
  seriesSel: number;
  setSeriesSel: (id: number) => void;
  query: string;
  setQuery: (q: string) => void;
}) {
  const { locale } = useI18n();
  const t = stageCopy(locale);
  /* 稀有度 → 家族（与主组件 rarityFam 同一套：stars 不足按 key 兜底） */
  const famOf = (r?: string | null) => {
    const m = rarities.find((x) => x.key === r);
    return familyOf(r ?? "N", m?.stars ?? 1);
  };
  /* 系列名跟 locale：nameI18n 缺该语种回落 name（同卡名口径） */
  const seriesName = (s: StageSeries) =>
    (s.nameI18n && s.nameI18n[locale]) || s.name;

  const seriesChips = series
    .map((s) => {
      const rows = albumList.filter((x) => x.card.seriesValue === s.id);
      if (!rows.length) return null;
      const owned = rows.filter((x) => !x.locked).length;
      return { id: s.id, label: seriesName(s), n: `${owned}/${rows.length}` };
    })
    .filter((x): x is { id: number; label: string; n: string } => x != null);

  /* 孤儿筛选自愈：选中系列被解绑/禁用后 chip 消失，残留 seriesSel 会把卡册
   * 筛成全空且无 chip 可取消——chips 里找不到选中 id 就自动归零 */
  useEffect(() => {
    if (seriesSel && !seriesChips.some((c) => c.id === seriesSel)) {
      setSeriesSel(0);
    }
  }, [seriesChips, seriesSel, setSeriesSel]);

  const chips: Array<{ key: string; label: string; n: number }> = [
    { key: "all", label: t.all, n: albumList.length },
    {
      key: "SSR",
      label: "SSR",
      n: albumList.filter((x) => famOf(x.card.rarity) === "SSR" && !x.locked)
        .length,
    },
    {
      key: "SR",
      label: "SR",
      n: albumList.filter((x) => famOf(x.card.rarity) === "SR" && !x.locked)
        .length,
    },
    {
      key: "R",
      label: "R",
      n: albumList.filter((x) => famOf(x.card.rarity) === "R" && !x.locked)
        .length,
    },
    {
      key: "locked",
      label: t.locked,
      n: albumList.filter((x) => x.locked).length,
    },
  ];

  return (
    <div className="alb-bar">
      {seriesChips.map((s) => (
        <button
          key={`sv-${s.id}`}
          type="button"
          className={`chip${seriesSel === s.id ? " on" : ""}`}
          onClick={() => setSeriesSel(seriesSel === s.id ? 0 : s.id)}
        >
          {s.label} <i>{s.n}</i>
        </button>
      ))}
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          className={`chip${filter === c.key ? " on" : ""}`}
          onClick={() => setFilter(c.key)}
        >
          {c.label} <i>{c.n}</i>
        </button>
      ))}
      <label className="search">
        <Icon name="search" size={12} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.search}
          aria-label={t.search}
        />
      </label>
    </div>
  );
}
