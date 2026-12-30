"use client";

/** 审核详情弹窗：照 /torrent/{id} 详情页的核心内容（名称/简介/描述/文件树）
 *  在审核台就地显示，审核员不用另开详情页——弹窗底部直接给「通过/拒绝」按钮。
 *  数据取自 /api/v1/torrents/{id}/aggregate（staff 可读待审/暂缓种）。 */

import { useEffect, useState } from "react";
import { Modal } from "@/components/modal";
import { StatePanel } from "@/components/ui/state-panel";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { formatBytes } from "@/lib/format";
import { Descr } from "@/components/torrent-detail-parts";

interface ReviewAgg {
  torrent: {
    id: number;
    name: string;
    small_descr: string | null;
    size: number;
    seeders: number;
    leechers: number;
    times_completed: number;
    comments: number;
    owner_name: string | null;
    created_at: string;
  };
  detail: {
    descr: string | null;
    numfiles: number;
    mediainfo?: string | null;
    sections?: Record<
      string,
      { name: string; label?: string; values?: string[] }
    >;
  };
  files: { file_index: number; path: string; size: number }[];
}

export function ReviewDetailDialog({
  torrentId, readOnly,
  onClose,
  onApprove,
  onReject,
}: {
  torrentId: number | null;
  readOnly: boolean;
  onClose: () => void;
  onApprove: (id: number) => void;
  onReject: (id: number) => void;
}) {
  const { dict } = useI18n();
  const a = dict.admin as unknown as Record<string, string>;
  const [agg, setAgg] = useState<ReviewAgg | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const open = torrentId !== null;
  // 取数序号：换种子 / 重试时让在途的旧响应作废，不盖掉新一轮结果
  const [seq, setSeq] = useState(0);

  useEffect(() => {
    if (torrentId === null) return;
    let live = true;
    setAgg(null);
    setErr(null);
    api
      .get<ReviewAgg>(`/api/v1/torrents/${torrentId}/aggregate`)
      .then((r) => {
        if (live) setAgg(r);
      })
      .catch((e: unknown) => {
        if (live) setErr(e);
      });
    return () => {
      live = false;
    };
  }, [torrentId, seq]);

  if (!open) return null;
  const t = agg?.torrent;
  const d = agg?.detail;
  const files = agg?.files ?? [];
  const secs = d?.sections ? Object.values(d.sections) : [];
  return (
    <Modal open onClose={onClose} title={a.reviewDetailTitle} size="lg">
      <StatePanel
        loading={!agg && err === null}
        error={agg ? undefined : (err ?? undefined)}
        onRetry={() => setSeq((n) => n + 1)}
        loadingFallback={
          <p className="text-sm text-sub">{a.reviewDetailLoading}</p>
        }
      >
        {t && d && (
        <div className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto">
          <h4 className="text-base font-bold">{t.name}</h4>
          <p className="text-xs text-sub">
            #{t.id} · {formatBytes(t.size)} · ↓{t.seeders} ↑{t.leechers}
            {" "}
            · {t.owner_name ?? "—"}
          </p>
          {t.small_descr && (
            <p className="text-sm">{t.small_descr}</p>
          )}
          {secs.length > 0 && (
            <p className="text-xs text-sub">
              {secs
                .map(
                  (s) =>
                    `${s.label ?? s.name}: ${(s.values ?? []).join(" / ")}`,
                )
                .join(" · ")}
            </p>
          )}
          {d.descr && (
            <section>
              <h5 className="text-xs font-bold">{a.reviewDetailDescr}</h5>
              <Descr text={d.descr} />
            </section>
          )}
          <section>
            <h5 className="text-xs font-bold">
              {a.reviewDetailFiles} ({files.length})
            </h5>
            <ul className="max-h-40 overflow-y-auto text-xs">
              {files.slice(0, 50).map((f) => (
                <li key={f.file_index} className="flex gap-2">
                  <span className="min-w-0 flex-1 truncate">{f.path}</span>
                  <span className="shrink-0 text-sub">
                    {formatBytes(f.size)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          {!readOnly && <div className="flex justify-end gap-2">
            <button
              type="button"
              className="ui-btn ui-btn--primary"
              onClick={() => onApprove(t.id)}
            >
              {a.reviewDetailApprove}
            </button>
            <button
              type="button"
              className="ui-btn ui-btn--danger"
              onClick={() => onReject(t.id)}
            >
              {a.reject}
            </button>
          </div>}
        </div>)}
      </StatePanel>
    </Modal>
  );
}
