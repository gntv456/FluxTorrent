"use client";

/**
 * 写信 / 回复 / 转发 弹窗（2026-12-23 重设计）。三态共用一套字段与一个
 * 提交口；「Re:/Fw: 前缀不重复叠加」在 mail-actions.prefill 里。
 * 换源信时父层换 key 重挂载表单体——受控字段随之重置，不在渲染期 setState。
 */

import { useState } from "react";
import { Modal } from "@/components/modal";
import { useI18n } from "@/i18n/client";
import { prefill, type ComposeMode } from "./mail-actions";

export function ComposeModal({
  mode,
  busy,
  onClose,
  onSend,
}: {
  /** null = 关闭 */
  mode: ComposeMode | null;
  busy: boolean;
  onClose: () => void;
  /** 返回 true = 已发送（弹窗关闭） */
  onSend: (to: string, subject: string, body: string) => Promise<boolean>;
}) {
  const { dict } = useI18n();
  const m = dict.messages;
  const title =
    mode?.kind === "reply"
      ? m.replyTitle
      : mode?.kind === "forward"
        ? m.forwardTitle
        : m.composeTitle;
  const key =
    mode === null || mode.kind === "new"
      ? "new"
      : `${mode.kind}-${mode.of.id}`;
  return (
    <Modal open={mode !== null} onClose={onClose} title={title}>
      {mode && (
        <ComposeForm
          key={key}
          mode={mode}
          busy={busy}
          onClose={onClose}
          onSend={onSend}
        />
      )}
    </Modal>
  );
}

function ComposeForm({
  mode,
  busy,
  onClose,
  onSend,
}: {
  mode: ComposeMode;
  busy: boolean;
  onClose: () => void;
  onSend: (to: string, subject: string, body: string) => Promise<boolean>;
}) {
  const { dict } = useI18n();
  const m = dict.messages;
  const [init] = useState(() => prefill(mode));
  const [to, setTo] = useState(init.to);
  const [subject, setSubject] = useState(init.subject);
  const [body, setBody] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!to.trim()) {
      setErr(m.to);
      return;
    }
    setErr(null);
    const ok = await onSend(to, subject, body);
    if (ok) onClose();
  }

  return (
    <form className="mail__compose" onSubmit={(e) => void submit(e)}>
      <label>
        {m.to}
        <input
          value={to}
          onChange={(e) => setTo(e.target.value)}
          autoComplete="off"
          required
        />
      </label>
      <label>
        {m.subject}
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          maxLength={120}
          required
        />
      </label>
      <label>
        {m.body}
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={5000}
          required
        />
      </label>
      {err && <p className="mail__field-error">{err}</p>}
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
          disabled={busy || !to.trim() || !subject.trim() || !body.trim()}
        >
          {busy ? m.sending : m.send}
        </button>
      </div>
    </form>
  );
}
