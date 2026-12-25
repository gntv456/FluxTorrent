import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within }
  from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminTrackers, type TrackerUrlRow } from
  "@/components/admin-trackers";
import { zhCN } from "@/i18n/zh-CN";

const t = zhCN.adminTrackers;
const rowUrl = "https://tr.example/announce";
const rows: TrackerUrlRow[] = [
  {
    id: 1,
    url: rowUrl,
    is_default: true,
    enabled: true,
    priority: 5,
    updated_at: "2026-01-02T03:04:05Z",
  },
];
const called: { url: string; method: string; body?: string }[] = [];
let failPut = false;
let putGate: Promise<void> | null = null;
let initialGetGate: Promise<Response> | null = null;

beforeEach(() => {
  called.length = 0;
  failPut = false;
  putGate = null;
  initialGetGate = null;
  document.cookie = "flux_csrf=test; path=/";
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? init.body : undefined;
      called.push({ url, method, body });
      if (method === "PUT" && failPut) {
        return new Response(
          JSON.stringify({ code: 4001, data: null, message: "URL 冲突" }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        );
      }
      if (method === "PUT" && putGate) await putGate;
      if (method === "GET" && initialGetGate) {
        const pending = initialGetGate;
        initialGetGate = null;
        return pending;
      }
      const data = method === "GET" ? rows : { ok: true };
      return new Response(
        JSON.stringify({ code: 0, data, message: "ok" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  );
  vi.stubGlobal("fetch", fetchMock);
});

const placeholder = "https://tracker.example.com/announce";

function dialogNamed(name: string) {
  return screen.findByRole("dialog", { name });
}

describe("Tracker URL 配置：表单收进弹窗", () => {
  it("初始只显示列表与新建按钮，不渲染表单", async () => {
    render(<AdminTrackers />);
    await screen.findByText(rowUrl);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(t.hint)).toBeNull();
    expect(screen.queryByPlaceholderText(placeholder)).toBeNull();
    expect(document.querySelector(".cmgmt-form")).toBeNull();
    expect(screen.getByRole("button", { name: t.formNew }))
      .toBeInTheDocument();
  });

  it("新建：打开弹窗，取消关闭并重置草稿", async () => {
    render(<AdminTrackers />);
    await screen.findByText(rowUrl);
    await userEvent.click(
      screen.getByRole("button", { name: t.formNew }),
    );
    const dlg = await dialogNamed(t.formNew);
    expect(dlg.querySelector(".brand-panel")).toBeNull();
    expect(dlg.querySelector(".cmgmt-form")).not.toBeNull();
    expect(within(dlg).getByText(t.hint)).toBeInTheDocument();
    const input = within(dlg).getByPlaceholderText(placeholder);
    expect(input).toHaveValue("");
    await userEvent.type(input, "https://x.example/announce");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.cancel }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(
      screen.getByRole("button", { name: t.formNew }),
    );
    const again = await dialogNamed(t.formNew);
    expect(within(again).getByPlaceholderText(placeholder)).toHaveValue("");
  });

  it("编辑：回填原值，保存走 PUT 并关闭刷新", async () => {
    render(<AdminTrackers />);
    await screen.findByText(rowUrl);
    await userEvent.click(
      screen.getByRole("button", { name: t.edit }),
    );
    const dlg = await dialogNamed("编辑 #1");
    expect(within(dlg).getByDisplayValue(rowUrl)).toBeInTheDocument();
    expect(within(dlg).getByDisplayValue("5")).toBeInTheDocument();
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.save }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const put = called.find((c) => c.method === "PUT");
    expect(put?.url).toContain("/api/v1/admin/tracker-urls/1");
    expect(JSON.parse(put?.body ?? "{}")).toEqual({
      url: rowUrl,
      is_default: true,
      enabled: true,
      priority: 5,
    });
    await waitFor(() => {
      const gets = called.filter((c) => c.method === "GET");
      expect(gets.length).toBeGreaterThanOrEqual(2);
    });
    expect(screen.getByText(t.saved)).toBeInTheDocument();
  });

  it("新建：填 URL 后保存走 POST", async () => {
    render(<AdminTrackers />);
    await screen.findByText(rowUrl);
    await userEvent.click(
      screen.getByRole("button", { name: t.formNew }),
    );
    const dlg = await dialogNamed(t.formNew);
    await userEvent.type(
      within(dlg).getByPlaceholderText(placeholder),
      "https://new.example/announce",
    );
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.save }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const post = called.find((c) => c.method === "POST");
    expect(post?.url).toContain("/api/v1/admin/tracker-urls");
    expect(JSON.parse(post?.body ?? "{}")).toEqual({
      url: "https://new.example/announce",
      is_default: false,
      enabled: true,
      priority: 0,
    });
  });

  it("保存失败：提示显示在弹窗内，弹窗保持打开", async () => {
    failPut = true;
    render(<AdminTrackers />);
    await screen.findByText(rowUrl);
    await userEvent.click(
      screen.getByRole("button", { name: t.edit }),
    );
    const dlg = await dialogNamed("编辑 #1");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.save }),
    );
    await waitFor(() =>
      expect(within(dlg).getByText("URL 冲突")).toBeInTheDocument(),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("提交中：连点只发一次，ESC/遮罩/取消不关", async () => {
    let release!: () => void;
    putGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    render(<AdminTrackers />);
    await screen.findByText(rowUrl);
    await userEvent.click(
      screen.getByRole("button", { name: t.edit }),
    );
    const dlg = await dialogNamed("编辑 #1");
    const submit = within(dlg).getByRole("button", { name: t.save });
    await userEvent.dblClick(submit);
    const puts = () => called.filter((c) => c.method === "PUT");
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(submit).toBeDisabled();
    const cancel = within(dlg).getByRole("button", { name: t.cancel });
    expect(cancel).toBeDisabled();
    fireEvent.click(cancel);
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(dlg.parentElement as HTMLElement);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(puts()).toHaveLength(1);
  });

  it("保存失败 alert 不走 3 秒 flash，直到关闭才消失", async () => {
    failPut = true;
    render(<AdminTrackers />);
    await screen.findByText(rowUrl);
    await userEvent.click(
      screen.getByRole("button", { name: t.edit }),
    );
    const dlg = await dialogNamed("编辑 #1");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.save }),
    );
    const alert = await within(dlg).findByRole("alert");
    expect(alert).toHaveTextContent("URL 冲突");
    await new Promise((resolve) => setTimeout(resolve, 3200));
    expect(within(dlg).getByRole("alert")).toHaveTextContent("URL 冲突");
    expect(screen.queryByText(t.saved)).toBeNull();
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.cancel }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(
      screen.getByRole("button", { name: t.edit }),
    );
    const again = await dialogNamed("编辑 #1");
    expect(within(again).queryByRole("alert")).toBeNull();
  }, 10000);

  it("ESC 与遮罩都能关闭，且重新打开是空草稿", async () => {
    render(<AdminTrackers />);
    await screen.findByText(rowUrl);
    await userEvent.click(
      screen.getByRole("button", { name: t.formNew }),
    );
    let dlg = await dialogNamed(t.formNew);
    await userEvent.type(
      within(dlg).getByPlaceholderText(placeholder),
      "https://esc.example/announce",
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(
      screen.getByRole("button", { name: t.formNew }),
    );
    dlg = await dialogNamed(t.formNew);
    expect(within(dlg).getByPlaceholderText(placeholder)).toHaveValue("");
    await userEvent.click(dlg.parentElement as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("弹窗打开后才返回的初始 GET 失败：弹窗内与关闭后都持续可见", async () => {
    let release!: (r: Response) => void;
    initialGetGate = new Promise<Response>((r) => {
      release = r;
    });
    render(<AdminTrackers />);
    await userEvent.click(
      screen.getByRole("button", { name: t.formNew }),
    );
    const dlg = await dialogNamed(t.formNew);
    await act(async () => {
      release(
        new Response(
          JSON.stringify({
            code: 5001,
            data: null,
            message: "Tracker 读取被拒",
          }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        ),
      );
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(await within(dlg).findByRole("alert")).toHaveTextContent(
      "Tracker 读取被拒",
    );
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.cancel }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("alert")).toHaveTextContent("Tracker 读取被拒");
  });
});
