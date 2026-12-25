import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent, render, screen, waitFor, within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminProps } from "@/components/admin-props";
import type { FrameRow, ShopItemRow } from "@/components/admin-props-shared";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

const at = zhCN.adminProps;
const cancel = zhCN.common.cancel;
const closeLabel = zhCN.review.ariaClose;

type Call = { url: string; method: string; body?: Record<string, unknown> };

const initialItem: ShopItemRow = {
  id: 7,
  name: "测试道具A",
  kind: "custom_title",
  price: 100,
  config: { title: "旧头衔" },
  active: true,
  stock_quota: 5,
  stock_used: 1,
};

const initialFrame: FrameRow = {
  id: 3,
  name: "星辰头像框",
  css: "border-color:#2fa878",
  image_url: null,
  price: 500,
  sort: 2,
  worn_count: 1,
};

let calls: Call[] = [];
let items: ShopItemRow[] = [];
let frames: FrameRow[] = [];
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
  items = [{ ...initialItem, config: { ...initialItem.config } }];
  frames = [{ ...initialFrame }];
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
      if (url.includes("/admin/shop-items")) {
        if (method === "GET") return reply(items);
        if (method === "PUT") {
          items = items.map((it) =>
            it.id === 7 ? { ...it, ...(body as Partial<ShopItemRow>) } : it,
          );
          return reply(null);
        }
        if (method === "POST") {
          items = [
            ...items,
            {
              id: 8,
              ...(body as Omit<ShopItemRow, "id" | "stock_used">),
              stock_used: 0,
            },
          ];
          return reply(null);
        }
      }
      if (method === "GET" && url.includes("/admin/user-props")) {
        return reply([]);
      }
      if (method === "GET" && url.endsWith("/admin/avatar-frames")) {
        return reply(frames);
      }
      if (method === "GET" && url.includes("/admin/shop-orders")) {
        return reply({ rows: [], total: 0, page: 1, per_page: 20 });
      }
      return reply(null);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function wrap() {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <AdminProps />
    </LocaleProvider>,
  );
}

async function loaded() {
  wrap();
  await screen.findByText(initialItem.name);
  await screen.findByText(initialFrame.name);
}

const forms = () => document.querySelectorAll(".cmgmt-form");
const btn = (scope: HTMLElement, name: string) =>
  within(scope).getByRole("button", { name });

describe("道具管理表单收进弹窗", () => {
  it("初始不留表单；新建、取消、关闭都清理草稿", async () => {
    await loaded();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(forms()).toHaveLength(0);
    expect(screen.queryByText(at.fConfig)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: at.formNew }));
    let dlg = await screen.findByRole("dialog", { name: at.formNew });
    expect(forms()).toHaveLength(1);
    const name = within(dlg).getByLabelText(at.fName);
    await userEvent.type(name, "草稿道具");
    expect((name as HTMLInputElement).value).toBe("草稿道具");
    await userEvent.click(btn(dlg, cancel));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(forms()).toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: at.formNew }));
    dlg = await screen.findByRole("dialog", { name: at.formNew });
    expect((within(dlg).getByLabelText(at.fName) as HTMLInputElement).value)
      .toBe("");
    await userEvent.click(btn(dlg, closeLabel));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(forms()).toHaveLength(0);
  });

  it("ESC 与遮罩同样关闭并重置草稿", async () => {
    await loaded();
    await userEvent.click(screen.getByRole("button", { name: at.formNew }));
    let dlg = await screen.findByRole("dialog", { name: at.formNew });
    const name = within(dlg).getByLabelText(at.fName);
    await userEvent.type(name, "临时草稿");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(forms()).toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: at.formNew }));
    dlg = await screen.findByRole("dialog", { name: at.formNew });
    expect((within(dlg).getByLabelText(at.fName) as HTMLInputElement).value)
      .toBe("");
    await userEvent.type(within(dlg).getByLabelText(at.fName), "又一份草稿");
    fireEvent.click(dlg.parentElement as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(forms()).toHaveLength(0);
  });

  it("编辑回填原值，保存 PUT 成功后收起并刷新", async () => {
    await loaded();
    const table = screen.getByText(initialItem.name).closest("table");
    if (!table) throw new Error("props table missing");
    await userEvent.click(within(table).getByRole("button", { name: at.edit }));
    const title = at.formEdit.replace("{id}", "7");
    const dlg = await screen.findByRole("dialog", { name: title });
    expect((within(dlg).getByLabelText(at.fName) as HTMLInputElement).value)
      .toBe(initialItem.name);
    expect(within(dlg).getByDisplayValue('{"title":"旧头衔"}'))
      .toBeInTheDocument();
    const name = within(dlg).getByLabelText(at.fName);
    await userEvent.clear(name);
    await userEvent.type(name, "改名道具");
    const getItem = (c: Call) =>
      c.method === "GET" && c.url.endsWith("/admin/shop-items");
    const before = calls.filter(getItem).length;
    await userEvent.click(btn(dlg, at.save));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const put = calls.find((c) =>
      c.method === "PUT" && c.url.endsWith("/admin/shop-items/7"),
    );
    expect(put?.body).toEqual({
      name: "改名道具",
      kind: "custom_title",
      price: 100,
      config: { title: "旧头衔" },
      active: true,
      stock_quota: 5,
    });
    await waitFor(() =>
      expect(calls.filter(getItem).length).toBeGreaterThan(before),
    );
    expect(await screen.findByText("改名道具")).toBeInTheDocument();
  });

  it("保存失败提示留在弹窗内可见，草稿保留且可重试", async () => {
    await loaded();
    await userEvent.click(screen.getByRole("button", { name: at.formNew }));
    const dlg = await screen.findByRole("dialog", { name: at.formNew });
    const name = within(dlg).getByLabelText(at.fName);
    await userEvent.type(name, "失败重试道具");
    const cfg = within(dlg).getByLabelText(at.fConfig);
    fireEvent.change(cfg, { target: { value: "{bad" } });
    await userEvent.click(btn(dlg, at.save));
    const jsonErr = await within(dlg).findByRole("alert");
    expect(jsonErr).toHaveTextContent(at.cfgBadJson);
    expect(screen.getByText(at.cfgBadJson)).toBe(jsonErr);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    expect(screen.getByRole("dialog")).toBe(dlg);

    fireEvent.change(cfg, { target: { value: '{"title":"重试"}' } });
    writeError = "后端拒绝保存";
    await userEvent.click(btn(dlg, at.save));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent(
      "后端拒绝保存",
    );
    expect(screen.getByRole("dialog")).toBe(dlg);
    expect((name as HTMLInputElement).value).toBe("失败重试道具");

    writeError = null;
    await userEvent.click(btn(dlg, at.save));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const post = calls.find((c) =>
      c.method === "POST" && c.url.endsWith("/admin/shop-items"),
    );
    expect(post?.body).toMatchObject({
      name: "失败重试道具",
      kind: "custom_title",
      config: { title: "重试" },
    });
    expect(await screen.findByText("失败重试道具")).toBeInTheDocument();
  });

  it("保存中 ESC、遮罩、取消、重开入口都不能关闭或重置；完成才关闭", async () => {
    await loaded();
    const table = screen.getByText(initialItem.name).closest("table");
    if (!table) throw new Error("props table missing");
    await userEvent.click(within(table).getByRole("button", { name: at.edit }));
    const title = at.formEdit.replace("{id}", "7");
    const dlg = await screen.findByRole("dialog", { name: title });
    const name = within(dlg).getByLabelText(at.fName);
    await userEvent.clear(name);
    await userEvent.type(name, "在途草稿");
    holdWrites();
    await userEvent.click(btn(dlg, at.save));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "PUT")).toBe(true),
    );
    expect(btn(dlg, cancel)).toBeDisabled();
    fireEvent.click(btn(dlg, cancel));
    await userEvent.keyboard("{Escape}");
    fireEvent.click(dlg.parentElement as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: at.formNew }));
    fireEvent.click(within(table).getByRole("button", { name: at.edit }));
    expect(screen.getByRole("dialog", { name: title })).toBe(dlg);
    expect(name).toHaveValue("在途草稿");
    resumeWrites();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
