"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { api } from "@/lib/api-client";
import { ResubButton } from "@/components/attendance/home-resub-button";
import { BottomSheet } from "@/components/bottom-sheet";
import { useI18n } from "@/i18n/client";
import type { Home2T, HomeData } from "@/components/home-data";
import {
  attOf,
  todayStr,
} from "@/components/attendance/home-attendance-shared";

/** 万年历面板懒加载：lunar-javascript 的表 300KB，抽屉不开就不下载。 */
const AlmanacSection = dynamic(
  () =>
    import("@/components/attendance/home-almanac-panel").then(
      (m) => m.AlmanacSection,
    ),
  { ssr: false, loading: () => <p className="mhome-sheet__note">…</p> },
);

/** 手机端签到日历抽屉：带万年历的月历 + 选中日明细 + 补签口。 */
export function AttendanceSheet({
  open,
  onClose,
  home,
  t,
  checkin,
  checkinBusy,
  checkinMsg,
  onResub,
  shopEnabled,
}: {
  open: boolean;
  onClose: () => void;
  home: HomeData;
  t: Home2T;
  checkin: () => Promise<void>;
  checkinBusy: boolean;
  checkinMsg: string | null;
  onResub?: (date: string, cards: number) => void;
  shopEnabled?: boolean;
}) {
  const { dict } = useI18n();
  const att = attOf(home);
  const today = todayStr();
  const [picked, setPicked] = useState(today);
  const [year, month, day] = picked.split("-").map(Number);
  const ym = picked.slice(0, 7);
  const isCurrentMonth = ym === today.slice(0, 7);
  const historical = ym < today.slice(0, 7);
  const [history, setHistory] = useState<{
    ym: string;
    marks: Record<string, number> | null;
  } | null>(null);
  const [retry, setRetry] = useState(0);
  const past = history?.ym === ym ? history : null;
  const doneMap: Record<string, number> = historical ? past?.marks ?? {} : {};
  if (isCurrentMonth) {
    att?.calendar.forEach((d) => {
      if (d.done) doneMap[d.date] = d.reward;
    });
  }
  useEffect(() => {
    if (!open) setPicked(today);
  }, [open, today]);
  useEffect(() => {
    if (!open || !historical) return;
    let alive = true;
    setHistory(null);
    api
      .get<{
        ym: string;
        days: { date: string; done: boolean; reward: number }[];
      }>(`/api/v1/attendance/calendar?ym=${ym}`)
      .then((r) => {
        if (!alive) return;
        if (r.ym !== ym || !r.days.length) {
          setHistory({ ym, marks: null });
          return;
        }
        const marks: Record<string, number> = {};
        r.days.forEach((d) => {
          if (d.done) marks[d.date] = d.reward;
        });
        setHistory({ ym, marks });
      })
      .catch(() => {
        if (alive) setHistory({ ym, marks: null });
      });
    return () => {
      alive = false;
    };
  }, [open, ym, historical, retry]);
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={t.attendanceTitle}
      closeLabel={dict.ui.closeViewer}
    >
      {att ? (
        <>
          <p className="mhome-sheet__note">
            {t.mhomeNote
              .replace("{streak}", String(att.streak))
              .replace("{total}", String(att.total_days))
              .replace("{cards}", String(att.makeup_cards ?? 0))}
          </p>
          <div className="mhome-sheet__actions flex-wrap">
            {att.checked_today ? (
              <span className="mhome-strip__btn is-done">{t.attended}</span>
            ) : (
              <button
                type="button"
                className="mhome-strip__btn"
                onClick={checkin}
                disabled={checkinBusy}
              >
                {checkinBusy ? dict.my.checkinBusy : t.checkinNow}
              </button>
            )}
            <ResubButton
              inline
              cards={att.makeup_cards ?? 0}
              shopEnabled={shopEnabled}
              onCardsChange={(cards, date) => {
                if (historical && date.startsWith(ym)) {
                  setRetry((n) => n + 1);
                }
                onResub?.(date, cards);
              }}
            />
            {checkinMsg ? (
              <p className="attendance-msg" role="status">{checkinMsg}</p>
            ) : null}
          </div>
          {historical && !past && (
            <p role="status" className="mhome-sheet__note">
              {dict.common.loading}
            </p>
          )}
          {historical && past && !past.marks && (
            <p role="alert" className="mhome-sheet__note">
              {t.calendar} · {dict.common.loadFailed}
              <button
                type="button"
                className="min-h-11 px-3 text-link"
                onClick={() => setRetry((n) => n + 1)}
              >
                {dict.common.retry}
              </button>
            </p>
          )}
          <AlmanacSection
            year={year}
            month={month}
            selected={picked}
            today={today}
            doneMap={doneMap}
            onMonth={(y, m) => {
              // 31 日翻到二月，明细跟到二月末，不保留上个月的日期。
              const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
              const target = Date.UTC(y, m - 1, Math.min(day, last));
              setPicked(new Date(target).toISOString().slice(0, 10));
            }}
            onPick={setPicked}
          />
        </>
      ) : null}
    </BottomSheet>
  );
}
