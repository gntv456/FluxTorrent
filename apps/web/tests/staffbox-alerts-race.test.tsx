import { useState } from "react";
import {
  act, fireEvent, render, screen, waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StaffAlerts } from "@/components/staff-box-alerts";
import type { StaffMsg } from "@/components/staff-box-shared";
import { zhCN } from "@/i18n/zh-CN";
import { LocaleProvider } from "@/i18n/client";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function row(id: number, subject: string): StaffMsg {
  return {
    id, username: "u", subject, body: "b", answered: 0,
    answered_by: null, answer: null, answered_at: null,
    ticket_status: 0, priority: 0, assigned_to: null,
    created_at: "2026-12-22T00:00:00Z",
  };
}

function response(data: StaffMsg[], total: number, facets: string) {
  const h: Record<string, string> = {
    "content-type": "application/json",
    "x-total-count": String(total),
    "x-facets": facets,
  };
  return {
    ok: true, status: 200,
    headers: { get: (k: string) => h[k.toLowerCase()] ?? null },
    json: async () => ({ code: 0, message: "ok", data, request_id: "t" }),
  } as unknown as Response;
}

function deferred() {
  let resolve!: (r: Response) => void;
  const promise = new Promise<Response>((fn) => { resolve = fn; });
  return { promise, resolve };
}

function Harness({ onTotal }: { onTotal: (n: number | null) => void }) {
  const [answered, setAnswered] =
    useState<"0" | "1" | "all">("0");
  return (
    <StaffAlerts
      answered={answered}
      cat=""
      onTotal={onTotal}
      onPick={(p) => { if (p.answered) setAnswered(p.answered); }}
    />
  );
}

describe("StaffAlerts 请求代次", () => {
  it("旧筛选的迟到响应被丢弃且旧请求被取消", async () => {
    const waiters: Array<ReturnType<typeof deferred>> = [];
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) => {
      const d = deferred();
      waiters.push(d);
      return d.promise;
    });
    vi.stubGlobal("fetch", fetchMock);
    const onTotal = vi.fn();
    render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        <Harness onTotal={onTotal} />
      </LocaleProvider>,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const firstSignal =
      (fetchMock.mock.calls[0][1] as RequestInit).signal as AbortSignal;
    fireEvent.click(
      screen.getByRole("button", { name: zhCN.staffbox.archived }),
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(firstSignal.aborted).toBe(true);
    await act(async () => {
      waiters[1].resolve(
        response([row(2, "current-archived")], 100, "cheat:1"),
      );
    });
    expect(await screen.findByText("current-archived")).toBeInTheDocument();
    expect(onTotal).toHaveBeenLastCalledWith(null);
    await act(async () => {
      waiters[0].resolve(
        response([row(1, "stale-pending")], 200, "cheat:2"),
      );
    });
    expect(screen.queryByText("stale-pending")).not.toBeInTheDocument();
    expect(screen.getByText("current-archived")).toBeInTheDocument();
    expect(onTotal).toHaveBeenLastCalledWith(null);
  });
});
