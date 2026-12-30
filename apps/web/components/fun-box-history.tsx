"use client";

import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";

import type { FunItem } from "./fun-box";

/** 趣味盒前台·历史列表（从 components/fun-box.tsx 按域拆出）：
 *  「更多」折叠区 + 逐条恢复/禁止/删除。 */

export function FunHistory({
  busy,
  history,
  showMore,
  setShowMore,
  setStatus,
  remove,
}: {
  busy: boolean;
  history: FunItem[];
  showMore: boolean;
  setShowMore: React.Dispatch<React.SetStateAction<boolean>>;
  setStatus: (id: number, status: "banned" | "normal") => void;
  remove: (id: number) => void;
}) {
  const i18n = useI18n();
  const t = i18n.dict.funbox;
  if (!history.length) return null;

  return (
    <>
      <button
        type="button"
        className="funbox__more-toggle min-h-11"
        aria-expanded={showMore}
        onClick={() => setShowMore((v) => !v)}
      >
        {showMore ? "▴ " + t.collapse : `▾ ${t.more} (${history.length})`}
      </button>
      {showMore && (
        <ul className="funbox__history">
          {history.map((h) => (
            <li
              key={h.id}
              className={h.status === "banned" ? "is-banned" : undefined}
            >
              <div className="funbox__history-main wrap-anywhere">
                <strong>{h.title}</strong>
                {/* 配图缩略（0543）：有图时标题旁小图预览 */}
                {h.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={h.image_url}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="funbox__thumb"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                  />
                )}
                <span className="funbox__history-meta">
                  {h.username ?? "—"} ·{" "}
                  {new Date(h.added).toLocaleDateString(
                    dateLocale(i18n.locale),
                  )} · 😂{" "}
                  {h.fun_votes ?? 0} / 😑 {h.dull_votes ?? 0}
                  {h.status === "banned" && ` · ${t.bannedTag}`}
                </span>
              </div>
              <div className="funbox__acts">
                {h.can_moderate &&
                  (h.status === "banned" ? (
                    <button
                      type="button"
                      className="cmgmt-act cmgmt-act--ok"
                      disabled={busy}
                      onClick={() => setStatus(h.id, "normal")}
                    >
                      {t.restore}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cmgmt-act cmgmt-act--danger"
                      disabled={busy}
                      onClick={() => setStatus(h.id, "banned")}
                    >
                      {t.ban}
                    </button>
                  ))}
                {(h.mine || h.can_moderate) && (
                  <button
                    type="button"
                    className="cmgmt-act cmgmt-act--danger"
                    disabled={busy}
                    onClick={() => remove(h.id)}
                  >
                    {t.delete}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
