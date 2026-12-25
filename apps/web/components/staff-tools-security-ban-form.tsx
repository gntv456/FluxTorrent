"use client";

import { useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { Modal } from "@/components/modal";
import { BTN_SM_BOLD } from "@/lib/ui-classes";

const MSG_CLS =
  "mb-3 rounded-[var(--r-md)] bg-[var(--sky-soft)] p-3 text-sm";

interface BanFormProps {
  reload: () => Promise<void>;
  flash: (m: string) => void;
  /** 父级安全域动作/表单在途：整块互斥，避免并发变更与乱序刷新。 */
  locked: boolean;
  onBusyChange: (busy: boolean) => void;
}

/** 封禁 IP：列表上方按钮 → Modal。关闭（含取消/遮罩/ESC）清空草稿；
 *  失败提示留在弹窗内，成功关闭弹窗后由父级 flash 提示并刷新列表。 */
export function BanFormModal({
  reload,
  flash,
  locked,
  onBusyChange,
}: BanFormProps) {
  const { dict } = useI18n();
  const t = dict.stafftools;
  const [open, setOpen] = useState(false);
  const [ip, setIp] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  function reset() {
    setIp("");
    setReason("");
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
      await api.post("/api/v1/admin/bans", { ip, reason });
      finish();
      flash(t.banAdded);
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
          {t.banNew}
        </button>
      </div>
      <Modal open={open} onClose={close} title={t.banNew}>
        <div className="cmgmt-form">
          {msg && (
            <p role="alert" className={MSG_CLS}>
              {msg}
            </p>
          )}
          <label>
            {t.fldIp}
            <input
              value={ip}
              onChange={(e) => setIp(e.target.value)}
              placeholder="203.0.113.10"
            />
          </label>
          <label>
            {t.fldReason}
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              className="brand-button"
              disabled={busy || locked || !ip.trim()}
              onClick={save}
            >
              {t.btnBan}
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
