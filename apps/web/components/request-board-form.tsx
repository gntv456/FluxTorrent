"use client";

import { BTN_MD_SKY } from "@/lib/ui-classes";

import { useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { clientUuid } from "@/lib/client-uuid";
import { apiErrorMessage, useI18n } from "@/i18n/client";

/** 求种区发布表单（从 request-board.tsx 按域拆出）：
 *  添加求种（POST /requests）的标题/简介/悬赏三字段表单，
 *  提交成功后回调 onCreated 供父层刷新列表，onCancel 关闭表单。 */

export function RequestForm({
  initialTitle = "",
  onCreated,
  onCancel,
}: {
  initialTitle?: string;
  onCreated: () => void;
  onCancel: () => void;
}) {
  const { dict, currency } = useI18n();
  const t = dict.requests;
  const [ftTitle, setFtTitle] = useState(initialTitle.slice(0, 200));
  const [ftDescr, setFtDescr] = useState("");
  const [ftBounty, setFtBounty] = useState("100");
  const [ftBusy, setFtBusy] = useState(false);
  const [ftMsg, setFtMsg] = useState<{ ok: boolean; text: string } |
    null>(null);
  const pending = useRef(false);
  const retry = useRef<{ payload: string; key: string } | null>(null);

  return (
    <form
      className="brand-panel flex flex-col gap-2 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (pending.current) return;
        const bounty = Number(ftBounty);
        const validBounty = /^\d+$/.test(ftBounty)
          && Number.isSafeInteger(bounty);
        if (!ftTitle.trim() || !validBounty) {
          setFtMsg({ ok: false, text: t.formInvalid });
          return;
        }
        pending.current = true;
        setFtBusy(true);
        setFtMsg(null);
        try {
          const body = {
            title: ftTitle.trim(),
            descr: ftDescr.trim() || undefined,
            bounty,
          };
          const payload = JSON.stringify(body);
          if (payload !== retry.current?.payload) {
            retry.current = { payload, key: `web-req-${clientUuid()}` };
          }
          await api.post("/api/v1/requests", {
            ...body,
            idempotency_key: retry.current.key,
          });
          retry.current = null;
          setFtMsg({
            ok: true,
            text: t.formOk
              .replace("{n}", String(bounty))
              .replaceAll("{magic}", currency),
          });
          setFtTitle("");
          setFtDescr("");
          setFtBounty("100");
          onCreated();
        } catch (err) {
          setFtMsg({ ok: false, text: apiErrorMessage(dict, err) });
        } finally {
          pending.current = false;
          setFtBusy(false);
        }
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        {t.formTitle}
        <input
          value={ftTitle}
          disabled={ftBusy}
          onChange={(e) => setFtTitle(e.target.value)}
          maxLength={200}
          required
          className="min-h-11 rounded-[var(--r-sm)] border border-line
            bg-[var(--surface-sunken)] px-3"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t.formDescr}
        <textarea
          value={ftDescr}
          disabled={ftBusy}
          onChange={(e) => setFtDescr(e.target.value)}
          maxLength={2000}
          rows={3}
          className="rounded-[var(--r-sm)] border border-line
            bg-[var(--surface-sunken)] px-3 py-2"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t.formBounty.replaceAll("{magic}", currency)}
        <input
          type="number"
          required
          disabled={ftBusy}
          min={0}
          value={ftBounty}
          onChange={(e) => setFtBounty(e.target.value)}
          className="min-h-11 w-40 rounded-[var(--r-sm)] border border-line
            bg-[var(--surface-sunken)] px-3"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={ftBusy} className={BTN_MD_SKY}>
          {ftBusy ? t.formBusy : t.formSubmit}
        </button>
        <button
          type="button"
          disabled={ftBusy}
          onClick={onCancel}
          className="min-h-11 rounded-full border border-line px-4 text-sm"
        >
          {t.formCancel}
        </button>
        {ftMsg && (
          <span
            role={ftMsg.ok ? "status" : "alert"}
            className={ftMsg.ok ? "text-sm text-[var(--success-text)]"
              : "text-sm text-[var(--danger-text)]"}
          >
            {ftMsg.text}
          </span>
        )}
      </div>
    </form>
  );
}
