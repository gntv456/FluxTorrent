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
import { AdminFixedLottery } from "@/components/admin-fixed-lottery";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

const t = zhCN.adminLottery;
const row = {
  id: 7,
  code: "LT-7",
  title: "新春抽签",
  status: "draft",
  trigger: "scheduled",
  ticketPrice: 0,
};

type Call = { url: string; method: string; body?: string };
const calls: Call[] = [];
let campaignLoads = 0;
let createFails = false;
let createGate: Promise<void> | null = null;
let publishGate: Promise<void> | null = null;
let publishFails = false;

function reply(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  calls.length = 0;
  campaignLoads = 0;
  createFails = false;
  createGate = null;
  publishGate = null;
  publishFails = false;
  document.cookie = "flux_csrf=test; path=/";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({
        url,
        method,
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      if (method === "POST" && url.endsWith("/publish")) {
        if (publishGate) await publishGate;
        return reply(
          publishFails
            ? {
                code: 1002,
                message: "参数校验失败: 发布被拒绝",
                data: null,
              }
            : { code: 0, message: "ok", data: {} },
        );
      }
      if (method === "POST" && url.endsWith("/lottery/campaigns")) {
        if (createGate) await createGate;
        return reply(
          createFails
            ? {
                code: 1002,
                message: "参数校验失败: 标题不能为空",
                data: null,
              }
            : { code: 0, message: "ok", data: { id: 8 } },
        );
      }
      if (url.includes("/lottery/claims")) {
        return reply({ code: 0, message: "ok", data: { rows: [] } });
      }
      if (url.includes("/lottery/campaigns")) {
        campaignLoads += 1;
        return reply({
          code: 0,
          message: "ok",
          data: { rows: [row] },
        });
      }
      return reply({ code: 0, message: "ok", data: null });
    }),
  );
});

function renderPage() {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <AdminFixedLottery />
    </LocaleProvider>,
  );
}

async function openCreate() {
  await screen.findByText(row.title);
  await userEvent.click(
    screen.getByRole("button", { name: t.createTitle }),
  );
  return screen.findByRole("dialog", { name: t.createTitle });
}

describe("固定抽签：新建表单收进 Modal", () => {
  it("未点新建时只显示列表与按钮，不渲染表单字段", async () => {
    renderPage();
    expect(await screen.findByText(row.title)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(t.fIntro)).toBeNull();
    expect(
      screen.getByRole("button", { name: t.createTitle }),
    ).toBeInTheDocument();
  });

  it("点新建打开弹窗；取消关闭，重开后草稿已清空", async () => {
    renderPage();
    const dlg = await openCreate();
    expect(within(dlg).getByText(t.fIntro)).toBeInTheDocument();
    await userEvent.type(within(dlg).getByLabelText(t.fTitle), "草稿标题");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.cancel }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const again = await openCreate();
    expect(within(again).getByLabelText(t.fTitle)).toHaveValue("");
  });

  it("创建成功提交原字段、关闭弹窗并刷新列表", async () => {
    renderPage();
    const dlg = await openCreate();
    await userEvent.type(within(dlg).getByLabelText(t.fTitle), "周年庆");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.create }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const post = calls.find((c) => c.method === "POST");
    expect(post?.url).toContain("/api/v1/admin/lottery/campaigns");
    expect(JSON.parse(post?.body ?? "{}").title).toBe("周年庆");
    expect(campaignLoads).toBe(2);
    expect(await screen.findByText(t.saved)).toBeInTheDocument();
  });

  it("创建失败时错误显示在弹窗内，弹窗不关闭", async () => {
    createFails = true;
    renderPage();
    const dlg = await openCreate();
    await userEvent.type(within(dlg).getByLabelText(t.fTitle), "失败活动");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.create }),
    );
    const alert = await within(dlg).findByRole("alert");
    expect(alert).toHaveTextContent("标题不能为空");
    expect(
      screen.getByRole("dialog", { name: t.createTitle }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("标题不能为空")).toHaveLength(1);
  });

  it("提交中连点只发一次；ESC/取消/遮罩不关，成功后才关", async () => {
    let release!: () => void;
    createGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    renderPage();
    const dlg = await openCreate();
    await userEvent.type(within(dlg).getByLabelText(t.fTitle), "慢请求");
    const submit = within(dlg).getByRole("button", { name: t.create });
    await userEvent.dblClick(submit);
    const posting = () => calls.filter((c) =>
      c.method === "POST" && c.url.endsWith("/lottery/campaigns")
    );
    await waitFor(() => expect(posting()).toHaveLength(1));
    expect(submit).toBeDisabled();
    const cancel = within(dlg).getByRole("button", { name: t.cancel });
    expect(cancel).toBeDisabled();
    fireEvent.click(cancel);
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(dlg.parentElement!);
    expect(screen.getByRole("dialog", { name: t.createTitle }))
      .toBeInTheDocument();
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(posting()).toHaveLength(1);
  });

  it("列表动作的迟到失败不进入新建弹窗，关闭后才显示", async () => {
    publishFails = true;
    let release!: () => void;
    publishGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    renderPage();
    await screen.findByText(row.title);
    await userEvent.click(
      screen.getByRole("button", { name: t.publish }),
    );
    const dlg = await openCreate();
    release();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(within(dlg).queryByRole("alert")).toBeNull();
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.cancel }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("发布被拒绝")).toBeInTheDocument();
  });

  it("ESC、遮罩与关闭按钮均可收起弹窗", async () => {
    renderPage();
    const first = await openCreate();
    await userEvent.type(within(first).getByLabelText(t.fTitle), "临时草稿");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    let dlg = await openCreate();
    expect(within(dlg).getByLabelText(t.fTitle)).toHaveValue("");
    fireEvent.click(dlg.parentElement!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    dlg = await openCreate();
    await userEvent.click(
      within(dlg).getByRole("button", { name: zhCN.review.ariaClose }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
