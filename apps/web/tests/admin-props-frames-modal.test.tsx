import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent, render, screen, waitFor, within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FramesPanel } from "@/components/admin-props-frames";
import type { FrameRow } from "@/components/admin-props-shared";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";
import { api } from "@/lib/api-client";

const at = zhCN.adminProps;
const cancel = zhCN.common.cancel;
const closeLabel = zhCN.review.ariaClose;
const priceLabel = at.fPrice.replace("{magic}", "魔力");

type Call = { url: string; method: string; body?: Record<string, unknown> };

const defaultCss =
  "border-color:#2fa878; box-shadow: 0 0 0 2px " +
  "rgba(47,168,120,.5), 0 0 12px rgba(47,168,120,.85);";

const initialFrame: FrameRow = {
  id: 3,
  name: "星辰头像框",
  css: "border-color:#2fa878; box-shadow: 0 0 12px #fff",
  image_url: "https://example.com/frame.png",
  price: 500,
  sort: 2,
  worn_count: 1,
};

let calls: Call[] = [];
let serverFrames: FrameRow[] = [];
let writeError: string | null = null;
let openGate = () => {};
let gate: Promise<void> | null = null;

function holdWrites() {
  gate = new Promise<void>((resolve) => {
    openGate = resolve;
  });
}

function resumeWrites() {
  openGate();
  openGate = () => {};
  gate = null;
}

function reply(data: unknown, message = "ok", code = 0) {
  return new Response(JSON.stringify({ code, data, message }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  calls = [];
  serverFrames = [{ ...initialFrame }];
  writeError = null;
  gate = null;
  openGate = () => {};
  document.cookie = "flux_csrf=test; path=/";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : undefined;
      calls.push({ url, method, body });
      if (method !== "GET" && gate) await gate;
      if (method !== "GET" && writeError) {
        return reply(null, writeError, 5001);
      }
      if (method === "GET" && url.endsWith("/admin/avatar-frames")) {
        return reply(serverFrames);
      }
      if (method === "PUT" && url.endsWith("/admin/avatar-frames/3")) {
        serverFrames = serverFrames.map((f) =>
          f.id === 3 ? { ...f, ...(body as Partial<FrameRow>) } : f,
        );
        return reply(null);
      }
      if (method === "POST" && url.endsWith("/admin/avatar-frames")) {
        serverFrames = [
          ...serverFrames,
          {
            id: 9,
            worn_count: 0,
            ...(body as Omit<FrameRow, "id" | "worn_count">),
          },
        ];
        return reply(null);
      }
      return reply(null);
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

function FramesHarness() {
  const [frames, setFrames] = React.useState<FrameRow[]>(() =>
    serverFrames.map((f) => ({ ...f })),
  );
  const load = React.useCallback(async () => {
    setFrames(await api.get<FrameRow[]>("/api/v1/admin/avatar-frames"));
  }, []);
  return (
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <FramesPanel frames={frames} currency="魔力" load={load} />
    </LocaleProvider>
  );
}

function wrap() {
  return render(<FramesHarness />);
}

const forms = () => document.querySelectorAll(".cmgmt-form");
const btn = (scope: HTMLElement, name: string) =>
  within(scope).getByRole("button", { name });

describe("头像框库表单收进弹窗", () => {
  it("初始只留新建按钮；取消、关闭、ESC、遮罩都清理草稿", async () => {
    wrap();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(forms()).toHaveLength(0);
    expect(screen.getByText(initialFrame.name)).toBeInTheDocument();
    const newBtn = () =>
      screen.getByRole("button", { name: at.frameNew });

    await userEvent.click(newBtn());
    let dlg = await screen.findByRole("dialog", { name: at.frameNew });
    expect(forms()).toHaveLength(1);
    await userEvent.type(within(dlg).getByLabelText(at.fName), "草稿框");
    await userEvent.click(btn(dlg, cancel));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(forms()).toHaveLength(0);

    await userEvent.click(newBtn());
    dlg = await screen.findByRole("dialog", { name: at.frameNew });
    expect((within(dlg).getByLabelText(at.fName) as HTMLInputElement).value)
      .toBe("");
    await userEvent.click(btn(dlg, closeLabel));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await userEvent.click(newBtn());
    dlg = await screen.findByRole("dialog", { name: at.frameNew });
    await userEvent.type(within(dlg).getByLabelText(at.fName), "ESC 草稿");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(forms()).toHaveLength(0);

    await userEvent.click(newBtn());
    dlg = await screen.findByRole("dialog", { name: at.frameNew });
    expect((within(dlg).getByLabelText(at.fName) as HTMLInputElement).value)
      .toBe("");
    await userEvent.type(within(dlg).getByLabelText(at.fName), "遮罩草稿");
    fireEvent.click(dlg.parentElement as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(forms()).toHaveLength(0);
  });

  it("编辑回填原值，保存 PUT 后收起并刷新", async () => {
    wrap();
    const table = screen.getByText(initialFrame.name).closest("table");
    if (!table) throw new Error("frames table missing");
    await userEvent.click(within(table).getByRole("button", { name: at.edit }));
    const title = at.frameEdit.replace("{id}", "3");
    const dlg = await screen.findByRole("dialog", { name: title });
    expect((within(dlg).getByLabelText(at.fName) as HTMLInputElement).value)
      .toBe(initialFrame.name);
    expect((within(dlg).getByLabelText(priceLabel) as HTMLInputElement).value)
      .toBe("500");
    expect((within(dlg).getByLabelText(at.fImage) as HTMLInputElement).value)
      .toBe(initialFrame.image_url);
    const name = within(dlg).getByLabelText(at.fName);
    await userEvent.clear(name);
    await userEvent.type(name, "改名头像框");
    await userEvent.click(btn(dlg, at.save));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const put = calls.find((c) =>
      c.method === "PUT" && c.url.endsWith("/admin/avatar-frames/3"),
    );
    expect(put?.body).toEqual({
      name: "改名头像框",
      css: initialFrame.css,
      image_url: initialFrame.image_url,
      price: 500,
      sort: 2,
    });
    await waitFor(() =>
      expect(
        calls.filter(
          (c) =>
            c.method === "GET" && c.url.endsWith("/admin/avatar-frames"),
        ),
      ).toHaveLength(1),
    );
    expect(await screen.findByText("改名头像框")).toBeInTheDocument();
  });

  it("编辑取消后再次打开仍回填原值，不保留未保存草稿", async () => {
    wrap();
    const table = screen.getByText(initialFrame.name).closest("table");
    if (!table) throw new Error("frames table missing");
    await userEvent.click(within(table).getByRole("button", { name: at.edit }));
    let dlg = await screen.findByRole("dialog", {
      name: at.frameEdit.replace("{id}", "3"),
    });
    const name = within(dlg).getByLabelText(at.fName);
    await userEvent.clear(name);
    await userEvent.type(name, "不要保存的改名");
    await userEvent.click(btn(dlg, cancel));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(within(table).getByRole("button", { name: at.edit }));
    dlg = await screen.findByRole("dialog", {
      name: at.frameEdit.replace("{id}", "3"),
    });
    expect((within(dlg).getByLabelText(at.fName) as HTMLInputElement).value)
      .toBe(initialFrame.name);
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("新建保存失败提示留在弹窗内，草稿保留且可重试", async () => {
    wrap();
    await userEvent.click(screen.getByRole("button", { name: at.frameNew }));
    const dlg = await screen.findByRole("dialog", { name: at.frameNew });
    const name = within(dlg).getByLabelText(at.fName) as HTMLInputElement;
    await userEvent.type(name, "失败重试头像框");
    writeError = "头像框保存被拒";
    await userEvent.click(btn(dlg, at.save));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent(
      "头像框保存被拒",
    );
    expect(screen.getByRole("dialog")).toBe(dlg);
    expect(name.value).toBe("失败重试头像框");

    writeError = null;
    await userEvent.click(btn(dlg, at.save));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const post = calls.find((c) =>
      c.method === "POST" && c.url.endsWith("/admin/avatar-frames"),
    );
    expect(post?.body).toEqual({
      name: "失败重试头像框",
      css: defaultCss,
      image_url: null,
      price: 5000,
      sort: 20,
    });
    await waitFor(() =>
      expect(
        calls.filter(
          (c) =>
            c.method === "GET" && c.url.endsWith("/admin/avatar-frames"),
        ),
      ).toHaveLength(1),
    );
    expect(await screen.findByText("失败重试头像框")).toBeInTheDocument();
  });

  it("保存中 ESC、遮罩、取消、重开入口都不能关闭或重置；完成才关闭", async () => {
    wrap();
    const table = screen.getByText(initialFrame.name).closest("table");
    if (!table) throw new Error("frames table missing");
    await userEvent.click(within(table).getByRole("button", { name: at.edit }));
    const title = at.frameEdit.replace("{id}", "3");
    const dlg = await screen.findByRole("dialog", { name: title });
    const name = within(dlg).getByLabelText(at.fName);
    await userEvent.clear(name);
    await userEvent.type(name, "在途改名");
    holdWrites();
    await userEvent.click(btn(dlg, at.save));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "PUT")).toBe(true),
    );
    expect(btn(dlg, cancel)).toBeDisabled();
    fireEvent.click(btn(dlg, cancel));
    await userEvent.keyboard("{Escape}");
    fireEvent.click(dlg.parentElement as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: at.frameNew }));
    fireEvent.click(screen.getByRole("button", { name: at.edit }));
    expect(screen.getByRole("dialog", { name: title })).toBe(dlg);
    expect(name).toHaveValue("在途改名");
    resumeWrites();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
