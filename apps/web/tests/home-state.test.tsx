import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeData } from "@/components/home-data";
import { useHomeData } from "@/components/use-home-data";
import { zhCN } from "@/i18n/zh-CN";
import { api } from "@/lib/api-client";
import { notifySparkChanged } from "@/lib/spark-event";

const homePath = "/api/v1/home";
const afterWrite = `${homePath}?after_attendance=1`;
const today = "2026-02-28";
const yesterday = "2026-02-27";
const member = {
  uploaded: "1 GB", downloaded: "1 GB", ratio: "1", ratioValue: 1,
  spark: "100",
};

function home(checked = false, madeUp = false): HomeData {
  return {
    attendance: {
      month: "2026年02月",
      checked_today: checked,
      total_days: 10 + Number(checked) + Number(madeUp),
      streak: checked ? (madeUp ? 3 : 1) : 0,
      makeup_cards: madeUp ? 0 : 1,
      today_reward: checked ? null : 5,
      calendar: [
        { date: yesterday, day: 27, done: madeUp, reward: 0 },
        { date: today, day: 28, done: checked, reward: checked ? 5 : 0 },
      ],
    },
  } as HomeData;
}

function pending<T = HomeData>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function mount(initial: HomeData | null) {
  return renderHook(() => useHomeData(initial, member));
}

async function wake() {
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-02-28T15:59:59Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("首页首屏与 UTC+8 日切", () => {
  it("有 SSR 数据不重取；站点跨日才刷新；卸载后不再请求", async () => {
    const get = vi.spyOn(api, "get").mockResolvedValue(home());
    const { result, unmount } = mount(home(true));
    await wake();
    await act(async () => { await vi.advanceTimersByTimeAsync(999); });
    expect(get).not.toHaveBeenCalled();
    expect(result.current.data?.attendance.checked_today).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(get).toHaveBeenCalledWith(homePath);
    expect(result.current.data?.attendance.checked_today).toBe(false);
    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(86_400_000); });
    await wake();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("后台定时器冻结多日，唤醒时一次补齐，当天切换不再刷新", async () => {
    const get = vi.spyOn(api, "get").mockResolvedValue(home());
    const { result } = mount(home(true));
    vi.setSystemTime(new Date("2026-03-02T16:00:00Z"));
    await wake();
    await wake();
    expect(get).toHaveBeenCalledTimes(1);
    expect(result.current.data?.attendance.checked_today).toBe(false);
  });

  it("无首屏数据时加载失败可手动重试", async () => {
    const get = vi.spyOn(api, "get")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(home());
    const { result } = mount(null);
    await act(async () => {});
    expect(result.current.failed).toBe(true);
    expect(result.current.data).toBeNull();
    await act(async () => { await result.current.load(); });
    expect(result.current.failed).toBe(false);
    expect(result.current.data).toEqual(home());
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("跨日离线后重新唤醒，昨天的已签到不会阻塞今日签到", async () => {
    const get = vi.spyOn(api, "get")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(home());
    const { result } = mount(home(true));
    vi.setSystemTime(new Date("2026-02-28T16:02:00Z"));
    await wake();
    expect(result.current.failed).toBe(true);
    await wake();
    expect(get).toHaveBeenCalledTimes(2);
    expect(result.current.data?.attendance.checked_today).toBe(false);
  });

  it("跨日迟到的签到回执不会在新日历上重复入账", async () => {
    const post = pending<{ reward: number; streak: number }>();
    vi.spyOn(api, "post").mockReturnValueOnce(post.promise);
    const march = home();
    march.attendance.month = "2026年03月";
    march.attendance.calendar = [
      { date: "2026-03-01", day: 1, done: false, reward: 0 },
    ];
    const get = vi.spyOn(api, "get")
      .mockResolvedValueOnce(march)
      .mockRejectedValueOnce(new Error("offline"));
    const { result } = mount(home());
    let checkin!: Promise<void>;
    await act(async () => { checkin = result.current.checkin(); });
    vi.setSystemTime(new Date("2026-02-28T16:00:02Z"));
    await wake();
    await act(async () => {
      post.resolve({ reward: 5, streak: 1 });
      await checkin;
    });
    expect(get.mock.calls).toEqual([[homePath], [afterWrite]]);
    expect(result.current.data).toEqual(march);
    expect(result.current.checkinBusy).toBe(false);
  });
});

describe("签到和补签写入后的回读", () => {
  it("同一帧多入口签到只提交一次，回读失败保留当日奖励", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({
      reward: 5, streak: 1, gacha_ticket: true,
    });
    const get = vi.spyOn(api, "get").mockRejectedValue(new Error("offline"));
    const { result } = mount(home());
    await act(async () => {
      await Promise.all([result.current.checkin(), result.current.checkin()]);
    });
    expect(get).toHaveBeenCalledWith(afterWrite);
    expect(result.current.data?.attendance).toEqual(home(true).attendance);
    expect(result.current.checkinMsg).toContain(zhCN.my.checkinTicket);
    expect(result.current.checkinBusy).toBe(false);
    await act(async () => { await result.current.checkin(); });
    expect(post).toHaveBeenCalledTimes(1);
    get.mockResolvedValueOnce(home(true));
    await act(async () => { await result.current.load(); });
    expect(get).toHaveBeenNthCalledWith(2, afterWrite);
    expect(result.current.failed).toBe(false);
    get.mockResolvedValueOnce(home(true));
    await act(async () => { await result.current.load(); });
    expect(get).toHaveBeenNthCalledWith(3, homePath);
  });

  it("多次余额广播乱序返回时保持最新余额", async () => {
    const old = pending<{ balance: number }>();
    vi.spyOn(api, "get")
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({ balance: 112 });
    const { result } = mount(home());
    await act(async () => {
      notifySparkChanged();
      notifySparkChanged();
    });
    expect(result.current.me?.spark).toBe("112");
    await act(async () => { old.resolve({ balance: 105 }); });
    expect(result.current.me?.spark).toBe("112");
  });

  it("提交超时但主库已签到，恢复余额并避免重复写入", async () => {
    const post = vi.spyOn(api, "post").mockRejectedValue(new Error("timeout"));
    const get = vi.spyOn(api, "get")
      .mockResolvedValueOnce(home(true))
      .mockResolvedValueOnce({ balance: 105 });
    const { result } = mount(home());
    await act(async () => { await result.current.checkin(); });
    expect(get).toHaveBeenNthCalledWith(1, afterWrite);
    expect(get).toHaveBeenNthCalledWith(2, "/api/v1/me/spark");
    expect(result.current.me?.spark).toBe("105");
    expect(result.current.checkinMsg).toBe(zhCN.home2.attended);
    expect(result.current.data?.attendance.checked_today).toBe(true);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("主库确认未签到，反馈失败并允许重试", async () => {
    const post = vi.spyOn(api, "post")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ reward: 5, streak: 1 });
    vi.spyOn(api, "get")
      .mockResolvedValueOnce(home())
      .mockResolvedValueOnce(home(true));
    const { result } = mount(home());
    await act(async () => { await result.current.checkin(); });
    expect(result.current.checkinMsg).toBe(zhCN.home2.checkinFail);
    expect(result.current.checkinBusy).toBe(false);
    await act(async () => { await result.current.checkin(); });
    expect(post).toHaveBeenCalledTimes(2);
    expect(result.current.data?.attendance.checked_today).toBe(true);
  });

  it.each(["成功", "失败"])("过期补签回读%s不回滚最新签到", async (outcome) => {
    const old = pending();
    const latest = home(true, true);
    const get = vi.spyOn(api, "get")
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(latest);
    vi.spyOn(api, "post").mockResolvedValue({ reward: 5, streak: 3 });
    const { result } = mount(home());
    act(() => { result.current.onResub(yesterday, 0); });
    expect(result.current.data?.attendance).toMatchObject({
      total_days: 11, makeup_cards: 0, today_reward: null,
    });
    await act(async () => { await result.current.checkin(); });
    expect(get.mock.calls).toEqual([[afterWrite], [afterWrite]]);
    await act(async () => {
      if (outcome === "成功") old.resolve(home(false, true));
      else old.reject(new Error("offline"));
    });
    expect(result.current.data).toEqual(latest);
    expect(result.current.failed).toBe(false);
  });

  it("超时签到的回读晚于补签，不把已确认签到报成失败", async () => {
    const old = pending();
    const latest = home(true, true);
    vi.spyOn(api, "post").mockRejectedValue(new Error("timeout"));
    vi.spyOn(api, "get")
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(latest);
    const { result } = mount(home());
    let checkin!: Promise<void>;
    await act(async () => { checkin = result.current.checkin(); });
    expect(result.current.checkinBusy).toBe(true);
    await act(async () => { result.current.onResub(yesterday, 0); });
    expect(result.current.data).toEqual(latest);
    await act(async () => {
      old.resolve(home(true));
      await checkin;
    });
    expect(result.current.checkinMsg).not.toBe(zhCN.home2.checkinFail);
    expect(result.current.data).toEqual(latest);
    expect(result.current.checkinBusy).toBe(false);
  });
});
