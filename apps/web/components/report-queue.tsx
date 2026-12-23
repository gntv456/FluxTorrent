"use client";

/**
 * 举报处理队列（IA v2.6，2026-12-23 从 /reports 的 ReportBox 拆出）：
 * 作弊者工作台 /cheaterbox 的第六个面板。
 *
 * 举报的「提交」已收进信箱（/mail?compose=report）；这一半是带状态的处置
 * 队列，与事件 / 案件 / 观察名单同类，归工作台。表格与动作一字未改——
 * claimed_by / priority / sla 这些列的接线是下一批。
 */

import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";

interface ReportRow {
  id: number;
  reporter_id: number;
  ref_type: string;
  ref_id: number;
  reason: string;
  created_at: string;
}

export function ReportQueue() {
  const { dict, locale } = useI18n();
  const t = dict.reportbox;
  const u = dict.usertools;
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [noPerm, setNoPerm] = useState(false);
  // P-610：队列取数失败不能演成「队列为空」——管理组会以为没人举报
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailed(false);
    api
      .get<ReportRow[]>("/api/v1/admin/reports")
      .then(setRows)
      .catch((e) => {
        // 后端 Forbidden 的信封码是 2003；403 只是 HTTP 状态（P-501）。
        if (e instanceof ApiError && e.code === 2003) {
          setNoPerm(true);
        } else {
          setRows([]);
          setFailed(true);
        }
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function resolve(id: number) {
    setBusy(true);
    try {
      await api.post("/api/v1/admin/reports/resolve", { report_id: id });
      setMsg(t.resolveOk);
      load();
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : dict.common.networkError);
    } finally {
      setBusy(false);
    }
  }

  const typeLabel = (k: string) =>
    k === "torrent"
      ? u.rtTorrent
      : k === "user"
        ? u.rtUser
        : k === "comment"
          ? u.rtComment
          : k === "subtitle"
            ? u.rtSubtitle
            : k === "forum"
              ? u.rtForum
              : k;

  const targetLink = (r: ReportRow) =>
    r.ref_type === "torrent"
      ? `/torrent/${r.ref_id}`
      : r.ref_type === "user"
        ? `/users/${r.ref_id}`
        : null;

  const th = "px-3 py-2 text-left text-xs font-bold whitespace-nowrap";
  const td = "px-3 py-2 text-sm align-middle";

  if (noPerm) return <p className="funbox__empty">{t.noPerm}</p>;
  if (rows === null) return <p className="funbox__empty">…</p>;
  if (failed) return <p className="funbox__empty">{dict.common.loadFailed}</p>;
  if (rows.length === 0) return <p className="funbox__empty">{t.queueEmpty}</p>;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-soft)]">
              <th className={th}>{t.colReporter}</th>
              <th className={th}>{t.colType}</th>
              <th className={th}>{t.colTarget}</th>
              <th className={th}>{t.colReason}</th>
              <th className={th}>{t.colTime}</th>
              <th className={th} aria-hidden="true" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.id}
                className="border-b border-dashed border-[var(--border-soft)]"
              >
                <td className={td}>#{r.reporter_id}</td>
                <td className={td}>{typeLabel(r.ref_type)}</td>
                <td className={td}>
                  {targetLink(r) ? (
                    <a className="hover:underline" href={targetLink(r)!}>
                      {r.ref_type === "user" ? u.rtUser : u.rtTorrent} #
                      {r.ref_id}
                    </a>
                  ) : (
                    `#${r.ref_id}`
                  )}
                </td>
                <td className={`${td} max-w-[280px] break-words`}>
                  {r.reason}
                </td>
                <td
                  className={`${td} whitespace-nowrap text-xs ` +
                    "text-[var(--text-faint)]"}
                >
                  {new Date(r.created_at).toLocaleString(locale)}
                </td>
                <td className={td}>
                  <button
                    type="button"
                    className={
                      "min-h-11 rounded-full border border-line px-4 " +
                      "text-xs font-bold disabled:opacity-50"
                    }
                    disabled={busy}
                    onClick={() => void resolve(r.id)}
                  >
                    {t.resolve}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {msg && <p className="funbox__msg">{msg}</p>}
    </>
  );
}
