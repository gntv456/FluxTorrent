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
import { AdminMedals } from "@/components/admin-medals";
import { CUSTOM_RARITY } from "@/components/admin-medals-rarity";
import type { MedalRow } from "@/components/admin-medals-shared";
import type { MedalRarity } from "@/lib/medal-rarity";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

const t = zhCN.adminMedals;
const editTitle = zhCN.adminMedals.formEdit.replace("{id}", "7");
const rarities: MedalRarity[] = [
  { value: "legendary", label: "传说", tone: "gold", sort: 10, used: 1 },
];
const baseRow: MedalRow = {
  id: 7,
  name: "星辉勋章",
  description: "活动限定",
  price: 1200,
  rarity: "legendary",
  limited: false,
  get_type: 2,
  duration_days: 30,
  bonus_addition_factor: 15,
  category_id: 0,
  asset_ref: null,
  gift_fee_bp: null,
  held_count: 3,
};
let row: MedalRow;
let failSave = false;
let pendingPut: Promise<Response> | null = null;
let pendingUpload: Promise<Response> | null = null;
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
      <AdminMedals />
    </LocaleProvider>,
  );
}
function editButton() {
  const tr = screen.getByText("星辉勋章").closest("tr") as HTMLElement;
  return within(tr).getByRole("button", { name: t.edit });
}

beforeEach(() => {
  row = { ...baseRow };
  failSave = false;
  pendingPut = null;
  pendingUpload = null;
  called.length = 0;
  document.cookie = "flux_csrf=test; path=/";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      called.push({ url, method, body });
      const reply = (data: unknown, code = 0, message = "ok") =>
        new Response(JSON.stringify({ code, data, message }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      if (method === "GET" && url.endsWith("/admin/medals")) {
        return reply([row]);
      }
      if (url.endsWith("/admin/medal-rarities")) return reply(rarities);
      if (url.includes("/admin/user-medals")) return reply([]);
      if (url.endsWith("/api/v1/attachments")) {
        if (pendingUpload) return pendingUpload;
        return reply({ url: "https://cdn.example/instant.png" });
      }
      if (method === "PUT" && url.includes("/admin/medals/7")) {
        if (pendingPut) return pendingPut;
        if (failSave) return reply(null, 409, "名称重复");
        row = { ...row, ...(body as Partial<MedalRow>) };
        return reply({ ok: true });
      }
      return reply({ ok: true });
    }),
  );
});

describe("勋章管理：表单收进弹窗", () => {
  it("初始只显示列表与新建按钮，不渲染表单面板", async () => {
    wrap();
    await screen.findByText("星辉勋章");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(t.fGiftFee)).toBeNull();
    expect(screen.queryByRole("button", { name: t.save })).toBeNull();
    expect(
      screen.getByRole("button", { name: t.formNew }),
    ).toBeInTheDocument();
  });

  it("点新建开弹窗，取消关闭并重置草稿", async () => {
    wrap();
    await screen.findByText("星辉勋章");
    await userEvent.click(
      screen.getByRole("button", { name: t.formNew }),
    );
    let dlg = await screen.findByRole("dialog", { name: t.formNew });
    expect(within(dlg).getByText(t.fName)).toBeInTheDocument();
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
    await screen.findByText("星辉勋章");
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

  it("编辑回填原值，自定义稀有度在关闭后重置", async () => {
    wrap();
    await screen.findByText("星辉勋章");
    await userEvent.click(editButton());
    let dlg = await screen.findByRole("dialog", { name: editTitle });
    expect(within(dlg).getByLabelText(t.fName)).toHaveValue("星辉勋章");
    const rarity = within(dlg).getByLabelText(t.fRarity);
    await userEvent.selectOptions(rarity, CUSTOM_RARITY);
    const custom = within(dlg).getByLabelText(t.fRarityCustom);
    await userEvent.type(custom, "mythic");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.cancel }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(editButton());
    dlg = await screen.findByRole("dialog", { name: editTitle });
    expect(within(dlg).queryByLabelText(t.fRarityCustom)).toBeNull();
    expect(within(dlg).getByLabelText(t.fRarity)).toHaveValue("legendary");
  });

  it("编辑保存成功：PUT 原字段、收起弹窗并刷新列表", async () => {
    wrap();
    await screen.findByText("星辉勋章");
    await userEvent.click(editButton());
    const dlg = await screen.findByRole("dialog", { name: editTitle });
    const nameInput = within(dlg).getByLabelText(t.fName);
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "新星辉");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.save }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      called.some(
        (c) =>
          c.method === "PUT" &&
          c.url.endsWith("/api/v1/admin/medals/7") &&
          (c.body as Partial<MedalRow>).name === "新星辉",
      ),
    ).toBe(true);
    await waitFor(() =>
      expect(screen.getByText("新星辉")).toBeInTheDocument(),
    );
    const loads = called.filter(
      (c) =>
        c.method === "GET" &&
        c.url.endsWith("/api/v1/admin/medals"),
    );
    expect(loads.length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("星辉勋章")).toBeNull();
  });

  it("保存失败：提示显示在弹窗内且弹窗保持打开", async () => {
    failSave = true;
    wrap();
    await screen.findByText("星辉勋章");
    await userEvent.click(editButton());
    const dlg = await screen.findByRole("dialog", { name: editTitle });
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.save }),
    );
    const err = await within(dlg).findByRole("alert");
    expect(err).toHaveTextContent("名称重复");
    expect(err).toBeVisible();
    expect(dlg).toBeInTheDocument();
    expect(within(dlg).getByLabelText(t.fName)).toHaveValue("星辉勋章");
  });

  it("pending：不能关闭/重开，失败后弹窗仍在，重试成功才关", async () => {
    wrap();
    await screen.findByText("星辉勋章");
    await userEvent.click(editButton());
    const dlg = await screen.findByRole("dialog", { name: editTitle });
    const nameInput = within(dlg).getByLabelText(t.fName);
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "新名字");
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
    expect(editButton()).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(dlg.parentElement as HTMLElement);
    await waitFor(() => expect(screen.getByRole("dialog")).toBe(dlg));
    expect(nameInput).toHaveValue("新名字");
    release(jsonReply(null, 409, "名称重复"));
    expect(await within(dlg).findByRole("alert"))
      .toHaveTextContent("名称重复");
    expect(screen.getByRole("dialog", { name: editTitle })).toBe(dlg);
    expect(nameInput).toHaveValue("新名字");
    expect(
      screen.getByRole("button", { name: t.formNew }),
    ).toBeEnabled();
    pendingPut = new Promise<Response>((r) => { release = r; });
    await userEvent.click(saveBtn);
    expect(screen.getByRole("dialog", { name: editTitle })).toBe(dlg);
    row = { ...row, name: "新名字" };
    release(jsonReply({ ok: true }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("新名字")).toBeInTheDocument();
  });

});
