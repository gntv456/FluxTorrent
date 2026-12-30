import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TopicComposer } from "@/components/forum-composer";
import { TorrentInsertRow } from "@/components/forum-torrent-insert";
import { zhCN as dict } from "@/i18n/zh-CN";
import { api } from "@/lib/api-client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(() => { vi.restoreAllMocks(); });

it("无可发帖版块时停止请求，明确显示权限状态并禁止发布", async () => {
  const boards = vi.fn().mockResolvedValueOnce({
    forums: [{ id: 1, name: "公告", can_create: false }],
  }).mockRejectedValue(new Error("unexpected retry"));
  vi.spyOn(api, "get").mockImplementation(async path =>
    path.endsWith("/forums") ? boards() : []);
  render(<TopicComposer autoOpen />);
  expect(await screen.findByText(dict.forums2.noBoard)).toBeVisible();
  expect(boards).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: dict.forums.submitTopic }))
    .toBeDisabled();
});

it("读取版块失败可重试，保留已填写的标题与正文", async () => {
  const boards = vi.fn().mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({
      forums: [{ id: 2, name: "交流", can_create: true }],
    });
  vi.spyOn(api, "get").mockImplementation(async path =>
    path.endsWith("/forums") ? boards() : []);
  render(<TopicComposer autoOpen />);
  const retry = await screen.findByRole("button", { name: dict.common.retry });
  const title = screen.getByRole("textbox", { name: dict.forums.topicTitle });
  const body = screen.getByRole("textbox", { name: dict.forums2.edWrite });
  fireEvent.change(title, { target: { value: "求助" } });
  fireEvent.change(body, { target: { value: "如何辅种？" } });
  fireEvent.click(retry);
  const picker = await screen.findByRole("combobox", {
    name: dict.forums2.pickBoard,
  });
  fireEvent.change(picker, { target: { value: "2" } });
  expect(title).toHaveValue("求助");
  expect(body).toHaveValue("如何辅种？");
  expect(screen.getByRole("button", { name: dict.forums.submitTopic }))
    .toBeEnabled();
  expect(boards).toHaveBeenCalledTimes(2);
});

it("引用种子回车只选当前候选，改关键词后不能误插旧结果或提交帖子", async () => {
  vi.spyOn(api, "get").mockResolvedValue({
    items: [{ id: 42, name: "星际穿越", seeders: 3 }],
  });
  const insert = vi.fn();
  render(<TorrentInsertRow onInsert={insert} />);
  const input = screen.getByRole("combobox");
  fireEvent.change(input, { target: { value: "星际" } });
  const option = await screen.findByRole("option");
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(input).toHaveAttribute("aria-activedescendant", option.id);
  fireEvent.change(input, { target: { value: "另一部" } });
  expect(screen.queryByRole("option")).toBeNull();
  expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(false);
  expect(insert).not.toHaveBeenCalled();
});
