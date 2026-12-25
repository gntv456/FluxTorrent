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
import { AdminTasks } from "@/components/admin-tasks";
import type { TaskRow } from "@/components/admin-tasks-shared";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

const t = zhCN.adminTasks;
const editTitle = t.formTitleEdit.replace("{id}", "7");
const row: TaskRow = {
  id: 7,
  name: "周年考核",
  metric: { upload_delta: 2 * 1024 ** 3 },
  starts_at: "2026-12-01T00:00:00Z",
  ends_at: "2026-12-31T00:00:00Z",
  target_class: 3,
  reward: 100,
  penalty: 20,
  claim_limit: 5,
  kind: "periodic",
  auto_assign: true,
  period: "weekly",
  duration_days: 14,
  subtitle: "副标题",
  tier: "total",
  fee: 30,
  quota_total: 50,
  sort: 2,
  fail_penalty: [{ kind: "mute" }],
};
const calls: { url: string; method: string }[] = [];
let failSave = false;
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

function reply(data: unknown, code = 0, message = "ok") {
  return new Response(JSON.stringify({ code, data, message }), {
    status: code === 0 ? 200 : 400,
    headers: { "Content-Type": "application/json" },
  });
}

function wrap() {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <AdminTasks />
    </LocaleProvider>,
  );
}

beforeEach(() => {
  calls.length = 0;
  failSave = false;
  gate = null;
  openGate = () => {};
  document.cookie = "flux_csrf=test; path=/";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method });
      if (method !== "GET" && gate) await gate;
      if (url.includes("/api/v1/admin/exam-users")) return reply([]);
      if (method === "GET") return reply([row]);
      if (failSave) return reply(null, 1, "任务名重复");
      return reply({ ok: true });
    }),
  );
});

describe("任务定义：表单收进弹窗", () => {
  it("初始只显示列表与新建按钮，不占一块表单", async () => {
    wrap();
    await screen.findByText(row.name);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(t.fldName)).toBeNull();
    expect(
      screen.getByRole("button", { name: t.formTitleNew }),
    ).toBeInTheDocument();
  });

  it("点新建开弹窗；取消关闭并清空草稿", async () => {
    wrap();
    await screen.findByText(row.name);
    const newBtn = screen.getByRole("button", { name: t.formTitleNew });
    await userEvent.click(newBtn);
    let dlg = await screen.findByRole("dialog", { name: t.formTitleNew });
    expect(within(dlg).getByText(t.fldName)).toBeInTheDocument();
    const nameInput = within(dlg).getByLabelText(t.fldName);
    await userEvent.type(nameInput, "草稿");
    expect(nameInput).toHaveValue("草稿");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.cancelBtn }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(newBtn);
    dlg = await screen.findByRole("dialog", { name: t.formTitleNew });
    expect(within(dlg).getByLabelText(t.fldName)).toHaveValue("");
  });

  it("点编辑带原值进弹窗，保存走 PUT 并关闭刷新", async () => {
    wrap();
    await screen.findByText(row.name);
    const editBtn = screen.getByRole("button", { name: t.editBtn });
    await userEvent.click(editBtn);
    const dlg = await screen.findByRole("dialog", { name: editTitle });
    expect(within(dlg).getByLabelText(t.fldName)).toHaveValue(row.name);
    expect(within(dlg).getByLabelText(t.fldKind)).toHaveValue(row.kind);
    expect(within(dlg).getByLabelText(t.fldSubtitle)).toHaveValue(
      row.subtitle,
    );
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.saveBtn }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.url).toBe("/api/v1/admin/tasks/7");
    expect(await screen.findByText(t.saved)).toBeInTheDocument();
    const taskGets = calls.filter(
      (c) => c.method === "GET" && c.url === "/api/v1/admin/tasks",
    );
    expect(taskGets.length).toBeGreaterThanOrEqual(2);
    // 保存成功关闭时按钮仍在刷新期 disabled=true；刷新解除后焦点要补还。
    await waitFor(() => expect(editBtn).toHaveFocus(), { timeout: 1000 });
  });

  it("保存失败时提示显示在弹窗内且弹窗不收起", async () => {
    failSave = true;
    wrap();
    await screen.findByText(row.name);
    await userEvent.click(screen.getByRole("button", { name: t.editBtn }));
    const dlg = await screen.findByRole("dialog", { name: editTitle });
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.saveBtn }),
    );
    const alert = await within(dlg).findByRole("alert");
    expect(alert).toHaveTextContent("任务名重复");
    expect(
      screen.getByRole("dialog", { name: editTitle }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("任务名重复")).toHaveLength(1);
  });

  it("校验失败提示也在弹窗内，不落到遮罩后的页面", async () => {
    wrap();
    await screen.findByText(row.name);
    await userEvent.click(
      screen.getByRole("button", { name: t.formTitleNew }),
    );
    const dlg = await screen.findByRole("dialog", { name: t.formTitleNew });
    await userEvent.type(
      within(dlg).getByLabelText(t.fldName),
      "新任务",
    );
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.saveBtn }),
    );
    expect(await within(dlg).findByRole("alert")).toHaveTextContent(
      t.metricEmpty,
    );
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("ESC 与遮罩关闭都收起弹窗并清空草稿", async () => {
    wrap();
    await screen.findByText(row.name);
    await userEvent.click(screen.getByRole("button", { name: t.editBtn }));
    let dlg = await screen.findByRole("dialog", { name: editTitle });
    await userEvent.type(
      within(dlg).getByLabelText(t.fldName),
      "改到一半",
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await userEvent.click(screen.getByRole("button", { name: t.editBtn }));
    dlg = await screen.findByRole("dialog", { name: editTitle });
    expect(within(dlg).getByLabelText(t.fldName)).toHaveValue(row.name);
    await userEvent.click(dlg.parentElement as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await userEvent.click(
      screen.getByRole("button", { name: t.formTitleNew }),
    );
    dlg = await screen.findByRole("dialog", { name: t.formTitleNew });
    expect(within(dlg).getByLabelText(t.fldName)).toHaveValue("");
  });

  it("保存中 ESC、遮罩、取消、重开入口都不能关闭或重置；完成才关闭", async () => {
    wrap();
    await screen.findByText(row.name);
    const newBtn = screen.getByRole("button", { name: t.formTitleNew });
    await userEvent.click(screen.getByRole("button", { name: t.editBtn }));
    const dlg = await screen.findByRole("dialog", { name: editTitle });
    const name = within(dlg).getByLabelText(t.fldName);
    await userEvent.clear(name);
    await userEvent.type(name, "在途草稿");
    holdWrites();
    await userEvent.click(within(dlg).getByRole("button", { name: t.saveBtn }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "PUT")).toBe(true),
    );
    const cancelBtn = within(dlg).getByRole("button", { name: t.cancelBtn });
    expect(cancelBtn).toBeDisabled();
    fireEvent.click(cancelBtn);
    await userEvent.keyboard("{Escape}");
    fireEvent.click(dlg.parentElement as HTMLElement);
    fireEvent.click(newBtn);
    fireEvent.click(screen.getByRole("button", { name: t.editBtn }));
    expect(screen.getByRole("dialog", { name: editTitle })).toBe(dlg);
    expect(name).toHaveValue("在途草稿");
    resumeWrites();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
