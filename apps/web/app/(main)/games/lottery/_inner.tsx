"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { clientUuid } from "@/lib/client-uuid";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { Modal } from "@/components/modal";
import { fmt, fmtCur } from "@/i18n/config";
import { BTN_MD_SKY, BTN_SM_GHOST, PANEL_MD } from "@/lib/ui-classes";
import {
  ClaimForm,
  claimFormVisible,
  prizeStatusText,
  statusKey,
} from "./detail";
import type { Detail, ListRow } from "./detail";
import { SkeletonBlock } from "@/components/ui/skeleton";

export default function LotteryPage() {
  const { dict, currency } = useI18n();
  const t = dict.lottery;
  const [rows, setRows] = useState<ListRow[] | null>(null);
  const [tab, setTab] = useState<"open" | "drawn">("open");
  const [selected, setSelected] = useState<ListRow | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const listSeq = useRef(0);
  const pending = useRef(false);
  const root = "/api/v1/games/lottery";

  const load = useCallback(async () => {
    const token = ++listSeq.current;
    setErr(null);
    try {
      const r = await api.get<{ rows: ListRow[] }>(root);
      if (token === listSeq.current) setRows(r.rows);
    } catch (e) {
      if (token === listSeq.current) setErr(apiErrorMessage(dict, e));
    }
  }, [dict]);
  useEffect(() => { void load(); }, [load]);

  async function select(row: ListRow | null) {
    const token = ++seq.current;
    setSelected(row);
    setDetail(null);
    setWriteError(null);
    setReadError(null);
    if (!row) return;
    try {
      const path = root + "/" + encodeURIComponent(row.code);
      const r = await api.get<Detail>(path);
      if (token === seq.current) setDetail(r);
    } catch (e) {
      if (token === seq.current) setReadError(apiErrorMessage(dict, e));
    }
  }

  async function submit(fields?: Record<string, unknown>) {
    if (pending.current || !selected || !detail) return;
    const token = seq.current;
    pending.current = true;
    setBusy(true);
    setWriteError(null);
    try {
      if (fields) {
        if (!claimFormVisible(detail.myPrize)) return;
        const id = detail.myPrize.winnerId;
        await api.post(root + "/claim/" + id, { fields });
      } else {
        if (detail.joined || detail.status !== "open") return;
        const path = root + "/" + encodeURIComponent(detail.code) + "/join";
        await api.post(path, { client_uuid: clientUuid() });
        setRows(prev => prev?.map(r => r.code === detail.code
          ? { ...r, joined: true } : r) ?? null);
        void load();
      }
      if (token === seq.current) await select(selected);
    } catch (e) {
      if (token === seq.current) setWriteError(apiErrorMessage(dict, e));
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  const shown = (rows ?? []).filter((r) =>
    tab === "open" ? r.status === "open" : r.status !== "open"
  );

  return (
    <div className="mx-auto w-full max-w-3xl p-4">
      <h1 className="mb-1 text-xl font-bold">{t.title}</h1>
      <p className="mb-4 text-sm opacity-60">{t.sub}</p>
      {err && (
        <div role="alert"
          className={
            "rounded-lg bg-[var(--coral-soft)] px-3 py-2 text-sm " +
            "text-[var(--danger-text)] mb-3"
          }
        >
          {err}{" "}
          <button type="button" className={BTN_SM_GHOST}
            onClick={() => void load()}>
            {dict.common.retry}
          </button>
        </div>
      )}
      <div className="mb-3 flex gap-2">
        {(["open", "drawn"] as const).map((k) => (
          <button
            key={k}
            className={BTN_SM_GHOST}
            style={
              tab === k
                ? { fontWeight: 700, textDecoration: "underline" }
                : undefined
            }
            aria-pressed={tab === k}
            onClick={() => setTab(k)}
          >
            {k === "open" ? t.tabOpen : t.tabEnded}
          </button>
        ))}
      </div>
      {rows === null ? (
        !err && <SkeletonBlock height={200} />
      ) : shown.length === 0 ? (
        <div className={PANEL_MD + " text-center text-sm opacity-60"}>
          {t.empty}
        </div>
      ) : (
        <div className="grid gap-3">
          {shown.map((r) => (
            <button
              key={r.code}
              className={PANEL_MD + " min-w-0 wrap-anywhere text-left"}
              onClick={() => void select(r)}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold">{r.title}</span>
                <span className="text-xs opacity-60">
                  {r.status === "open"
                    ? t.tabOpen
                    : r.voided
                      ? t.voided
                      : t.tabEnded}
                </span>
              </div>
              <div className="mt-1 text-xs opacity-70">
                {r.trigger === "scheduled" && r.drawAt
                  ? fmt(t.drawAt, {
                      t: r.drawAt.slice(0, 16).replace("T", " "),
                    })
                  : null}
                {r.ticketPrice > 0 &&
                  <span className="ml-1">
                    {fmtCur(t.ticketPrice, { n: r.ticketPrice }, currency)}
                  </span>}
              </div>
              {r.joined && (
                <div className="mt-1 text-xs text-[var(--sky-text)]">
                  {t.joined}
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      {selected && (
        <Modal open title={detail?.title ?? selected.title}
          onClose={() => void select(null)}>
          {readError ? (
            <div role="alert">
              {readError}{" "}
              <button type="button" className={BTN_SM_GHOST}
                onClick={() => void select(selected)}>
                {dict.common.retry}
              </button>
            </div>
          ) : !detail ? <p role="status">{t.loading}</p> : (
          <div className="wrap-anywhere">
            {detail.intro && (
              <p className="mt-1 text-sm opacity-70">{detail.intro}</p>
            )}
            <div className="mt-2 text-sm">
              {fmt(t.participants, { n: detail.participants })}
              {detail.ticketPrice > 0 &&
                ` · ${
                  fmtCur(t.ticketPrice, { n: detail.ticketPrice }, currency)
                }`}
            </div>
            <div className="mt-1 text-xs opacity-70">
              {detail.trigger === "scheduled" && detail.drawAt
                ? fmt(t.drawAt, {
                    t: detail.drawAt.slice(0, 16).replace("T", " "),
                  })
                : detail.threshold
                  ? fmt(t.threshold, { n: detail.threshold })
                  : ""}
              {detail.fallbackAt &&
                ` · ${fmt(t.fallback, {
                  t: detail.fallbackAt.slice(0, 16).replace("T", " "),
                })}`}
            </div>

            <h3 className="mt-3 text-sm font-bold">{t.prizes}</h3>
            <ul className="mt-1 text-sm">
              {detail.prizes.map((p) => (
                <li key={p.id} className="flex justify-between py-0.5">
                  <span>{p.name}</span>
                  <span className="opacity-60">
                    {fmt(t.prizeQty, { n: p.quantity })}
                  </span>
                </li>
              ))}
            </ul>

            {detail.status === "open" && (
              <button
                className={BTN_MD_SKY + " mt-3 w-full"}
                disabled={busy || detail.joined}
                onClick={() => void submit()}
              >
                {detail.joined
                  ? t.joined
                  : detail.ticketPrice > 0
                    ? fmtCur(t.ticketPrice, { n: detail.ticketPrice }, currency)
                    : t.joinFree}
              </button>
            )}

            {detail.myPrize && (
              <div className="mt-3 rounded-lg bg-[var(--sky-soft)] p-3 text-sm">
                <div className="font-bold">
                  {fmt(t.won, { prize: detail.myPrize.prizeName })}
                </div>
                <div className="mt-1 opacity-70">
                  {prizeStatusText(
                    detail.myPrize,
                    t as Record<string, string>
                  )}
                </div>
              </div>
            )}
            {detail.status === "drawn" &&
              detail.joined &&
              !detail.myPrize &&
              detail.winners.length > 0 && (
                <div className="mt-2 text-sm opacity-60">{t.notWon}</div>
              )}

            {detail.winners.length > 0 && (
              <>
                <h3 className="mt-3 text-sm font-bold">{t.winners}</h3>
                <ul className="mt-1 text-sm">
                  {detail.winners.map((w, i) => (
                    <li key={i} className="flex justify-between py-0.5">
                      <span>
                        {w.username} · {w.prizeName}
                      </span>
                      <span className="opacity-60">
                        {(t as Record<string, string>)[
                          statusKey(w.status)
                        ]}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {claimFormVisible(detail.myPrize) && (
              <ClaimForm
                t={t}
                busy={busy}
                onSubmit={fields => void submit(fields)}
                submission={detail.myPrize.submission}
                config={detail.prizes.find(p =>
                  p.name === detail.myPrize?.prizeName)?.rewardConfig}
              />
            )}
            {writeError && (
              <p role="alert" className="text-sm text-[var(--danger-text)]">
                {writeError}
              </p>
            )}
          </div>
          )}
        </Modal>
      )}
    </div>
  );
}
