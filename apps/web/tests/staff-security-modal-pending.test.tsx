import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within }
  from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { StaffSecurityPanel } from "@/components/staff-tools-security";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

const { get, post, del } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  del: vi.fn(),
}));

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();
  return { ...actual, api: { get, post, del } };
});

const t = zhCN.stafftools;
const flash = vi.fn();

beforeEach(() => {
  get.mockReset();
  post.mockReset();
  del.mockReset();
  flash.mockReset();
  get.mockResolvedValue([]);
});

function mount(tab: "bans" | "mail" | "emailbans") {
  render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <StaffSecurityPanel tab={tab} flash={flash} />
    </LocaleProvider>,
  );
}

type PendingCase = {
  tab: "bans" | "mail" | "emailbans";
  tabName: string;
  newLabel: string;
  empty: string;
  submit: string;
  fill: (dlg: HTMLElement) => Promise<void>;
};

const cases: PendingCase[] = [
  {
    tab: "bans",
    tabName: "封禁",
    newLabel: t.banNew,
    empty: t.banEmpty,
    submit: t.btnBan,
    fill: async (dlg) => {
      await userEvent.type(
        within(dlg).getByLabelText(t.fldIp), "203.0.113.10",
      );
    },
  },
  {
    tab: "mail",
    tabName: "批量邮件",
    newLabel: t.mailNew,
    empty: t.mailEmpty,
    submit: t.btnSend,
    fill: async (dlg) => {
      await userEvent.type(
        within(dlg).getByLabelText(t.fldSubject), "通知",
      );
      await userEvent.type(
        within(dlg).getByLabelText(t.fldBody), "正文",
      );
      await userEvent.selectOptions(
        within(dlg).getByLabelText(t.fldAudience), "class",
      );
      await userEvent.type(
        within(dlg).getByPlaceholderText("1-12"), "5",
      );
    },
  },
  {
    tab: "emailbans",
    tabName: "邮箱规则",
    newLabel: t.ebNew,
    empty: t.ebEmpty,
    submit: t.btnSave,
    fill: async (dlg) => {
      await userEvent.type(
        within(dlg).getByLabelText(t.ebPattern), "@spam.example",
      );
    },
  },
];

describe("安全域弹窗：提交中锁与真实等待", () => {
  it.each(cases)(
    "$tabName：连点只发 1 次 POST，ESC/遮罩/取消不关",
    async (c) => {
      let release!: () => void;
      post.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );
      mount(c.tab);
      await screen.findByText(c.empty);
      await userEvent.click(
        screen.getByRole("button", { name: c.newLabel }),
      );
      const dlg = await screen.findByRole("dialog", {
        name: c.newLabel,
      });
      await c.fill(dlg);
      const submit = within(dlg).getByRole("button", { name: c.submit });
      await userEvent.dblClick(submit);
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
      expect(submit).toBeDisabled();
      const cancel = within(dlg).getByRole("button", {
        name: zhCN.common.cancel,
      });
      expect(cancel).toBeDisabled();
      fireEvent.click(cancel);
      fireEvent.keyDown(document, { key: "Escape" });
      fireEvent.click(dlg.parentElement as HTMLElement);
      expect(
        screen.getByRole("dialog", { name: c.newLabel }),
      ).toBeInTheDocument();
      release();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(post).toHaveBeenCalledTimes(1);
    },
  );

  it("保存后真正 await GET：返回前 busy 不解除，返回后显示新行", async () => {
    let resolveGet!: (rows: unknown[]) => void;
    get
      .mockResolvedValueOnce([])
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveGet = resolve;
          }),
      );
    mount("bans");
    await screen.findByText(t.banEmpty);
    await userEvent.click(
      screen.getByRole("button", { name: t.banNew }),
    );
    const dlg = await screen.findByRole("dialog", { name: t.banNew });
    await userEvent.type(
      within(dlg).getByLabelText(t.fldIp), "203.0.113.10",
    );
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.btnBan }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    const newButton = () =>
      screen.getByRole("button", { name: t.banNew });
    expect(newButton()).toBeDisabled();
    expect(screen.queryByText("203.0.113.10")).toBeNull();
    resolveGet([{
      id: 11,
      ip: "203.0.113.10",
      reason: "测试",
      banned_by: "admin",
      created_at: "2026-01-02T03:04:05Z",
    }]);
    expect(await screen.findByText("203.0.113.10")).toBeInTheDocument();
    await waitFor(() => expect(newButton()).toBeEnabled());
  });

  it("父级解封在途时：新建封禁按钮禁用，不能开新写请求", async () => {
    const ban = {
      id: 9,
      ip: "198.51.100.9",
      reason: "并发测试",
      banned_by: "root",
      created_at: "2026-01-02T03:04:05Z",
    };
    get.mockReset().mockResolvedValue([ban]);
    let releaseDel!: () => void;
    del.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseDel = resolve;
        }),
    );
    mount("bans");
    await screen.findByText(ban.ip);
    await userEvent.click(
      screen.getByRole("button", { name: t.btnUnban }),
    );
    const newBtn = screen.getByRole("button", { name: t.banNew });
    await waitFor(() => expect(newBtn).toBeDisabled());
    fireEvent.click(newBtn);
    expect(screen.queryByRole("dialog")).toBeNull();
    releaseDel();
    await waitFor(() => expect(newBtn).toBeEnabled());
    expect(post).not.toHaveBeenCalled();
  });

  it("弹窗提交在途时：列表解封按钮禁用且不会并发写；完成才解锁", async () => {
    const ban = {
      id: 10,
      ip: "198.51.100.10",
      reason: "并发测试",
      banned_by: "root",
      created_at: "2026-01-02T03:04:05Z",
    };
    get.mockReset().mockResolvedValue([ban]);
    let releasePost!: () => void;
    post.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releasePost = resolve;
        }),
    );
    mount("bans");
    await screen.findByText(ban.ip);
    await userEvent.click(
      screen.getByRole("button", { name: t.banNew }),
    );
    const dlg = await screen.findByRole("dialog", { name: t.banNew });
    await userEvent.type(
      within(dlg).getByLabelText(t.fldIp),
      "203.0.113.11",
    );
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.btnBan }),
    );
    const unban = screen.getByRole("button", { name: t.btnUnban });
    await waitFor(() => expect(unban).toBeDisabled());
    fireEvent.click(unban);
    expect(del).not.toHaveBeenCalled();
    releasePost();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: t.banNew })).toBeEnabled(),
    );
    expect(post).toHaveBeenCalledTimes(1);
    expect(del).not.toHaveBeenCalled();
  });
});
