/**
 * 种子列表的三种「种子粒度」视图（卡片 / 海报墙 / 表格）。
 *
 * 作品聚合（group=1）是正交的编排轴，走 TorrentWorks；这里只负责
 * 不聚合时的展示形态。纯呈现：数据仍是列表接口那一份。
 */

import type { TorrentListItem } from "@fluxtorrent/domain-types";
import type { Dict } from "@/i18n/zh-CN";
import { TorrentCards } from "./torrents-cards";
import { TorrentPosters } from "./torrents-posters";
import { TorrentsTableView } from "./torrents-table-view";
import type { TorrentsSP, TorrentView } from "./torrents-utils";

export function TorrentListViews({
  view,
  items,
  dict,
  sp,
  withParam,
  toggleSort,
  catIcons,
  colors,
  catNames,
  hiddenCols,
  itemActions,
  extraHead,
}: {
  /** 种子粒度视图（作品聚合不在这里，它走 TorrentWorks） */
  view: TorrentView;
  items: TorrentListItem[];
  dict: Dict;
  sp: TorrentsSP;
  withParam: (sp: TorrentsSP, key: string, value: string | undefined) => string;
  toggleSort: (cur: string | undefined, key: string) => string | undefined;
  catIcons: Record<number, string>;
  colors: Record<number, string>;
  /** {category_id: 分类名}（海报墙左上角标用） */
  catNames?: Record<number, string>;
  hiddenCols: Set<string>;
  itemActions?: Record<number, React.ReactNode>;
  /** 桌面表格操作列的表头 */
  extraHead?: React.ReactNode;
}) {
  if (view === "card") {
    return (
      <TorrentCards
        items={items}
        dict={dict}
        colors={colors}
        itemActions={itemActions}
      />
    );
  }
  if (view === "poster") {
    return (
      <TorrentPosters
        items={items}
        dict={dict}
        colors={colors}
        catNames={catNames}
        itemActions={itemActions}
      />
    );
  }
  return (
    <TorrentsTableView
      dict={dict}
      sp={sp}
      items={items}
      withParam={withParam}
      toggleSort={toggleSort}
      catIcons={catIcons}
      catColors={colors}
      hiddenCols={hiddenCols}
      itemActions={itemActions}
      extraHead={extraHead}
    />
  );
}
