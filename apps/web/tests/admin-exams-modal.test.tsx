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
import { AdminExams } from "@/components/admin-exams";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";
import type { JixiaoTypeRow } from "@/components/admin-exams-shared";

const t = zhCN.adminExams;
const rows: JixiaoTypeRow[] = [
  {
    id: 1, name: "保种员", metrics: {}, base_pay: 200000,
    min_requirements: { seed_hours: 100 },
    bonus_rules: { months_per_step: 3, percent_per_step: 10 },
    description: "做种收益", assigned_count: 2,
  },
];
const called: { url: string; method: string }[] = [];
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

function wrap() {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN"><AdminExams /></LocaleProvider>,
  );
}

beforeEach(() => {
  called.length = 0;
  writeError = null;
  gate = null;
  openGate = () => {};
  document.cookie = "flux_csrf=test; path=/";
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    called.push({ url, method });
    if (method !== "GET" && gate) await gate;
    if (method !== "GET" && writeError) {
      return new Response(
        JSON.stringify({ code: 1, data: null, message: writeError }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }
    const data = method === "GET" ? rows : { ok: true };
    return new Response(JSON.stringify({ code: 0, data, message: "ok" }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
    },
  );
  vi.stubGlobal("fetch", fetchMock);
});

describe("考核岗位配置：表单收进弹窗", () => {
  it("初始只显示列表与新建按钮，不占一块表单", async () => {
    wrap();
    await screen.findByText("保种员");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(t.fldName)).toBeNull();
    expect(screen.getByRole("button", { name: t.formTitleNew }))
      .toBeInTheDocument();
  });

  it("点新建按钮开弹窗，取消后关闭", async () => {
    wrap();
    await screen.findByText("保种员");
    await userEvent.click(
      screen.getByRole("button", { name: t.formTitleNew }),
    );
    const dlg = await screen.findByRole("dialog", { name: t.formTitleNew });
    expect(within(dlg).getByText(t.fldName)).toBeInTheDocument();
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.cancelBtn }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("点编辑按钮带原值进弹窗，保存走 PUT 并收起", async () => {
    wrap();
    await screen.findByText("保种员");
    await userEvent.click(screen.getByRole("button", { name: t.editBtn }));
    const dlg = await screen.findByRole("dialog", {
      name: zhCN.adminExams.formTitleEdit.replace("{id}", "1"),
    });
    expect(within(dlg).getByDisplayValue("保种员")).toBeInTheDocument();
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.saveBtn }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(called.some((c) => c.method === "PUT" &&
      c.url.includes("/admin/jixiao-types/1"))).toBe(true);
  });

  it("保存失败时以 alert 提示并保留弹窗和草稿", async () => {
    writeError = "保存被拒";
    wrap();
    await screen.findByText("保种员");
    await userEvent.click(screen.getByRole("button", { name: t.editBtn }));
    const dlg = await screen.findByRole("dialog", {
      name: zhCN.adminExams.formTitleEdit.replace("{id}", "1"),
    });
    const name = within(dlg).getByLabelText(t.fldName);
    await userEvent.clear(name);
    await userEvent.type(name, "失败草稿");
    await userEvent.click(within(dlg).getByRole("button", { name: t.saveBtn }));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent("保存被拒");
    expect(screen.getByRole("dialog")).toBe(dlg);
    expect(name).toHaveValue("失败草稿");
  });

  it("保存中 ESC、遮罩、取消、重开入口都不能关闭或重置；完成才关闭", async () => {
    wrap();
    await screen.findByText("保种员");
    await userEvent.click(screen.getByRole("button", { name: t.editBtn }));
    const title = zhCN.adminExams.formTitleEdit.replace("{id}", "1");
    const dlg = await screen.findByRole("dialog", { name: title });
    const name = within(dlg).getByLabelText(t.fldName);
    await userEvent.clear(name);
    await userEvent.type(name, "在途草稿");
    holdWrites();
    await userEvent.click(within(dlg).getByRole("button", { name: t.saveBtn }));
    await waitFor(() =>
      expect(called.some((c) => c.method === "PUT")).toBe(true),
    );
    const cancelBtn = within(dlg).getByRole("button", { name: t.cancelBtn });
    expect(cancelBtn).toBeDisabled();
    fireEvent.click(cancelBtn);
    await userEvent.keyboard("{Escape}");
    fireEvent.click(dlg.parentElement as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: t.formTitleNew }));
    fireEvent.click(screen.getByRole("button", { name: t.editBtn }));
    expect(screen.getByRole("dialog", { name: title })).toBe(dlg);
    expect(name).toHaveValue("在途草稿");
    resumeWrites();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
