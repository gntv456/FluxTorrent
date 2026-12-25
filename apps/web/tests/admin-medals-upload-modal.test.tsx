import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminMedals } from "@/components/admin-medals";
import type { MedalRow } from "@/components/admin-medals-shared";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

const t = zhCN.adminMedals;
const editTitle = t.formEdit.replace("{id}", "7");
const row: MedalRow = {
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
let pendingUpload: Promise<Response> | null = null;
let calls: { url: string; method: string }[] = [];

function reply(data: unknown) {
  return new Response(JSON.stringify({ code: 0, data, message: "ok" }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  pendingUpload = null;
  calls = [];
  document.cookie = "flux_csrf=test; path=/";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method });
      if (url.endsWith("/api/v1/attachments") && pendingUpload) {
        return pendingUpload;
      }
      if (method === "GET" && url.endsWith("/admin/medals")) {
        return reply([row]);
      }
      if (url.includes("/admin/medal-rarities")) return reply([]);
      if (url.includes("/admin/user-medals")) return reply([]);
      if (url.endsWith("/api/v1/attachments")) {
        return reply({ url: "https://cdn.example/instant.png" });
      }
      return reply({ ok: true });
    }),
  );
});

describe("勋章图片上传在途生命周期", () => {
  it("在途禁保存/ESC/遮罩；取消后旧上传不得写新草稿或 flash", async () => {
    render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        <AdminMedals />
      </LocaleProvider>,
    );
    await screen.findByText("星辉勋章");
    const editBtn = within(
      screen.getByText("星辉勋章").closest("tr") as HTMLElement,
    ).getByRole("button", { name: t.edit });
    await userEvent.click(editBtn);
    const dlg = await screen.findByRole("dialog", { name: editTitle });
    let release!: (r: Response) => void;
    pendingUpload = new Promise<Response>((r) => {
      release = r;
    });
    const file = dlg.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    fireEvent.change(file, {
      target: {
        files: [new File(["img"], "a.png", { type: "image/png" })],
      },
    });
    await waitFor(() =>
      expect(calls.some((c) => c.url.endsWith("/api/v1/attachments")))
        .toBe(true),
    );
    expect(
      within(dlg).getByRole("button", { name: t.save }),
    ).toBeDisabled();
    expect(
      within(dlg).getByRole("button", { name: t.uploading }),
    ).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(dlg.parentElement as HTMLElement);
    expect(screen.getByRole("dialog", { name: editTitle })).toBe(dlg);

    // 显式取消中止并作废本次上传会话；随后才可进入另一条草稿。
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.cancel }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(
      screen.getByRole("button", { name: t.formNew }),
    );
    const dlgB = await screen.findByRole("dialog", { name: t.formNew });
    const assetB = within(dlgB).getByLabelText(
      t.fAsset,
    ) as HTMLInputElement;
    await userEvent.type(assetB, "https://cdn.example/b.png");
    await act(async () => {
      release(reply({ url: "https://cdn.example/stale-a.png" }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(assetB).toHaveValue("https://cdn.example/b.png");
    expect(screen.queryByText(t.uploadOk)).toBeNull();
  });
});
