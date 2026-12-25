"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { dateLocale, fmt } from "@/i18n/config";
import { Modal } from "@/components/modal";
import {
  TrackerForm,
  blankTrackerDraft,
  type TrackerDraft,
} from "./admin-trackers-form";

/** 第八轮 P3-16：Tracker URL 管理（NexusPHP tracker_urls 口径）
 *  多 announce 地址：默认位 / 启用 / 优先级。
 *  新建/编辑表单收进 Modal（表单拆至 ./admin-trackers-form.tsx）。 */

export interface TrackerUrlRow {
  id: number;
  url: string;
  is_default: boolean;
  enabled: boolean;
  priority: number;
  updated_at: string;
}

export function AdminTrackers() {
  const { dict, locale } = useI18n();
  const at = dict.adminTrackers;
  const [rows, setRows] = useState<TrackerUrlRow[]>([]);
  const [edit, setEdit] = useState<TrackerDraft>(blankTrackerDraft);
  const [formOpen, setFormOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const msgTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearFlash() {
    if (msgTimer.current) clearTimeout(msgTimer.current);
    msgTimer.current = null;
    setMsg(null);
  }

  function flash(m: string) {
    setMsg(m);
    if (msgTimer.current) clearTimeout(msgTimer.current);
    msgTimer.current = setTimeout(() => {
      setMsg(null);
      msgTimer.current = null;
    }, 3000);
  }

  const load = useCallback(async () => {
    try {
      setRows(await api.get<TrackerUrlRow[]>("/api/v1/admin/tracker-urls"));
      setLoadError(null);
    } catch (e) {
      setLoadError(
        e instanceof ApiError ? e.message : dict.adminTrackers.loadFail,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => () => {
    if (msgTimer.current) clearTimeout(msgTimer.current);
  }, []);

  function openNew() {
    if (busyRef.current) return;
    clearFlash();
    setFormError(null);
    setEdit(blankTrackerDraft());
    setFormOpen(true);
  }

  function startEdit(r: TrackerUrlRow) {
    if (busyRef.current) return;
    clearFlash();
    setFormError(null);
    setEdit({
      id: r.id,
      f: {
        url: r.url,
        is_default: r.is_default,
        enabled: r.enabled,
        priority: String(r.priority),
      },
    });
    setFormOpen(true);
  }

  function closeForm() {
    if (busyRef.current) return;
    setFormOpen(false);
    setEdit(blankTrackerDraft());
    setFormError(null);
    clearFlash();
  }

  async function save() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFormError(null);
    try {
      const payload = {
        url: edit.f.url,
        is_default: edit.f.is_default,
        enabled: edit.f.enabled,
        priority: Number(edit.f.priority) || 0,
      };
      if (edit.id === null)
        await api.post("/api/v1/admin/tracker-urls", payload);
      else await api.put(`/api/v1/admin/tracker-urls/${edit.id}`, payload);
      setFormOpen(false);
      setEdit(blankTrackerDraft());
      flash(at.saved);
      await load();
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : at.opFail);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const modalTitle =
    edit.id === null ? at.formNew : fmt(at.formEdit, { id: edit.id });

  return (
    <>
      <div className="flex flex-col gap-3">
        {msg && !formOpen && (
          <p className="rounded-[var(--r-md)] bg-sky-soft p-3 text-sm text-ink">
            {msg}
          </p>
        )}
        {loadError && !formOpen && (
          <p
            role="alert"
            className="rounded-[var(--r-md)] bg-[var(--sun-soft)] p-3
              text-sm text-ink"
          >
            {loadError}
          </p>
        )}
        <div className="flex justify-end">
          <button type="button" className="brand-button"
            disabled={busy} onClick={openNew}>
            {at.formNew}
          </button>
        </div>
        <table className="nexus-table text-xs">
          <thead>
            <tr>
              <th scope="col" className="colhead">{at.thId}</th>
              <th scope="col" className="colhead">{at.thUrl}</th>
              <th scope="col" className="colhead">{at.thDefault}</th>
              <th scope="col" className="colhead">{at.thEnabled}</th>
              <th scope="col" className="colhead">{at.thPriority}</th>
              <th scope="col" className="colhead">{at.thUpdated}</th>
              <th scope="col" className="colhead text-right">
                {at.thAction}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="num">{r.id}</td>
                <td className="font-mono">{r.url}</td>
                <td className="text-center">{r.is_default ? "✅" : "—"}</td>
                <td>{r.enabled ? at.on : at.off}</td>
                <td className="num">{r.priority}</td>
                <td className="text-sub">
                  {new Date(r.updated_at).toLocaleString(dateLocale(locale))}
                </td>
                <td className="text-right">
                  <button
                    className="cmgmt-act"
                    disabled={busy}
                    onClick={() => startEdit(r)}
                  >
                    {at.edit}
                  </button>
                  <button
                    className="cmgmt-act cmgmt-act--danger"
                    disabled={busy}
                    onClick={async () => {
                      try {
                        await api.del(`/api/v1/admin/tracker-urls/${r.id}`);
                        flash(at.deleted);
                        await load();
                      } catch (e) {
                        flash(e instanceof ApiError ? e.message : at.delFail);
                      }
                    }}
                  >
                    {at.del}
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="py-6 text-center text-sub">
                  {at.empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Modal open={formOpen} onClose={closeForm} title={modalTitle}>
        <TrackerForm
          edit={edit}
          setEdit={setEdit}
          save={save}
          busy={busy}
          error={formError ?? loadError}
          onCancel={closeForm}
        />
      </Modal>
    </>
  );
}
