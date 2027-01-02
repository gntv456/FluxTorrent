import { cleanup, fireEvent, render, screen, waitFor }
  from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminAiPanel } from
  "@/app/(main)/admin/_parts/admin-ai-panel";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

const { post, get } = vi.hoisted(() => ({
  post: vi.fn(),
  get: vi.fn(),
}));
vi.mock("@/lib/api-client", async (actual) => ({
  ...await actual<typeof import("@/lib/api-client")>(),
  api: { post, get },
}));

function renderPanel() {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <AdminAiPanel />
    </LocaleProvider>,
  );
}

const t = zhCN.adminAi;
const g = t.agent;

beforeEach(() => {
  post.mockReset();
  get.mockReset();
  get.mockResolvedValue({
    policy: {
      enabled: true,
      auto: false,
      max_actions: 5,
      scopes: { review: true, trumps: false, tickets: false, cheat: false },
    },
    runs: [],
  });
});
afterEach(cleanup);

describe("AdminAiPanel", () => {
  it("审种任务：下拉选种子 ID，带 id 发请求并渲染结果", async () => {
    post.mockResolvedValueOnce({
      task: "torrent", route: "openai/gpt-4o-mini", ms: 120,
      text: "审核提示：简介完整。",
    });
    renderPanel();
    fireEvent.change(screen.getByRole("combobox", { name: t.taskLabel }), {
      target: { value: "torrent" },
    });
    fireEvent.change(screen.getByRole("spinbutton"), {
      target: { value: "42" },
    });
    fireEvent.click(screen.getByRole("button", { name: t.run }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith("/api/v1/admin/ai/run", {
      task: "torrent", id: 42, input: undefined,
    });
    expect(await screen.findByText(/审核提示/)).toBeTruthy();
  });

  it("空要点本地拦截不触接口，顶部配置链接直达分区", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: t.run }));
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(t.needBrief);
    const link = screen.getByRole("link", { name: t.configLink });
    expect(link.getAttribute("href")).toBe("/admin/settings?group=ai");
  });

  it("新增翻译任务：切到翻译带 input 发请求", async () => {
    post.mockResolvedValueOnce({
      task: "translate", route: "m", ms: 10, text: "Hello",
    });
    renderPanel();
    fireEvent.change(screen.getByRole("combobox", { name: t.taskLabel }), {
      target: { value: "translate" },
    });
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "周六双倍" },
    });
    fireEvent.click(screen.getByRole("button", { name: t.run }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/v1/admin/ai/run", {
        task: "translate", id: undefined, input: "周六双倍",
      }));
  });

  it("代管：先出提案预览，勾选确认后走确认执行口（不在预览时执行）", async () => {
    post
      .mockResolvedValueOnce({
        mode: "preview",
        summary: "建议通过 1 条",
        plan: [
          {
            proposed: { action: "approve_torrent", id: 7 },
            eligible: true,
            why: "符合",
          },
          {
            proposed: { action: "approve_torrent", id: 999 },
            eligible: false,
            why: "幻觉拦截",
          },
        ],
        results: [],
      })
      .mockResolvedValueOnce({
        mode: "confirm",
        summary: "完成",
        results: [
          { action: "approve_torrent", id: 7, ok: true, msg: "已通过" },
        ],
        run_id: 1,
      });
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: t.tabAgent }));
    await waitFor(() => expect(get).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: g.previewBtn }));
    await screen.findByText("#7");
    // 预览阶段只调 /agent（execute:false），还没执行
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenLastCalledWith("/api/v1/admin/ai/agent", {
      task: "review", execute: false,
    });
    fireEvent.click(screen.getByRole("button", { name: /执行选中提案/ }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post).toHaveBeenLastCalledWith("/api/v1/admin/ai/agent/execute", {
      task: "review", actions: [{ action: "approve_torrent", id: 7 }],
    });
    expect(await screen.findByText(/已通过/)).toBeTruthy();
  });
});
