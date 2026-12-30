"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import { api } from "@/lib/api-client";
import { withTicketNote, type CheckinResp } from "@/lib/checkin-msg";
import { useSparkSync } from "@/lib/spark-event";
import { applyResub, attOf, todayStr } from "./attendance";
import type { HomeData } from "./home-data";
import type { CockpitMe } from "./home-cockpit";

/** 三处签到按钮共享提交锁。初始 SSR、签到与补签回读只有最后一次请求能更新页面。 */
export function useHomeData(
  initial: HomeData | null,
  member: CockpitMe | null,
) {
  const { dict, currency, locale } = useI18n();
  const [data, setData] = useState(initial);
  const [failed, setFailed] = useState(false);
  const [checkinBusy, setCheckinBusy] = useState(false);
  const [checkinMsg, setCheckinMsg] = useState<string | null>(null);
  const [spark, setSpark] = useState<string>();
  const request = useRef(0);
  const locked = useRef(false);
  const loadedDay = useRef(todayStr());
  const pendingWrite = useRef(false);
  const balanceRequest = useRef(0);

  const load = useCallback(async (afterAttendance = false) => {
    const id = ++request.current;
    if (afterAttendance) pendingWrite.current = true;
    const day = todayStr();
    setFailed(false);
    try {
      const next = await api.get<HomeData>(
        pendingWrite.current
          ? "/api/v1/home?after_attendance=1"
          : "/api/v1/home",
      );
      if (request.current !== id) return;
      loadedDay.current = day;
      pendingWrite.current = false;
      setData(next);
      return next;
    } catch {
      if (request.current !== id) return;
      setFailed(true);
      return null;
    }
  }, []);

  useEffect(() => {
    setData(initial);
    setFailed(false);
    setCheckinMsg(null);
    setSpark(undefined);
    loadedDay.current = todayStr();
    pendingWrite.current = false;
    if (!initial) void load();
    // 站点日界为 UTC+8。后台标签页可能冻结定时器，唤醒时另做一次核对。
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      clearTimeout(timer);
      const now = todayStr();
      if (now !== loadedDay.current) {
        setCheckinMsg(null);
        void load();
      }
      const next = Date.parse(`${now}T00:00:00+08:00`) + 86_400_000;
      timer = setTimeout(schedule, Math.max(100, next - Date.now() + 100));
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("online", schedule);
    return () => {
      request.current++;
      balanceRequest.current++;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("online", schedule);
    };
  }, [initial, load]);

  async function refreshSpark() {
    if (!member) return;
    const id = ++balanceRequest.current;
    try {
      const { balance } = await api.get<{ balance: number }>(
        "/api/v1/me/spark",
      );
      if (balanceRequest.current === id && Number.isFinite(balance)) {
        setSpark(balance.toLocaleString(dateLocale(locale)));
      }
    } catch {
      // 保留上次已知余额。
    }
  }
  useSparkSync(refreshSpark);

  async function checkin() {
    const att = data && attOf(data);
    if (locked.current || !att || att.checked_today) return;
    locked.current = true;
    setCheckinBusy(true);
    setCheckinMsg(null);
    const today = todayStr();
    try {
      const r = await api.post<CheckinResp>("/api/v1/attendance/checkin");
      if (today !== todayStr()) {
        // 跨日响应未携带结算日期，不能把昨天的签到记在新一天。
        await load(true);
        return;
      }
      setCheckinMsg(
        withTicketNote(
          dict.my.checkinOk
            .replace("{reward}", String(r.reward))
            .replace("{streak}", String(r.streak))
            .replace("{magic}", currency),
          dict.my,
          r,
        ),
      );
      setData((prev) => {
        const a = prev && attOf(prev);
        if (!prev || !a || a.checked_today) return prev;
        return {
          ...prev,
          attendance: {
            ...a,
            checked_today: true,
            today_reward: null,
            streak: r.streak,
            total_days: a.total_days + 1,
            calendar: a.calendar.map((d) =>
              d.date === today ? { ...d, done: true, reward: r.reward } : d,
            ),
          },
        };
      });
      void load(true);
    } catch {
      // 其它标签页已签到、请求超时但服务端已入账等情况均以回查为准，不重复写入。
      const next = await load(true);
      // 更晚的补签或日切请求已接管刷新，不用过期结果误报签到失败。
      if (next === undefined || today !== todayStr()) return;
      if (next && attOf(next)?.checked_today) {
        setCheckinMsg(dict.home2.attended);
        void refreshSpark();
      } else {
        setCheckinMsg(dict.home2.checkinFail);
      }
    } finally {
      locked.current = false;
      setCheckinBusy(false);
    }
  }

  function onResub(date: string, cards: number) {
    setData((prev) => prev && applyResub(prev, date, cards));
    void load(true);
  }

  return {
    data,
    failed,
    load,
    checkin,
    checkinBusy,
    checkinMsg,
    onResub,
    me: member && spark != null ? { ...member, spark } : member,
  };
}
