import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import DressupPage from "@/app/(main)/dressup/_inner";
import { api } from "@/lib/api-client";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

it("装扮中心能展示独立头像框槽，并摘下已购框", async () => {
  const read = vi.spyOn(api, "get").mockImplementation(async (path) => (
    path === "/api/v1/dressup/list" ? [{
      item_id: 15,
      name: "彩虹描边",
      kind: "avatar_frame",
      slot: "avatar_frame",
      price: 10000,
      owned: true,
      wearing: true,
      config: { frame_id: 3 },
    }] : []
  ) as never);
  const wear = vi.spyOn(api, "post").mockResolvedValue({} as never);
  try {
    render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        <DressupPage />
      </LocaleProvider>,
    );
    const row = (await screen.findByText("彩虹描边")).closest("li")!;
    fireEvent.click(within(row).getByRole("button", {
      name: zhCN.dressup.unwear,
    }));
    expect(wear).toHaveBeenCalledWith("/api/v1/dressup/wear", {
      item_id: 15, wear: false,
    });
  } finally {
    read.mockRestore();
    wear.mockRestore();
  }
});
