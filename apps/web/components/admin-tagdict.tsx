"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { tagChipStyle } from "@/lib/tag-style";
import { fmt } from "@/i18n/config";
import { Modal } from "@/components/modal";

import { TagEditForm } from "./admin-tagdict-form";
import { useFlashMsg } from "./use-flash-msg";
import {
  EMPTY,
  PREVIEW_SHELL,
  type ModeRow,
  type TagRow,
} from "./admin-tagdict-shared";

/** 第八轮 P1-2：标签管理（同类站 torrent/tags 口径）
 *  字典 CRUD + 样式属性（背景/字体色/字号/边距/圆角）+ 分类模式作用域。
 *  新建/编辑表单拆至 ./admin-tagdict-form.tsx；
 *  类型与常量拆至 ./admin-tagdict-shared.ts。 */

export { EMPTY, PREVIEW_SHELL } from "./admin-tagdict-shared";
export type { TagRow, ModeRow } from "./admin-tagdict-shared";

export function AdminTagDict() {
  const { dict } = useI18n();
  const at = dict.adminTagdict;
  const [rows, setRows] = useState<TagRow[]>([]);
  const [modes, setModes] = useState<ModeRow[]>([]);
  const [edit, setEdit] = useState<{ id: number | null; f: typeof EMPTY }>({
    id: null,
    f: { ...EMPTY },
  });
  const { msg, flash, reset } = useFlashMsg();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [formOpen, setFormOpen] = useState(false);

  const resetForm = () => setEdit({ id: null, f: { ...EMPTY } });
  function openNew() {
    if (busyRef.current) return;
    reset();
    resetForm();
    setFormOpen(true);
  }
  function startEdit(r: TagRow) {
    if (busyRef.current) return;
    reset();
    setFormOpen(true);
    setEdit({ id: r.id, f: { ...r } });
  }
  function closeForm() {
    if (busyRef.current) return;
    setFormOpen(false);
    resetForm();
    reset();
  }

  const load = useCallback(async () => {
    try {
      setRows(await api.get<TagRow[]>("/api/v1/admin/tags-dict"));
      setModes(await api.get<ModeRow[]>("/api/v1/admin/section-modes"));
    } catch (e) {
      flash(e instanceof ApiError ? e.message : at.loadFail);
    }
  }, [at.loadFail, flash]);
  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    if (!edit.f.name.trim()) return;
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (edit.id === null) await api.post("/api/v1/admin/tags-dict", edit.f);
      else await api.put(`/api/v1/admin/tags-dict/${edit.id}`, edit.f);
      flash(at.saved);
      resetForm();
      setFormOpen(false);
      await load();
    } catch (e) {
      flash(e instanceof ApiError ? e.message : at.opFail);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        {msg && !formOpen && (
          <p className="rounded-[var(--r-md)] bg-[var(--sky-soft)] p-3
            text-sm text-ink">
            {msg}
          </p>
        )}
        <div className="flex justify-end">
          <button
            type="button"
            className="brand-button"
            disabled={busy}
            onClick={openNew}
          >
            {at.formNew}
          </button>
        </div>
        <table className="nexus-table text-xs">
          <thead>
            <tr>
              <th scope="col" className="colhead">ID</th>
              <th scope="col" className="colhead">{at.thPreview}</th>
              <th scope="col" className="colhead">{at.thKind}</th>
              <th scope="col" className="colhead">{at.thScope}</th>
              <th scope="col" className="colhead">{at.thLayer}</th>
              <th scope="col" className="colhead">{at.thUsage}</th>
              <th scope="col" className="colhead">{at.thStyle}</th>
              <th scope="col" className="colhead">{at.thMode}</th>
              <th scope="col" className="colhead">{at.thStatus}</th>
              <th scope="col" className="colhead text-right">{at.thAction}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.enabled ? "" : "opacity-50"}>
                <td className="num">{r.id}</td>
                <td>
                  <span className={PREVIEW_SHELL}>
                    <span
                      style={{
                        ...tagChipStyle(r, "transparent"),
                        // 未配色时留一圈虚线，让站长看得出「这条没配底色」
                        border: r.bg_color ? undefined : "1px solid #ccc",
                        display: "inline-block",
                      }}
                    >
                      {r.name}
                    </span>
                  </span>
                </td>
                <td>
                  {r.kind === "official" ? at.kindOfficial : at.kindNormal}
                </td>
                <td>
                  {r.scope === "forum" ? at.scopeForum : at.scopeTorrent}
                </td>
                <td
                  title={
                    r.scope_layer === "global"
                      ? at.tipGlobalLayer
                      : at.tipSiteLayer
                  }
                >
                  {r.scope === "forum"
                    ? "—"
                    : r.scope_layer === "global"
                      ? at.layerGlobal
                      : at.layerSite}
                </td>
                {/* 引用计数（0159 P1 治理）：僵尸标签（0 引用）一目了然 */}
                <td className="num" title={at.tipUsage}>
                  {r.scope === "forum"
                    ? (r.forum_usage ?? 0)
                    : (r.torrent_usage ?? 0)}
                </td>
                <td className="font-mono">
                  {r.bg_color || "—"} / {r.font_size}
                </td>
                <td>
                  {r.mode_id
                    ? (modes.find((m) => m.id === r.mode_id)?.name ??
                      `#${r.mode_id}`)
                    : at.allModes}
                </td>
                <td>{r.enabled ? at.enabled : at.disabled}</td>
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
                        await api.del(`/api/v1/admin/tags-dict/${r.id}`);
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
                <td colSpan={10} className="py-6 text-center text-sub">
                  {at.empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Modal
        open={formOpen}
        onClose={closeForm}
        title={
          edit.id === null
            ? at.formNew
            : fmt(at.formEdit, { id: edit.id })
        }
      >
        <TagEditForm
          edit={edit}
          setEdit={setEdit}
          modes={modes}
          busy={busy}
          save={save}
          msg={msg}
          onCancel={closeForm}
        />
      </Modal>
    </>
  );
}
