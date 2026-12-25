"use client";

import { Fragment, useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { ErrorPanel } from "@/components/ui/error-panel";
import {
  EventDetailRow,
  type CheatEventRow,
} from "./cheat-event-detail-row";
import { groupByUser } from "./cheat-events-group";

export type { CheatEventRow } from "./cheat-event-detail-row";

/**
 * 作弊事件待办（0367 起兼任「开案入口」）：未处置事件默认展示，
 * 可切换看已处置历史；展开后每条事件仍按自己的 id 处置/开案。
 * 从 cheater-box.tsx 拆出（300 行门禁）。
 */
export function CheatEventsTable() {
  const { dict, locale } = useI18n();
  const t = dict.cheaterbox;
  const [events, setEvents] = useState<CheatEventRow[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [acting, setActing] = useState<number | null>(null);
  const [err, setErr] = useState<unknown>(null);
  // 折叠 key 是 user:{id} 或 system:{agent}（user_id=0 不是真人）
  const [open, setOpen] = useState<Set<string>>(new Set());

  const loadEvents = (done: boolean) => {
    setEvents(null);
    setTotal(null);
    setErr(null);
    const status = done ? "done" : "pending";
    const query = done
      ? `/api/v1/admin/cheat-events?status=${status}&limit=50`
      : `/api/v1/admin/cheat-events?status=${status}&grouped=1`;
    api
      .get<{ items: CheatEventRow[]; total?: number }>(
        query,
      )
      .then((r) => {
        setEvents(r.items);
        setTotal(r.total ?? null);
      })
      .catch((e) => setErr(e));
  };

  useEffect(() => {
    loadEvents(false);
  }, []);

  const resolveEvent = (id: number, resolved: boolean) => {
    setActing(id);
    api
      .post("/api/v1/admin/cheat-events/resolve", { id, resolved })
      .then(() => loadEvents(showDone))
      .catch(() => setActing(null))
      .finally(() => setActing(null));
  };

  /** 开案（0367 M1）：duplicate = 该用户已有进行中案件，静默刷新即可 */
  const openCase = (id: number) => {
    setActing(id);
    api
      .post("/api/v1/admin/cheat-cases/open", { event_id: id })
      .then(() => loadEvents(showDone))
      .catch(() => setActing(null))
      .finally(() => setActing(null));
  };

  const th = "px-3 py-2 text-left text-xs font-bold whitespace-nowrap";
  const td = "px-3 py-2 text-sm align-middle";

  return (
    <>
      {/* 作弊事件待办（处置即出队并进准确率统计；收益仅随案件停权变化） */}
      <div className="mt-2 mb-1 flex items-center justify-between">
        <h3 className="text-sm font-bold text-ink">{t.eventsTitle}</h3>
        <button
          type="button"
          className="text-xs text-[var(--compat-orange-dark)] hover:underline"
          onClick={() => {
            const next = !showDone;
            setShowDone(next);
            loadEvents(next);
          }}
        >
          {showDone ? t.viewPending : t.viewDone}
        </button>
      </div>
      <p className="mb-2 text-xs text-sub">{t.eventsNote}</p>
      {err !== null ? (
        <ErrorPanel error={err} onRetry={() => loadEvents(showDone)} />
      ) : events === null ? (
        <p className="funbox__empty">…</p>
      ) : events.length === 0 ? (
        <p className="funbox__empty">{t.eventsEmpty}</p>
      ) : (
        <div className="mb-4 overflow-x-auto">
          {total !== null && (
            <p className="mb-1 text-xs text-sub">
              {t.groupCount.replace("{n}", String(total))}
            </p>
          )}
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-soft)]">
                <th className={th}>{t.colEventUser}</th>
                <th className={th}>{t.colEventKind}</th>
                <th className={th}>{t.colEventHits}</th>
                <th className={th}>{t.colEventReason}</th>
                <th className={th}>{t.colEventTime}</th>
                <th className={th} aria-hidden="true" />
              </tr>
            </thead>
            <tbody>
              {groupByUser(events).map((g) => {
                const isOpen = open.has(g.key);
                const kindsText = Object.entries(g.kinds)
                  .map(([k, n]) => `${k} ×${n}`)
                  .join(" · ");
                return (
                  <Fragment key={g.key}>
                    {/* 组行：真实用户一行一个；系统事件按 agent 分开 */}
                    <tr
                      className={
                        "border-b border-dashed " +
                        "border-[var(--border-soft)]"
                      }
                    >
                      <td className={td}>
                        {g.isSystem ? (
                          <span className="font-bold text-sub">
                            <code>{g.events[0].agent}</code>
                          </span>
                        ) : (
                          <a
                            className={
                              "font-bold text-[var(--compat-orange-dark)] " +
                              "hover:underline"
                            }
                            href={`/users/${g.user_id}`}
                          >
                            {g.username ?? `#${g.user_id}`}
                          </a>
                        )}
                      </td>
                      <td className={td}>
                        <code
                          className="rounded bg-[var(--bg-soft)] px-1 text-xs"
                        >
                          {kindsText}
                        </code>
                      </td>
                      <td className={td}>{g.hits}</td>
                      <td className={`${td} max-w-[320px] text-xs text-sub`}>
                        {t.groupCount.replace("{n}", String(g.events.length))}
                      </td>
                      <td
                        className={
                          `${td} whitespace-nowrap text-xs ` +
                          "text-[var(--text-faint)]"
                        }
                      >
                        {new Date(g.last_seen).toLocaleString(locale)}
                      </td>
                      <td className={`${td} whitespace-nowrap`}>
                        <button
                          type="button"
                          className={
                            "text-xs font-bold " +
                            "text-[var(--compat-orange-dark)] hover:underline"
                          }
                          aria-expanded={isOpen}
                          onClick={() =>
                            setOpen((prev) => {
                              const next = new Set(prev);
                              if (next.has(g.key)) {
                                next.delete(g.key);
                              } else {
                                next.add(g.key);
                              }
                              return next;
                            })
                          }
                        >
                          {isOpen ? t.groupCollapse : t.groupExpand}
                        </button>
                      </td>
                    </tr>
                    {/* 明细行：仅展开时渲染，每条操作仍用 e.id */}
                    {isOpen &&
                      g.events.map((e) => (
                        <EventDetailRow
                          key={e.id}
                          e={e}
                          acting={acting}
                          t={t}
                          locale={locale}
                          onResolve={resolveEvent}
                          onOpenCase={openCase}
                        />
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
