"use client";

import { useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { Modal } from "@/components/modal";
import { BTN_SM_BOLD } from "@/lib/ui-classes";

const MSG_CLS =
  "mb-3 rounded-[var(--r-md)] bg-[var(--sky-soft)] p-3 text-sm";

interface MailFormProps {
  reload: () => Promise<void>;
  flash: (m: string) => void;
  /** 父级安全域动作/表单在途：整块互斥，避免并发变更与乱序刷新。 */
  locked: boolean;
  onBusyChange: (busy: boolean) => void;
}

/** 批量邮件：列表上方按钮 → Modal。人群组装与提交载荷保持不变；
 *  关闭清空草稿；失败提示在弹窗内，成功由父级 flash 提示并刷新列表。 */
export function MailFormModal({
  reload,
  flash,
  locked,
  onBusyChange,
}: MailFormProps) {
  const { dict } = useI18n();
  const t = dict.stafftools;
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState("all");
  const [audClassN, setAudClassN] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  function reset() {
    setSubject("");
    setBody("");
    setAudience("all");
    setAudClassN("");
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
      // class:N 组装（非法输入回退 all，后端还会白名单校验）
      let aud = audience;
      if (audience === "class") {
        const n = Number(audClassN);
        if (!Number.isInteger(n) || n < 1 || n > 12) {
          aud = "all";
        } else {
          aud = `class:${n}`;
        }
      }
      await api.post("/api/v1/admin/massmail", {
        subject,
        body,
        audience: aud,
      });
      finish();
      flash(t.mailQueued);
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
          {t.mailNew}
        </button>
      </div>
      <Modal open={open} onClose={close} title={t.mailNew}>
        <div className="cmgmt-form">
          {msg && (
            <p role="alert" className={MSG_CLS}>
              {msg}
            </p>
          )}
          <label>
            {t.fldSubject}
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </label>
          <label>
            {t.fldBody}
            <textarea
              rows={6}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
          <label>
            {t.fldAudience}
            <select
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
            >
              <option value="all">{t.audAll}</option>
              <option value="active30">{t.audActive30}</option>
              <option value="dormant90">{t.audDormant90}</option>
              <option value="vip">{t.audVip}</option>
              <option value="class">{t.audClass}</option>
            </select>
          </label>
          {audience === "class" && (
            <label>
              {t.audClass.replace("{n}", "")}
              <input
                inputMode="numeric"
                placeholder="1-12"
                value={audClassN}
                onChange={(e) => setAudClassN(e.target.value)}
              />
            </label>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              className="brand-button"
              disabled={
                busy || locked || !subject.trim() || !body.trim()
              }
              onClick={save}
            >
              {t.btnSend}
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
