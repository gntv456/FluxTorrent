"use client";

/**
 * 新建工单弹窗（2026-12-23 重设计）：主题 + 正文 → /contactstaff。
 * 与写信分开：工单没有收件人，发完落「我的工单」。
 */

import { useState } from "react";
import { Modal } from "@/components/modal";
import { useI18n } from "@/i18n/client";

export function NewTicketModal({
  open,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  /** 返回 true = 已提交（父层关弹窗 + 切视图） */
  onSubmit: (subject: string, body: string) => Promise<boolean>;
}) {
  const { dict } = useI18n();
  const t = dict.mail;
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const ready = subject.trim().length > 0 && body.trim().length > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    const ok = await onSubmit(subject.trim(), body.trim());
    if (ok) {
      setSubject("");
      setBody("");
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t.newTicket}>
      <form className="mail__compose" onSubmit={(e) => void submit(e)}>
        <label>
          {dict.contactstaff.subject}
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={t.subjectPh}
            maxLength={100}
            required
          />
        </label>
        <label>
          {dict.contactstaff.bodyLabel}
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t.bodyPh}
            required
          />
        </label>
        <div className="mail__compose-foot">
          <button
            type="button"
            className="mail__btn"
            disabled={busy}
            onClick={onClose}
          >
            {dict.common.cancel}
          </button>
          <button
            type="submit"
            className="mail__btn mail__btn--pri"
            disabled={busy || !ready}
          >
            {t.submit}
          </button>
        </div>
      </form>
    </Modal>
  );
}
