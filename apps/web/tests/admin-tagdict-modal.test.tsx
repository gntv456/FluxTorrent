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
import { AdminTagDict } from "@/components/admin-tagdict";
import type { ModeRow, TagRow } from "@/components/admin-tagdict-shared";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

const t = zhCN.adminTagdict;
const editTitle = zhCN.adminTagdict.formEdit.replace("{id}", "3");
const modes: ModeRow[] = [{ id: 5, name: "电影" }];
const baseRow: TagRow = {
  id: 3,
  name: "高清",
  kind: "plain",
  scope: "torrent",
  bg_color: "#ff0000",
  color: "#ffffff",
  font_size: "12px",
  margin: "0 4px 0 0",
  padding: "1px 4px",
  border_radius: "2px",
  sort: 1,
  enabled: true,
  mode_id: null,
  tag_group: "attribute",
  scope_layer: "pack",
  torrent_usage: 2,
  forum_usage: 0,
};
let row: TagRow;
let failSave = false;
let pendingPut: Promise<Response> | null = null;
const called: { url: string; method: string; body?: unknown }[] = [];

function jsonReply(data: unknown, code = 0, message = "ok") {
  return new Response(JSON.stringify({ code, data, message }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function wrap() {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <AdminTagDict />
    </LocaleProvider>,
  );
}

beforeEach(() => {
  row = { ...baseRow };
  failSave = false;
  pendingPut = null;
  called.length = 0;
  document.cookie = "flux_csrf=test; path=/";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      called.push({ url, method, body });
      const reply = (data: unknown, code = 0, message = "ok") =>
        new Response(JSON.stringify({ code, data, message }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      if (method === "GET" && url.endsWith("/admin/tags-dict")) {
        return reply([row]);
      }
      if (method === "GET" && url.endsWith("/admin/section-modes")) {
        return reply(modes);
      }
      if (method === "PUT" && url.includes("/admin/tags-dict/3")) {
        if (pendingPut) return pendingPut;
        if (failSave) return reply(null, 409, "名称重复");
        row = { ...row, ...(body as Partial<TagRow>) };
        return reply({ ok: true });
      }
      return reply({ ok: true });
    }),
  );
});

describe("标签字典管理：表单收进弹窗", () => {
  it("初始只显示列表与新建按钮，不渲染表单面板", async () => {
    wrap();
    await screen.findByText("高清");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(t.fBgColor)).toBeNull();
    expect(screen.queryByRole("button", { name: t.save })).toBeNull();
    expect(
      screen.getByRole("button", { name: t.formNew }),
    ).toBeInTheDocument();
  });

  it("点新建开弹窗，取消关闭并重置草稿", async () => {
    wrap();
    await screen.findByText("高清");
    await userEvent.click(
      screen.getByRole("button", { name: t.formNew }),
    );
    let dlg = await screen.findByRole("dialog", { name: t.formNew });
    expect(within(dlg).getByText(t.fBgColor)).toBeInTheDocument();
    const nameInput = within(dlg).getByLabelText(t.fName);
    await userEvent.type(nameInput, "草稿");
    expect(nameInput).toHaveValue("草稿");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.cancel }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(
      screen.getByRole("button", { name: t.formNew }),
    );
    dlg = await screen.findByRole("dialog", { name: t.formNew });
    expect(within(dlg).getByLabelText(t.fName)).toHaveValue("");
  });

  it("ESC、右上角关闭、遮罩关闭都清空草稿", async () => {
    wrap();
    await screen.findByText("高清");
    const newBtn = screen.getByRole("button", { name: t.formNew });
    await userEvent.click(newBtn);
    let dlg = await screen.findByRole("dialog", { name: t.formNew });
    await userEvent.type(
      within(dlg).getByLabelText(t.fName),
      "ESC草稿",
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(newBtn);
    dlg = await screen.findByRole("dialog", { name: t.formNew });
    expect(within(dlg).getByLabelText(t.fName)).toHaveValue("");
    await userEvent.type(
      within(dlg).getByLabelText(t.fName),
      "关闭草稿",
    );
    await userEvent.click(
      within(dlg).getByRole("button", { name: zhCN.review.ariaClose }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(newBtn);
    dlg = await screen.findByRole("dialog", { name: t.formNew });
    expect(within(dlg).getByLabelText(t.fName)).toHaveValue("");
    await userEvent.type(
      within(dlg).getByLabelText(t.fName),
      "遮罩草稿",
    );
    await userEvent.click(dlg.parentElement as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(newBtn);
    dlg = await screen.findByRole("dialog", { name: t.formNew });
    expect(within(dlg).getByLabelText(t.fName)).toHaveValue("");
  });

  it("编辑回填原值，保存成功：PUT 原字段、收起并刷新列表", async () => {
    wrap();
    await screen.findByText("高清");
    await userEvent.click(screen.getByRole("button", { name: t.edit }));
    const dlg = await screen.findByRole("dialog", { name: editTitle });
    const nameInput = within(dlg).getByLabelText(t.fName);
    expect(nameInput).toHaveValue("高清");
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "超清");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.save }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      called.some(
        (c) =>
          c.method === "PUT" &&
          c.url.endsWith("/api/v1/admin/tags-dict/3") &&
          (c.body as Partial<TagRow>).name === "超清",
      ),
    ).toBe(true);
    await waitFor(() =>
      expect(screen.getByText("超清")).toBeInTheDocument(),
    );
    const loads = called.filter(
      (c) =>
        c.method === "GET" &&
        c.url.endsWith("/api/v1/admin/tags-dict"),
    );
    expect(loads.length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("高清")).toBeNull();
  });

  it("保存失败：提示显示在弹窗内且弹窗保持打开", async () => {
    failSave = true;
    wrap();
    await screen.findByText("高清");
    await userEvent.click(screen.getByRole("button", { name: t.edit }));
    const dlg = await screen.findByRole("dialog", { name: editTitle });
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.save }),
    );
    const err = await within(dlg).findByRole("alert");
    expect(err).toHaveTextContent("名称重复");
    expect(err).toBeVisible();
    expect(dlg).toBeInTheDocument();
    expect(within(dlg).getByLabelText(t.fName)).toHaveValue("高清");
  });

  it("pending：不能关闭/重开，失败后弹窗仍在，重试成功才关", async () => {
    wrap();
    await screen.findByText("高清");
    await userEvent.click(screen.getByRole("button", { name: t.edit }));
    const dlg = await screen.findByRole("dialog", { name: editTitle });
    const nameInput = within(dlg).getByLabelText(t.fName);
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "超清");
    let release!: (r: Response) => void;
    pendingPut = new Promise<Response>((r) => { release = r; });
    const saveBtn = within(dlg).getByRole("button", { name: t.save });
    await userEvent.click(saveBtn);
    expect(
      within(dlg).getByRole("button", { name: t.cancel }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: t.formNew }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: t.edit }),
    ).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(dlg.parentElement as HTMLElement);
    await waitFor(() => expect(screen.getByRole("dialog")).toBe(dlg));
    expect(nameInput).toHaveValue("超清");
    release(jsonReply(null, 409, "名称重复"));
    expect(await within(dlg).findByRole("alert"))
      .toHaveTextContent("名称重复");
    expect(screen.getByRole("dialog", { name: editTitle })).toBe(dlg);
    expect(nameInput).toHaveValue("超清");
    expect(
      screen.getByRole("button", { name: t.formNew }),
    ).toBeEnabled();
    pendingPut = new Promise<Response>((r) => { release = r; });
    await userEvent.click(saveBtn);
    expect(screen.getByRole("dialog", { name: editTitle })).toBe(dlg);
    row = { ...row, name: "超清" };
    release(jsonReply({ ok: true }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("超清")).toBeInTheDocument();
  });
});
