"use client";

import { useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { clientUuid } from "@/lib/client-uuid";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import type { RequestRow } from "@/components/request-board";

const ROW_BTN =
  "min-h-11 rounded-full border border-line px-2 " +
  "text-xs font-bold text-[var(--tone-brand)]";
const MAX_BID = 1_000_000;

/** 桌面和窄屏共用同一套操作；已完结的单即使种子消失，也不能重新加价。 */
export function RequestActions({
  row,
  onChanged,
}: {
  row: RequestRow;
  onChanged: () => void;
}) {
  const { dict, currency, locale } = useI18n();
  const t = dict.requests;
  const [mode, setMode] = useState<"bid" | "fulfill" | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const retry = useRef<{ amount: number; key: string } | null>(null);
  const bidding = mode === "bid";
  const value = Number(input);
  const valid = /^\d+$/.test(input) && Number.isSafeInteger(value)
    && value > 0 && (!bidding || value <= MAX_BID);
  const dl = dateLocale(locale);

  function close() {
    setMode(null);
    setInput("");
  }

  async function submit() {
    if (!mode || !valid || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      if (bidding) {
        // 网络异常可能发生在入池之后；同一单同一金额重试须复用原键。
        if (retry.current?.amount !== value) {
          retry.current = { amount: value, key: `web-bid-${clientUuid()}` };
        }
        const data = await api.post<{ bounty_total: number }>(
          `/api/v1/requests/${row.id}/bid`,
          { amount: value, idempotency_key: retry.current.key },
        );
        retry.current = null;
        toast.success(t.bidOk
          .replace("{n}", data.bounty_total.toLocaleString(dl))
          .replaceAll("{magic}", currency));
      } else {
        await api.post("/api/v1/requests/fulfill", {
          request_id: row.id,
          torrent_id: value,
        });
        toast.success(t.fulfillOk);
      }
      close();
      onChanged();
    } catch (e) {
      const prefix = bidding ? t.bidFailed : t.fulfillFailed;
      toast.error(prefix + apiErrorMessage(dict, e), {
        requestId: e instanceof ApiError ? e.requestId : undefined,
      });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (row.fulfilled_torrent_id) {
    return (
      <a className="request-status is-done"
        href={`/torrent/${row.fulfilled_torrent_id}`}
      >{t.fulfilled}</a>
    );
  }
  if (row.status === 1) {
    return <span className="request-status is-done">{t.fulfilled}</span>;
  }
  if (row.status !== 0) {
    return <span className="request-status text-sub">
      {dict.invites.expired}
    </span>;
  }
  return (
    <span className="flex flex-wrap items-center gap-1">
      <span className="request-status is-progress">{t.pending}</span>
      <button type="button" className={ROW_BTN} title={t.bidTitle}
        onClick={() => setMode("bid")}
      >{t.bidBtn}</button>
      <button type="button" className={ROW_BTN} title={t.fulfillTorrentId}
        onClick={() => setMode("fulfill")}
      >{t.fulfillBtn}</button>
      {mode && (
        <ConfirmDialog
          open
          busy={busy}
          onClose={close}
          onConfirm={submit}
          title={bidding ? t.bidTitle : t.fulfillBtn}
          message={row.title}
          confirmLabel={bidding ? t.bidBtn : t.fulfillBtn}
          confirmDisabled={!valid}
        >
          <label className="mt-2 flex flex-col gap-1 text-xs text-sub">
            {bidding ? t.bidAmount.replaceAll("{magic}", currency)
              : t.fulfillTorrentId}
            <input
              value={input}
              disabled={busy}
              onChange={(e) => setInput(e.target.value)}
              aria-invalid={!!input && !valid}
              inputMode="numeric"
              placeholder={bidding ? `1–${MAX_BID.toLocaleString(dl)}` : "#"}
              data-autofocus
              className="min-h-11 rounded-[var(--r-sm)] border border-line
                bg-[var(--surface-card)] px-3 text-sm text-ink"
            />
          </label>
          {!!input && !valid && (
            <p role="alert" className="text-xs text-[var(--danger-text)]">
              {bidding ? t.bidInvalid : t.fulfillInvalid}
            </p>
          )}
        </ConfirmDialog>
      )}
    </span>
  );
}
