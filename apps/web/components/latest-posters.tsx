"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/client";
import { formatBytes } from "@/lib/format";
import { PosterImage } from "@/components/poster-image";
import { getLatestResources, type LatestResources } from "@/lib/home-latest";
import { HomeCategoryGuide, type CategoryLink } from "./home-category-guide";

export interface PosterItem {
  id: number;
  name: string;
  rating: string | null;
  poster: string | null;
  size: number;
  seeders: number;
}

/** 无图或坏图用潮线标记。固定波形取自资源 ID，与热度或做种数无关。 */
function TideMark({ id }: { id: number }) {
  const crest = 8 + (id % 7) * 4;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 48 64"
      className="latest-mark"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
    >
      <circle cx={crest} cy="16" r="5" fill="currentColor" />
      {Array.from({ length: 7 }, (_, i) => (
        <path
          key={i}
          d={`M-4 38 Q${crest} ${14 + i * 2} 26 34 T58 32`}
          transform={`translate(0 ${i * 5})`}
          stroke="currentColor"
          strokeWidth="1.6"
          opacity={1 - i * 0.1}
        />
      ))}
    </svg>
  );
}

/** 只在请求成功且确实为空时引导用户发布或查看断种。 */
export function HomeLatest({
  initial, categories, hasApproved,
}: {
  initial: LatestResources | null;
  categories: CategoryLink[];
  hasApproved: boolean;
}) {
  const { dict } = useI18n();
  const [recovered, setRecovered] = useState<LatestResources | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const result = initial ?? recovered;
  const hiddenDead = result?.hiddenDead == null
    ? hasApproved
    : result.hiddenDead > 0;
  async function retry() {
    setBusy(true);
    try {
      setRecovered(await getLatestResources());
    } catch {
      setRecovered(null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="latest-resources" aria-labelledby="latest-title">
      <div className="latest-heading">
        <h2 id="latest-title">{dict.home.latest}</h2>
        <Link href="/torrents?sort=created">{dict.home.viewAll}</Link>
      </div>
      {!result ? (
        <div className="ux-latest-empty__actions">
          <p role="status">
            {busy ? dict.common.loading : dict.common.loadFailed}
          </p>
          <button
            type="button"
            className="ux-btn"
            disabled={!ready || busy}
            onClick={retry}
          >
            {dict.common.retry}
          </button>
        </div>
      ) : result.items.length ? (
        <LatestPosters items={result.items} />
      ) : (
        <>
          <p className="ux-latest-empty__note">
            {hiddenDead ? dict.torrent.emptyAliveTitle : dict.home.empty}
          </p>
          <HomeCategoryGuide
            categories={categories}
            compact
            includeDead={hiddenDead}
          />
          <div className="ux-latest-empty__actions">
            <Link
              href={hiddenDead ? "/torrents?alive=0" : "/upload"}
              className="ux-btn"
            >
              {hiddenDead
                ? dict.torrent.emptyAliveAction
                : dict.home.emptyAction}
            </Link>
          </div>
        </>
      )}
    </section>
  );
}

/** 每项只有一个键盘停靠点；片名、体积、做种人数不依赖悬停。 */
export function LatestPosters({ items }: { items: PosterItem[] }) {
  const { dict } = useI18n();
  if (!items.length) return null;
  return (
    <ul className="latest-grid">
      {items.map((item) => {
        const rating = Number(item.rating);
        return (
          <li key={item.id}>
            <Link
              href={`/torrent/${item.id}`}
              title={item.name}
              prefetch={false}
              className="poster-card"
            >
              <span className="latest-cover">
                <PosterImage
                  src={item.poster}
                  alt=""
                  size="lg"
                  fallback={<TideMark id={item.id} />}
                />
              </span>
              <span className="latest-info">
                <b>{item.name}</b>
                <span className="latest-details">
                  <span>{formatBytes(item.size)}</span>
                  <span>{dict.torrent.seeding} {item.seeders}</span>
                  {Number.isFinite(rating) && rating > 0 && (
                    <span className="latest-rating">
                      ★ {dict.home.douban} {rating.toFixed(1)}
                    </span>
                  )}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
