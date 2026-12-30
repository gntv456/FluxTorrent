import type { TorrentListItem, TorrentPage } from "@fluxtorrent/domain-types";
import { paged } from "@/lib/api-client";

/** 显式按发布时间排序，避免默认列表的置顶权重把旧种排在新种前面。 */
export async function getLatestResources() {
  const page = await paged<TorrentListItem, TorrentPage<TorrentListItem>>(
    "/api/v1/torrents", { limit: 12, sort: "created" },
  );
  return {
    hiddenDead: page.hidden_dead,
    items: page.items.map(({ id, name, size, seeders, rating, poster }) => ({
      id, name, size, seeders, rating: rating ?? null, poster: poster ?? null,
    })),
  };
}

export type LatestResources = Awaited<ReturnType<typeof getLatestResources>>;
