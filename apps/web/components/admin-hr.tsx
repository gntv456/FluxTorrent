"use client";

import { INPUT_CARD, INPUT_MD, INPUT_W32 } from "@/lib/ui-classes";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { dateLocale, fmt } from "@/i18n/config";
import { Pager } from "@/components/ui/pager";

/** 第八轮 P1-3：H&R 后台总览（同类站 user/hit-and-runs 口径）
 *  hr_snapshots 全量浏览 + 批量豁免（violated/open → pardoned） */

interface HrRow {
  user_id: number;
  username: string;
  torrent_id: number;
  torrent_name: string | null;
  /** 上传/下载流水取自 snatches 现值，快照存续期间 snatch 可能已被清理 */
  uploaded: number | null;
  downloaded: number | null;
  required_seconds: number;
  seeded_seconds: number;
  deadline: string;
  status: "open" | "satisfied" | "violated" | "pardoned";
  pardoned_name: string | null;
  updated_at: string;
}

const STATUS_KEYS = ["", "open", "satisfied", "violated", "pardoned"];

function fmtHours(sec: number): string {
  return `${(sec / 3600).toFixed(1)}h`;
}

export function AdminHr() {
  const { dict, locale } = useI18n();
  const at = dict.adminHr;
  const [rows, setRows] = useState<HrRow[]>([]);
  const [total, setTotal] = useState(0);
  const [uid, setUid] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [note, setNote] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const flash = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(null), 3000);
  };

  const load = useCallback(async () => {
    const p = new URLSearchParams({ page: String(page), per_page: "20" });
    if (uid.trim()) p.set("uid", uid.trim());
    if (status) p.set("status", status);
    try {
      const r = await api.get<{ rows: HrRow[]; total: number }>(
        `/api/v1/admin/hr/records?${p}`,
      );
      setRows(r.rows);
      setTotal(r.total);
      setSel(new Set());
    } catch (e) {
      flash(e instanceof ApiError ? e.message : dict.adminHr.loadFail);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, status, page]);

  useEffect(() => {
    load();
  }, [load]);

  const key = (r: HrRow) => `${r.user_id}:${r.torrent_id}`;
  const toggle = (r: HrRow) => {
    setSel((prev) => {
      const n = new Set(prev);
      if (n.has(key(r))) n.delete(key(r));
      else n.add(key(r));
      return n;
    });
  };

  async function batchPardon() {
    if (sel.size === 0) return;
    if (!note.trim()) {
      flash(at.pardonNeedNote);
      return;
    }
    setBusy(true);
    try {
      const records = [...sel].map((k) => {
        const [user_id, torrent_id] = k.split(":").map(Number);
        return { user_id, torrent_id };
      });
      const r = await api.post<{ pardoned: number }>(
        "/api/v1/admin/hr/batch-pardon",
        { records, note },
      );
      flash(fmt(at.pardonedMsg, { n: r.pardoned }));
      setNote("");
      await load();
    } catch (e) {
      flash(e instanceof ApiError ? e.message : at.opFail);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {msg && (
        <p className="rounded-[var(--r-md)] bg-sky-soft p-3 text-sm text-ink">
          {msg}
        </p>
      )}
      <section className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs">
          {at.fUid}
          <input
            value={uid}
            onChange={(e) => {
              setUid(e.target.value);
              setPage(1);
            }}
            placeholder={at.qAll}
            className={INPUT_W32}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          {at.fStatus}
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className={INPUT_CARD}
          >
            {STATUS_KEYS.map((v) => (
              <option key={v} value={v}>
                {v === "" ? at.optAll : at.statusLabels[v]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-1 flex-col gap-1 text-xs">
          {at.fNote}
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={at.qNote}
            className={INPUT_MD}
          />
        </label>
        <button
          disabled={busy || sel.size === 0}
          onClick={batchPardon}
          className="min-h-11 rounded-full bg-mint px-5 text-sm font-bold text-[var(--text-on-accent)] disabled:opacity-50"
        >
          {fmt(at.pardonBtn, { n: sel.size })}
        </button>
      </section>
      <table className="nexus-table text-xs">
        <thead>
          <tr>
            <th scope="col" className="colhead w-10"></th>
            <th scope="col" className="colhead">{at.thUser}</th>
            <th scope="col" className="colhead">{at.thTorrent}</th>
            <th scope="col" className="colhead">{at.thUpDown}</th>
            <th scope="col" className="colhead">{at.thRatio}</th>
            <th scope="col" className="colhead">{at.thSeededReq}</th>
            <th scope="col" className="colhead">{at.thRemain}</th>
            <th scope="col" className="colhead">{at.thDeadline}</th>
            <th scope="col" className="colhead">{at.thStatus}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={key(r)}
              className={r.status === "violated" ? "bg-coral/5" : ""}
            >
              <td>
                <label className="ux-check-cell">
                <input
                  type="checkbox"
                  aria-label={key(r)}
                  checked={sel.has(key(r))}
                  onChange={() => toggle(r)}
                  disabled={r.status === "pardoned" || r.status === "satisfied"}
                />
                </label>
              </td>
              <td>
                <a
                  href={`/admin/users/${r.user_id}`}
                  className="font-bold text-link"
                >
                  {r.username}
                </a>
              </td>
              <td className="max-w-[200px] truncate">
                <a href={`/torrent/${r.torrent_id}`} className="text-link">
                  {r.torrent_name ?? `#${r.torrent_id}`}
                </a>
              </td>
              <td className="num">
                {r.uploaded === null || r.downloaded === null
                  ? "—"
                  : `${(r.uploaded / 1024 ** 3).toFixed(1)}G / ${
                      (r.downloaded / 1024 ** 3).toFixed(1)
                    }G`}
              </td>
              <td className="num">
                {r.uploaded === null || r.downloaded === null
                  ? "—"
                  : r.downloaded > 0
                    ? (r.uploaded / r.downloaded).toFixed(2)
                    : "∞"}
              </td>
              <td className="num">
                {fmtHours(r.seeded_seconds)} / {fmtHours(r.required_seconds)}
              </td>
              <td
                className={`num ${r.status === "violated" ? "text-[var(--danger-text)]" : ""}`}
              >
                {Math.max(0, r.required_seconds - r.seeded_seconds) > 0
                  ? fmtHours(r.required_seconds - r.seeded_seconds)
                  : "—"}
              </td>
              <td className="text-sub">
                {new Date(r.deadline).toLocaleDateString(dateLocale(locale))}
              </td>
              <td>
                {r.status === "violated" ? (
                  <span className="text-[var(--danger-text)]">
                    {at.statusLabels.violated}
                  </span>
                ) : r.status === "pardoned" && r.pardoned_name ? (
                  fmt(at.pardonedBy, { name: r.pardoned_name })
                ) : (
                  at.statusLabels[r.status]
                )}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={9} className="py-6 text-center text-sub">
                {at.empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <Pager
        page={page}
        pages={Math.max(1, Math.ceil(total / 20))}
        total={total}
        onStep={setPage}
      />
    </div>
  );
}
