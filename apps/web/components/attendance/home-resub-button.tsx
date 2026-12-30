"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/modal";
import { api, ApiError } from "@/lib/api-client";
import { fmt } from "@/i18n/config";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { clientUuid } from "@/lib/client-uuid";
import { todayStr } from "./home-attendance-shared";

/** 日历抽屉内直接展开，避免两层模态框抢焦点。独立签到页仍用弹窗。 */
export function ResubButton({
  cards,
  onCardsChange,
  inline = false,
  shopEnabled = true,
}: {
  cards: number;
  onCardsChange?: (n: number, date: string) => void;
  inline?: boolean;
  shopEnabled?: boolean;
}) {
  const { dict, currency } = useI18n();
  const t = dict.attResub2;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [signed, setSigned] = useState<Set<string> | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const today = todayStr();
  const needDays = open && cards > 0;

  // /attendance.recent 跨月，含奖励为 0 的补签记录。未加载成功不允许花卡。
  useEffect(() => {
    if (!needDays) return;
    let alive = true;
    setFailed(false);
    setPicked(null);
    setSigned(null);
    api.get<{ recent: [string, number, number][] }>("/api/v1/attendance")
      .then(({ recent }) => {
        if (alive) setSigned(new Set(recent.map(([date]) => date)));
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [needDays, retry, today]);

  const days = Array.from({ length: 30 }, (_, i) =>
    new Date(Date.parse(today) - (i + 1) * 86400e3).toISOString().slice(0, 10),
  );
  async function doResub(date: string) {
    if (busy || !signed || signed.has(date) || !days.includes(date)) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.post<{ cards_left: number }>(
        "/api/v1/attendance/resub",
        {
          target_date: date,
          idempotency_key: `resub-web-${date}-${clientUuid()}`,
        },
      );
      setMsg(`${date} · ${t.ok}`);
      setSigned(new Set(signed).add(date));
      setPicked(null);
      onCardsChange?.(r.cards_left, date);
    } catch (e) {
      setMsg(
        e instanceof ApiError
          ? apiErrorMessage(dict, e)
          : dict.review.resubFail,
      );
      // 弱网或另一标签页已处理，先刷新可选日，再允许重试。
      setRetry((r) => r + 1);
    } finally {
      setBusy(false);
    }
  }

  const title = t.btn + fmt(t.holdSuffix, { n: cards });
  const content = open && (
    <div className="flex flex-col gap-2 text-sm">
      {msg && <p role="status">{msg}</p>}
      {cards <= 0 ? (
        <p>
          {dict.home2.heroCardNote.replace("{cards}", "0")}{" "}
          {shopEnabled && (
            <a href="/shop" className="font-bold text-link underline">
              {dict.shop.title.replace("{magic}", currency)}
            </a>
          )}
        </p>
      ) : failed ? (
        <p role="alert">
          {dict.common.loadFailed}{" "}
          <button
            type="button"
            className="min-h-11 px-3 text-link"
            onClick={() => setRetry((r) => r + 1)}
          >
            {dict.common.retry}
          </button>
        </p>
      ) : !signed ? (
        <p role="status">{dict.common.loading}</p>
      ) : (
        <>
          <p className="text-sub">{dict.home2.rulesBreak}</p>
          <div className="grid grid-cols-4 gap-1 sm:grid-cols-6">
            {days.map((d) => {
              const done = signed.has(d);
              return (
                <button
                  type="button"
                  key={d}
                  aria-pressed={picked === d}
                  aria-label={`${d} ${done ? dict.review.resubSigned : t.btn}`}
                  disabled={busy || done}
                  onClick={() => {
                    setPicked(d);
                    setMsg(null);
                  }}
                  className={`min-h-11 rounded-md border text-xs font-bold
                    disabled:opacity-60 ${
                    picked === d
                      ? "border-current bg-[var(--tone-brand-soft)]"
                      : "border-line enabled:hover:border-[var(--tone-brand)]"
                  }`}
                >
                  {d.slice(5)}
                  {done ? " ✓" : ""}
                </button>
              );
            })}
          </div>
          {picked && (
            <button
              type="button"
              className="brand-button min-h-11"
              disabled={busy}
              onClick={() => doResub(picked)}
            >
              {busy ? dict.common.loading : dict.vouchers.confirm}
              {" · "}{t.btn} {picked}
            </button>
          )}
        </>
      )}
    </div>
  );
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="min-h-11 rounded-full border border-line px-3 text-xs
          font-bold
          text-sub disabled:opacity-50"
        title={shopEnabled ? t.note : dict.home2.rulesBreak}
        aria-expanded={inline ? open : undefined}
        aria-haspopup={inline ? undefined : "dialog"}
        disabled={busy}
        onClick={() => {
          setMsg(null);
          setOpen(!open);
        }}
      >
        {t.btn}
        <span
          className={`ml-1 rounded-full px-1.5 text-xs ${
            cards > 0
              ? "bg-[var(--tone-success-soft)] text-[var(--tone-success)]"
              : "bg-[var(--tone-danger-soft)] text-[var(--tone-danger)]"
          }`}
        >
          ×{cards}
        </span>
      </button>
      {inline ? (
        open && (
          <section
            className="basis-full"
            aria-label={title}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              setOpen(false);
              trigger.current?.focus();
            }}
          >
            {content}
          </section>
        )
      ) : (
        <Modal open={open} onClose={() => setOpen(false)} title={title}>
          {content}
        </Modal>
      )}
    </>
  );
}
