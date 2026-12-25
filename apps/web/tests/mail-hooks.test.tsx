import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { zhCN } from "@/i18n/zh-CN";
import type { NoteRow } from "@/components/mail/types";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-client")>()),
  api: { get: mocks.get, post: vi.fn() },
}));

import { useTicketNotes } from "@/components/mail/use-mail-fetch";
import { MailList } from "@/components/mail/mail-list";

function note(id: number, body: string): NoteRow {
  return {
    id, staffmessage_id: 1, sender_user_id: 1, body,
    created_at: "2026-12-24T00:00:00Z",
  };
}

function defer<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const seen: ({ rows: NoteRow[] | null; error: boolean })[] = [];
function Probe({ id }: { id: number }) {
  const r = useTicketNotes(id, false, 0);
  seen.push(r);
  return <div>{r.rows?.map((n) => n.body).join(",") ?? "loading"}</div>;
}

describe("useTicketNotes 按 ticket key 防串单", () => {
  beforeEach(() => { mocks.get.mockReset(); seen.length = 0; });

  it("切单首帧不返回上一张单的追问，随后只显示新单", async () => {
    mocks.get.mockResolvedValueOnce([note(1, "old-note")]);
    const { rerender } = render(<Probe id={1} />);
    await screen.findByText("old-note");
    const d = defer<NoteRow[]>();
    mocks.get.mockReturnValueOnce(d.promise);
    seen.length = 0;
    rerender(<Probe id={2} />);
    // 切单提交的首批 render 里必须是 loading（不能出现 old-note）。
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s.rows === null)).toBe(true);
    await act(async () => {
      d.resolve([note(2, "new-note")]);
      await d.promise;
    });
    await screen.findByText("new-note");
    expect(screen.queryByText("old-note")).toBeNull();
  });

  it("旧单迟到响应不覆盖当前单", async () => {
    const d1 = defer<NoteRow[]>();
    mocks.get.mockReturnValueOnce(d1.promise);
    const { rerender } = render(<Probe id={1} />);
    mocks.get.mockResolvedValueOnce([note(2, "new-note")]);
    rerender(<Probe id={2} />);
    await screen.findByText("new-note");
    await act(async () => {
      d1.resolve([note(1, "old-note")]);
      await d1.promise;
    });
    expect(screen.getByText("new-note")).toBeInTheDocument();
    expect(screen.queryByText("old-note")).toBeNull();
  });
});

const listBase = {
  rows: [], countLabel: null, loading: false, error: null,
  selectedId: null, onSelect: () => {}, onRetry: () => {},
  emptyText: "empty",
};

describe("MailList 搜索防抖不跨视图泄漏", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("未提交草稿随切视图清掉，不会提交到新视图", () => {
    const onSearch = vi.fn();
    const { rerender } = render(
      <MailList {...listBase} view="pm" search="" onSearch={onSearch} />,
    );
    fireEvent.change(screen.getByLabelText(zhCN.mail.searchPh), {
      target: { value: "bar" },
    });
    rerender(
      <MailList {...listBase} view="notices" search=""
        onSearch={onSearch} />,
    );
    act(() => { vi.advanceTimersByTime(400); });
    expect(onSearch).not.toHaveBeenCalled();
    expect(screen.getByLabelText(zhCN.mail.searchPh)).toHaveValue("");
  });

  it("切视图清空已提交搜索时不回写旧 q，新输入仍正常提交", () => {
    const onSearch = vi.fn();
    const { rerender } = render(
      <MailList {...listBase} view="pm" search="foo" onSearch={onSearch} />,
    );
    rerender(
      <MailList {...listBase} view="notices" search=""
        onSearch={onSearch} />,
    );
    act(() => { vi.advanceTimersByTime(400); });
    expect(onSearch).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(zhCN.mail.searchPh), {
      target: { value: "new" },
    });
    act(() => { vi.advanceTimersByTime(400); });
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith("new");
  });
});
