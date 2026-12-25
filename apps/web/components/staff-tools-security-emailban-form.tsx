"use client";

import { useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { Modal } from "@/components/modal";
import { BTN_SM_BOLD } from "@/lib/ui-classes";

const MSG_CLS =
  "mb-3 rounded-[var(--r-md)] bg-[var(--sky-soft)] p-3 text-sm";

interface EmailBanFormProps {
  reload: () => Promise<void>;
  flash: (m: string) => void;
  /** 父级安全域动作/表单在途：整块互斥，避免并发变更与乱序刷新。 */
  locked: boolean;
  onBusyChange: (busy: boolean) => void;
}

/** 邮箱黑白名单规则：列表上方按钮 → Modal。关闭清空草稿；失败提示
 *  在弹窗内，成功由父级 flash 提示并刷新列表。 */
export function EmailBanFormModal({
  reload,
  flash,
  locked,
  onBusyChange,
}: EmailBanFormProps) {
  const { dict } = useI18n();
  const t = dict.stafftools;
  const [open, setOpen] = useState(false);
  const [pattern, setPattern] = useState("");
  const [mode, setMode] = useState("ban");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  function reset() {
    setPattern("");
    setMode("ban");
    setNote("");
    setMsg(null);
  }
  function openNew() {
    if (busyRef.current || locked) return;
    reset();
    setOpen(true);
  }
  function close() {
    if (busyRef.current) return;
    setOpen(false);
    reset();
  }
  function finish() {
    setOpen(false);
    reset();
  }
  async function save() {
    if (busyRef.current || locked) return;
    busyRef.current = true;
    setBusy(true);
    onBusyChange(true);
    setMsg(null);
    try {
      await api.post("/api/v1/admin/emailbans", {
        pattern,
        mode,
        note: note || null,
      });
      finish();
      flash(t.saved);
      await reload();
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : dict.common.networkError);
    } finally {
      busyRef.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  }

  return (
    <>
      <div className="mb-3 flex justify-end">
        <button type="button" className="brand-button"
          disabled={busy || locked} onClick={openNew}>
          {t.ebNew}
        </button>
      </div>
      <Modal open={open} onClose={close} title={t.ebNew}>
        <div className="cmgmt-form">
          {msg && (
            <p role="alert" className={MSG_CLS}>
              {msg}
            </p>
          )}
          <label>
            {t.ebPattern}
            <input
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder="@spam.example / user@ / a@b.com"
            />
          </label>
          <label>
            {t.ebMode}
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="ban">{t.ebModeBan}</option>
              <option value="allow">{t.ebModeAllow}</option>
            </select>
          </label>
          <label>
            {t.ebNote}
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              className="brand-button"
              disabled={busy || locked || !pattern.trim()}
              onClick={save}
            >
              {t.btnSave}
            </button>
            <button
              type="button"
              className={BTN_SM_BOLD}
              disabled={busy || locked}
              onClick={close}
            >
              {dict.common.cancel}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
