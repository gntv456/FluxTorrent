import { cleanup, fireEvent, render, screen, waitFor }
  from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminAiPanel } from
  "@/app/(main)/admin/_parts/admin-ai-panel";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

/** AI 助手面板冒烟（2027-01-01 路 B）：mock api.post，钉三件事——
 *  ① 请求体按任务带对字段（torrent 带 id、draft 带 input）；
 *  ② 本地校验（空要点/空 ID）不触接口；
 *  ③ 结果与元信息渲染，复制按钮出现。 */

const { post } = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api-client", async (actual) => ({
  ...await actual<typeof import("@/lib/api-client")>(),
  api: { post },
}));

function renderPanel() {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <AdminAiPanel />
    </LocaleProvider>,
  );
}

const t = zhCN.adminAi;
const taskBtn = (name: string) =>
  screen.getByRole("button", { name, pressed: undefined });

beforeEach(() => {
  post.mockReset();
  post.mockResolvedValue({
    task: "torrent", route: "openai/gpt-4o-mini", ms: 120,
    text: "审核提示：简介完整。",
  });
});
afterEach(cleanup);

describe("AdminAiPanel", () => {
  it("审种任务：带 id 发请求，结果与元信息渲染", async () => {
    renderPanel();
    fireEvent.click(taskBtn(t.taskTorrent));
    fireEvent.change(screen.getByRole("spinbutton"), {
      target: { value: "42" },
    });
    fireEvent.click(screen.getByRole("button", { name: t.run }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith("/api/v1/admin/ai/run", {
      task: "torrent", id: 42, input: undefined,
    });
    expect(await screen.findByText(/审核提示/)).toBeTruthy();
    expect(screen.getByText(/openai\/gpt-4o-mini/)).toBeTruthy();
    expect(screen.getByRole("button", { name: t.copy })).toBeTruthy();
  });

  it("空要点本地拦截：不触接口，显示提示", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: t.run }));
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(t.needBrief);
  });

  it("顶部提供直达「站点设定 → AI 助手」的配置链接", () => {
    renderPanel();
    const link = screen.getByRole("link", { name: t.configLink });
    expect(link.getAttribute("href")).toBe("/admin/settings?group=ai");
  });

  it("群发文案任务：带 input 发请求", async () => {
    renderPanel();
    fireEvent.click(taskBtn(t.taskDraft));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "周六双倍上传活动" },
    });
    fireEvent.click(screen.getByRole("button", { name: t.run }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith("/api/v1/admin/ai/run", {
      task: "draft", id: undefined, input: "周六双倍上传活动",
    });
  });
});
