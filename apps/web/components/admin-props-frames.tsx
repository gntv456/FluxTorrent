"use client";

import { BTN_SM_BOLD } from "@/lib/ui-classes";

import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { avatarFrameStyle, FrameImageOverlay } from "@/lib/format";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { Modal } from "@/components/modal";
import { FramesTable } from "./admin-props-frames-table";
import type { FrameRow } from "./admin-props-shared";

/** 头像框库面板（从 admin-props.tsx 按域拆出，300 门禁）：
 *  头像框 CRUD（CSS 描边 / 框图链接双形态）表单收进 Modal + 列表。 */

export function FramesPanel({
  frames,
  currency,
  load,
}: {
  frames: FrameRow[];
  currency: string;
  load: () => Promise<void>;
}) {
  const { dict } = useI18n();
  const at = dict.adminProps;
  const c = dict.common;
  const emptyFrame = {
    name: "",
    // design-cov-exempt: 头像框 css 是「存库的站长 CSS 字符串」的初始
    // 样例（格式教学，预览直接展示），不接受 var() 写法
    css: "border-color:#2fa878; box-shadow: 0 0 0 2px rgba(47,168,120,.5), 0 0 12px rgba(47,168,120,.85);", // design-cov-exempt
    image: "",
    price: "5000",
    sort: "20",
  };
  const blankEdit = () => ({
    id: null as number | null,
    f: { ...emptyFrame },
  });
  const [frameEdit, setFrameEdit] = useState(blankEdit);
  const [formOpen, setFormOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const savingRef = useRef(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = (m: string) => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
    setMsg(m);
    flashTimer.current = setTimeout(() => setMsg(null), 3000);
  };
  useEffect(() => () => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
  }, []);

  const inp =
    "min-h-11 rounded-[var(--r-sm)] border border-line bg-cloud px-2 text-sm outline-none focus:border-sky";

  function openNew() {
    if (busy || savingRef.current) return;
    setMsg(null);
    setFrameEdit(blankEdit());
    setFormOpen(true);
  }

  function startEdit(f: FrameRow) {
    if (busy || savingRef.current) return;
    setMsg(null);
    setFrameEdit({
      id: f.id,
      f: {
        name: f.name,
        css: f.css,
        image: f.image_url ?? "",
        price: String(f.price),
        sort: String(f.sort),
      },
    });
    setFormOpen(true);
  }

  function finishForm() {
    setFormOpen(false);
    setFrameEdit(blankEdit());
    setMsg(null);
  }

  function closeForm() {
    if (busy || savingRef.current) return;
    finishForm();
  }

  async function delFrame(id: number) {
    try {
      await api.del(`/api/v1/admin/avatar-frames/${id}`);
      flash(at.frameDeleted);
      await load();
    } catch (e) {
      flash(e instanceof ApiError ? e.message : at.delFail);
    }
  }

  async function saveFrame() {
    if (savingRef.current) return;
    savingRef.current = true;
    setBusy(true);
    try {
      const payload = {
        name: frameEdit.f.name,
        css: frameEdit.f.css,
        image_url: frameEdit.f.image.trim() || null,
        price: Number(frameEdit.f.price) || 0,
        sort: Number(frameEdit.f.sort) || 0,
      };
      if (frameEdit.id === null)
        await api.post("/api/v1/admin/avatar-frames", payload);
      else
        await api.put(`/api/v1/admin/avatar-frames/${frameEdit.id}`, payload);
      finishForm();
      flash(at.frameSaved);
      await load();
    } catch (e) {
      flash(e instanceof ApiError ? e.message : at.opFail);
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      {msg && !formOpen && (
        <p className="rounded-[var(--r-md)] bg-sky-soft p-3 text-sm text-ink">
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
          {at.frameNew}
        </button>
      </div>

      {/* 列表拆至 ./admin-props-frames-table.tsx；表单收进弹窗。 */}
      <FramesTable
        frames={frames}
        busy={busy}
        onEdit={startEdit}
        onDel={delFrame}
      />

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={
          frameEdit.id === null
            ? at.frameNew
            : fmt(at.frameEdit, { id: frameEdit.id })
        }
      >
        <div className="cmgmt-form">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-xs">
              {at.fName}
              <input
                value={frameEdit.f.name}
                onChange={(e) =>
                  setFrameEdit({
                    ...frameEdit,
                    f: { ...frameEdit.f, name: e.target.value },
                  })
                }
                className={`${inp} w-28`}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {fmt(at.fPrice, { magic: currency })}
              <input
                type="number"
                value={frameEdit.f.price}
                onChange={(e) =>
                  setFrameEdit({
                    ...frameEdit,
                    f: { ...frameEdit.f, price: e.target.value },
                  })
                }
                className={`${inp} w-24`}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {at.fSort}
              <input
                type="number"
                value={frameEdit.f.sort}
                onChange={(e) =>
                  setFrameEdit({
                    ...frameEdit,
                    f: { ...frameEdit.f, sort: e.target.value },
                  })
                }
                className={`${inp} w-16`}
              />
            </label>
            <label className="flex flex-1 flex-col gap-1 text-xs">
              {at.fCss}
              <input
                value={frameEdit.f.css}
                onChange={(e) =>
                  setFrameEdit({
                    ...frameEdit,
                    f: { ...frameEdit.f, css: e.target.value },
                  })
                }
                className={`${inp} min-w-[220px] font-mono`}
              />
            </label>
            <label className="flex flex-1 flex-col gap-1 text-xs">
              {at.fImage}
              <input
                value={frameEdit.f.image}
                onChange={(e) =>
                  setFrameEdit({
                    ...frameEdit,
                    f: { ...frameEdit.f, image: e.target.value },
                  })
                }
                placeholder={at.imgPh}
                className={`${inp} min-w-[220px] font-mono`}
              />
            </label>
            {/* 实时预览：与前台同口径——框图叠层优先，否则 CSS 描边 */}
            <span
              className="avatar-frame-demo relative"
              style={
                frameEdit.f.image.trim()
                  ? undefined
                  : avatarFrameStyle(frameEdit.f.css)
              }
              aria-hidden
            >
              🙂
              <FrameImageOverlay url={frameEdit.f.image.trim() || null} />
            </span>
            {msg && (
              <p
                role="alert"
                className={
                  "w-full rounded-[var(--r-md)] bg-[var(--sky-soft)] " +
                  "p-3 text-sm text-ink"
                }
              >
                {msg}
              </p>
            )}
            <button
              type="button"
              className="brand-button"
              disabled={busy || !frameEdit.f.name.trim()}
              onClick={saveFrame}
            >
              {at.save}
            </button>
            <button
              type="button"
              className={BTN_SM_BOLD}
              disabled={busy}
              onClick={closeForm}
            >
              {c.cancel}
            </button>
          </div>
          <p className="mt-2 text-xs text-sub">{at.cssHint}</p>
        </div>
      </Modal>
    </>
  );
}
