import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BottomSheet } from "@/components/bottom-sheet";
import { ShoutBox } from "@/components/shout-box";
import { zhCN as dict } from "@/i18n/zh-CN";

const { feed, post, me, perms } = vi.hoisted(() => ({
  feed: vi.fn(), post: vi.fn(), me: vi.fn(), perms: vi.fn(),
}));
vi.mock("@/lib/api-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api-client")>(),
  api: {
    post,
    get: async (path: string) => {
      if (path === "/api/v1/shoutbox") return feed();
      if (path === "/api/v1/me") return me();
      if (path === "/api/v1/me/perms") return perms();
      if (path === "/api/v1/shoutbox/bot") {
        return { commands: [
          { cmd: "/me 动作", desc: "动作" }, { cmd: "/help", desc: "帮助" },
        ] };
      }
      if (path === "/api/v1/shoutbox/bot/exec?cmd=%2Fhelp") {
        return { cmd: "/help", reply: "指令列表" };
      }
      throw new Error(path);
    },
  },
}));

const t = dict.shoutbox;
const message = {
  id: 71, user_id: 3, username: "alice", message: "正在保种",
  created_at: "2026-12-20T00:00:00Z",
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const input = () => screen.getByRole("textbox", { name: t.title });
const draft = (value: string) =>
  fireEvent.change(input(), { target: { value } });

beforeEach(() => {
  vi.resetAllMocks();
  me.mockResolvedValue({ id: 12, class_id: 1 });
  perms.mockResolvedValue({ perms: [] });
  feed.mockResolvedValue([message]);
  post.mockResolvedValue({ id: 72 });
});
afterEach(() => { vi.useRealTimers(); });

describe("首页聊天室", () => {
  it("发言失败保留草稿，成功后清空并开始冷却", async () => {
    post.mockRejectedValueOnce(new Error("offline"));
    render(<ShoutBox />);
    draft("  谢谢发布  ");
    fireEvent.click(button(t.send));
    expect(await screen.findByText(dict.common.networkError)).toBeVisible();
    expect(input()).toHaveValue("  谢谢发布  ");
    fireEvent.click(button(t.send));
    expect(await screen.findByRole("button", { name: "10s" })).toBeDisabled();
    expect(post).toHaveBeenCalledWith("/api/v1/shoutbox", { message: "谢谢发布" });
    expect(input()).toHaveValue("");
  });

  it("慢请求成功时不擦除正在输入的下一条", async () => {
    let finish!: () => void;
    post.mockReturnValueOnce(new Promise<void>((resolve) => {
      finish = resolve;
    }));
    render(<ShoutBox />);
    draft("已下载");
    fireEvent.click(button(t.send));
    draft("正在做种");
    await act(async () => { finish(); });
    expect(input()).toHaveValue("正在做种");
  });

  it("快捷命令保留输入内容；动作只填 /me 前缀并聚焦输入框", async () => {
    render(<ShoutBox />);
    await screen.findByText(message.message);
    draft("摸鱼");
    fireEvent.click(button(dict.shoutbot.commandsTitle));
    fireEvent.click(button(/\/me 动作/));
    expect(input()).toHaveFocus();
    expect(input()).toHaveValue("/me 摸鱼");
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(button(dict.shoutbot.commandsTitle));
    fireEvent.click(button(/\/help/));
    expect(await screen.findByText("指令列表")).toBeVisible();
    expect(input()).toHaveValue("/me 摸鱼");
  });

  it("取消 fun.manage 后职员只能逐条删除，取消确认不会提交", async () => {
    me.mockResolvedValue({ id: 12, class_id: 99 });
    render(<ShoutBox />);
    await screen.findByText(message.message);
    expect(screen.queryByRole("button", { name: t.clear })).toBeNull();
    fireEvent.click(button(/删.*alice/));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent(message.message);
    fireEvent.click(within(dialog).getByRole("button", {
      name: dict.common.cancel,
    }));
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByText(message.message)).toBeVisible();
  });

  it("手机确认清空时 Tab 只在确认框内循环；第一次 Esc 保留聊天室", async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    perms.mockResolvedValue({ perms: ["fun.manage"] });
    // 与 use-focus-trap.test 相同，jsdom 无布局，补可见元素的 offsetParent。
    const visible = vi.spyOn(HTMLElement.prototype, "offsetParent", "get")
      .mockReturnValue(document.body);
    try {
      render(
        <BottomSheet
          open
          onClose={close}
          title={t.title}
          closeLabel={dict.ui.closeViewer}
        >
          <ShoutBox />
        </BottomSheet>,
      );
      await screen.findByText(message.message);
      const dismiss = button(dict.ui.closeViewer);
      expect(dismiss).toHaveFocus();
      fireEvent.pointerDown(dismiss, { clientY: 1 });
      fireEvent.pointerMove(dismiss, { clientY: 90 });
      fireEvent.pointerUp(dismiss, { clientY: 90 });
      expect(close).not.toHaveBeenCalled();
      const trigger = button(t.clear);
      await user.click(trigger);
      const dialog = screen.getByRole("alertdialog");
      const cancel = within(dialog).getByRole("button", {
        name: dict.common.cancel,
      });
      expect(cancel).toHaveFocus();
      await user.tab();
      expect(within(dialog).getByRole("button", { name: t.clear }))
        .toHaveFocus();
      await user.tab();
      expect(cancel).toHaveFocus();
      await user.keyboard("{Escape}");
      expect(dialog).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
      expect(close).not.toHaveBeenCalled();
      await user.keyboard("{Escape}");
      expect(close).toHaveBeenCalledOnce();
      expect(post).not.toHaveBeenCalled();
    } finally {
      visible.mockRestore();
    }
  });

  it("普通会员只可撤回自己两分钟内的发言，撤回后刷新失败也不恢复旧条目", async () => {
    const now = Date.now();
    const own = { ...message, user_id: 12, username: "bob" };
    const stamp = (age: number) => new Date(now - age).toISOString();
    feed.mockResolvedValueOnce([
      { ...own, id: 73, message: "刚刚", created_at: stamp(0) },
      { ...own, id: 72, message: "过期", created_at: stamp(121_000) },
      { ...message, created_at: stamp(0) },
    ]).mockRejectedValueOnce(new Error("offline"));
    render(<ShoutBox />);
    await screen.findByText("刚刚");
    expect(screen.getAllByRole("button", { name: /^删/ })).toHaveLength(1);
    fireEvent.click(button(/删.*bob.*刚刚/));
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", {
      name: dict.ui.confirmDelete,
    }));
    await screen.findByText(t.deleted);
    expect(post).toHaveBeenCalledWith("/api/v1/shoutbox/delete", { id: 73 });
    expect(screen.queryByText("刚刚")).toBeNull();
    expect(screen.getByText("过期")).toBeVisible();
    expect(screen.getByText(message.message)).toBeVisible();
  });

  it("授权清空失败原地重试，清空前的慢轮询不能让旧发言复现", async () => {
    vi.useFakeTimers();
    perms.mockResolvedValue({ perms: ["fun.manage"] });
    post.mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ cleared: 1 });
    await act(async () => { render(<ShoutBox />); });
    let finish!: () => void;
    feed.mockReturnValueOnce(new Promise((resolve) => {
      finish = () => resolve([message]);
    }));
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    fireEvent.click(button(t.clear));
    const dialog = screen.getByRole("alertdialog");
    const clear = within(dialog).getByRole("button", { name: t.clear });
    await act(async () => { fireEvent.click(clear); });
    expect(within(dialog).getByRole("alert"))
      .toHaveTextContent(dict.common.networkError);
    expect(screen.getByText(message.message)).toBeVisible();
    await act(async () => { fireEvent.click(clear); });
    expect(post).toHaveBeenCalledWith("/api/v1/shoutbox/clear");
    expect(dialog).not.toBeInTheDocument();
    await act(async () => { finish(); });
    expect(screen.queryByText(message.message)).toBeNull();
    expect(screen.getByText(t.empty)).toBeVisible();
  });

  it("刷新失败保留可读内容，重试可恢复并区分真正的空板", async () => {
    vi.useFakeTimers();
    await act(async () => { render(<ShoutBox />); });
    feed.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(screen.getByText(message.message)).toBeVisible();
    expect(screen.getByRole("status"))
      .toHaveTextContent(dict.common.loadFailed);
    expect(screen.queryByText(t.empty)).toBeNull();
    await act(async () => { fireEvent.click(button(dict.common.retry)); });
    expect(screen.getByText(t.empty)).toBeVisible();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
