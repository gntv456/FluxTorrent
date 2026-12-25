import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminArcadeItems } from "@/components/admin-arcade-items";
import { zhCN } from "@/i18n/zh-CN";
import { en } from "@/i18n/en";
import { ja } from "@/i18n/ja";

const jaDict = { ...zhCN, ...ja } as typeof zhCN;
let activeDict: typeof zhCN = zhCN;
let activeLocale = "zh-CN";
vi.mock("@/i18n/client", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/i18n/client")>();
  return {
    ...actual,
    useI18n: () => ({
      dict: activeDict,
      locale: activeLocale,
      currency: "魔力",
    }),
  };
});

const t = zhCN.adminArcade.items;
const cancel = zhCN.common.cancel;
const FAIL = "EV 1.200 >= 1：不允许保存";

const baseItem = {
  key: "gift_box",
  name: "测试奖品",
  kind: "cosmetic",
  anchor: 120,
  anchor_src: "declared",
  unlimited: true,
  stock: 0,
  per_user: 3,
  icon: "🎁",
  enabled: true,
  use_kind: "collect",
  use_ref: "",
};

let items: Record<string, unknown>[];
let calls: { url: string; method: string; body?: unknown }[];
let failPost: string | null;
let pendingPost: Promise<Response> | null;
let networkError = false;

function ok(data: unknown) {
  return new Response(
    JSON.stringify({ code: 0, data, message: "ok" }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

function error(message: string) {
  return new Response(
    JSON.stringify({ code: 4000, data: null, message }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

beforeEach(() => {
  document.cookie = "flux_csrf=test; path=/";
  items = [{ ...baseItem }];
  calls = [];
  failPost = null;
  pendingPost = null;
  networkError = false;
  activeDict = zhCN;
  activeLocale = "zh-CN";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : null;
      calls.push({ url, method, body });
      if (method === "GET") return ok({ items });
      if (networkError) throw new TypeError("network down");
      if (failPost) return error(failPost);
      if (pendingPost) return pendingPost;
      items = [...items, { ...body }];
      return ok({ ok: true });
    }),
  );
});

describe("物品目录：新建奖品表单收进弹窗", () => {
  it("初始只留新建按钮，不展开表单字段", async () => {
    render(<AdminArcadeItems />);
    expect(await screen.findByDisplayValue("测试奖品"))
      .toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByPlaceholderText("key")).toBeNull();
    expect(
      screen.getByRole("button", { name: t.newTitle }),
    ).toBeInTheDocument();
  });

  it("取消与 ESC 关闭弹窗并重置草稿", async () => {
    render(<AdminArcadeItems />);
    await screen.findByDisplayValue("测试奖品");
    const trigger = screen.getByRole("button", { name: t.newTitle });
    await userEvent.click(trigger);
    const dlg = await screen.findByRole("dialog", { name: t.newTitle });
    const key = within(dlg).getByPlaceholderText("key");
    await userEvent.type(key, "temp");
    expect(key).toHaveValue("temp");
    await userEvent.click(
      within(dlg).getByRole("button", { name: cancel }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).toBeNull(),
    );
    await userEvent.click(trigger);
    const dlg2 = await screen.findByRole("dialog", {
      name: t.newTitle,
    });
    const key2 = within(dlg2).getByPlaceholderText("key");
    expect(key2).toHaveValue("");
    await userEvent.type(key2, "esc");
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).toBeNull(),
    );
    await userEvent.click(trigger);
    const dlg3 = await screen.findByRole("dialog", {
      name: t.newTitle,
    });
    expect(within(dlg3).getByPlaceholderText("key")).toHaveValue("");
  });

  it("保存成功关闭弹窗、刷新列表并回显新建行", async () => {
    render(<AdminArcadeItems />);
    await screen.findByDisplayValue("测试奖品");
    await userEvent.click(
      screen.getByRole("button", { name: t.newTitle }),
    );
    const dlg = await screen.findByRole("dialog", { name: t.newTitle });
    await userEvent.type(
      within(dlg).getByPlaceholderText("key"),
      "new_key",
    );
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.create }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).toBeNull(),
    );
    const post = calls.find((c) => c.method === "POST");
    expect(post?.url).toBe("/api/v1/admin/arcade/items");
    expect(post?.body).toMatchObject({
      key: "new_key",
      icon: "🎁",
      anchor_src: "n/a",
      enabled: true,
    });
    await waitFor(() =>
      expect(calls.filter((c) => c.method === "GET")).toHaveLength(2),
    );
    expect(await screen.findByText("new_key")).toBeInTheDocument();
    expect(
      screen.getByText(t.created.replace("{k}", "new_key")),
    ).toBeInTheDocument();
  });

  it("保存失败在弹窗内显示后端原因并保留草稿", async () => {
    failPost = FAIL;
    render(<AdminArcadeItems />);
    await screen.findByDisplayValue("测试奖品");
    await userEvent.click(
      screen.getByRole("button", { name: t.newTitle }),
    );
    const dlg = await screen.findByRole("dialog", { name: t.newTitle });
    await userEvent.type(within(dlg).getByPlaceholderText("key"), "dup");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.create }),
    );
    expect(await within(dlg).findByRole("alert")).toHaveTextContent(FAIL);
    expect(screen.getByRole("dialog", { name: t.newTitle })).toBe(dlg);
    expect(within(dlg).getByPlaceholderText("key")).toHaveValue("dup");
    expect(calls.filter((c) => c.method === "GET")).toHaveLength(1);
  });

  it("pending 时不能 ESC/遮罩/取消，草稿保留，失败才出 alert", async () => {
    render(<AdminArcadeItems />);
    await screen.findByDisplayValue("测试奖品");
    const trigger = screen.getByRole("button", { name: t.newTitle });
    await userEvent.click(trigger);
    const dlg = await screen.findByRole("dialog", { name: t.newTitle });
    const key = within(dlg).getByPlaceholderText("key");
    await userEvent.type(key, "pending_key");
    let release!: (r: Response) => void;
    pendingPost = new Promise<Response>((r) => { release = r; });
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.create }),
    );
    expect(
      within(dlg).getByRole("button", { name: cancel }),
    ).toBeDisabled();
    expect(trigger).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("presentation"));
    await waitFor(() => expect(screen.getByRole("dialog")).toBe(dlg));
    expect(key).toHaveValue("pending_key");
    expect(trigger).toBeDisabled();
    release(error(FAIL));
    expect(await within(dlg).findByRole("alert"))
      .toHaveTextContent(FAIL);
    expect(screen.getByRole("dialog", { name: t.newTitle })).toBe(dlg);
    expect(key).toHaveValue("pending_key");
    expect(trigger).toBeEnabled();
  });

  it("pending 成功：resolve 前不关窗，resolve 后才关", async () => {
    render(<AdminArcadeItems />);
    await screen.findByDisplayValue("测试奖品");
    await userEvent.click(
      screen.getByRole("button", { name: t.newTitle }),
    );
    const dlg = await screen.findByRole("dialog", { name: t.newTitle });
    await userEvent.type(
      within(dlg).getByPlaceholderText("key"),
      "late_ok",
    );
    let release!: (r: Response) => void;
    pendingPost = new Promise<Response>((r) => { release = r; });
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.create }),
    );
    await waitFor(() =>
      expect(screen.getByRole("dialog", { name: t.newTitle })).toBe(dlg),
    );
    release(ok({ ok: true }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).toBeNull(),
    );
    expect(
      screen.getByText(t.created.replace("{k}", "late_ok")),
    ).toBeInTheDocument();
  });

  it("英文网络失败显示告警色，不再因 Save failed 命中 Sav 前缀而变绿", async () => {
    activeDict = en;
    activeLocale = "en";
    render(<AdminArcadeItems />);
    await screen.findByDisplayValue("测试奖品");
    networkError = true;
    await userEvent.click(
      screen.getByRole("button", { name: en.adminArcade.items.save }),
    );
    const msg = await screen.findByText(en.adminArcade.items.saveFail);
    expect(msg.className).toContain("bg-sun-soft");
    expect(msg.className).not.toContain("bg-mint-soft");
  });

  it("日文新建成功显示成功色，不再因 {k} 前缀判定失败", async () => {
    activeDict = jaDict;
    activeLocale = "ja";
    render(<AdminArcadeItems />);
    await screen.findByDisplayValue("测试奖品");
    await userEvent.click(
      screen.getByRole("button", { name: jaDict.adminArcade.items.newTitle }),
    );
    const dlg = await screen.findByRole("dialog", {
      name: jaDict.adminArcade.items.newTitle,
    });
    await userEvent.type(within(dlg).getByPlaceholderText("key"), "jp_ok");
    await userEvent.click(
      within(dlg).getByRole("button", {
        name: jaDict.adminArcade.items.create,
      }),
    );
    const msg = await screen.findByText(
      jaDict.adminArcade.items.created.replace("{k}", "jp_ok"),
    );
    expect(msg.className).toContain("bg-mint-soft");
    expect(msg.className).not.toContain("bg-sun-soft");
  });
});
