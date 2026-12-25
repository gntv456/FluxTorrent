import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within }
  from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { StaffSecurityPanel } from "@/components/staff-tools-security";
import { ApiError } from "@/lib/api-client";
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
type Tab = "bans" | "mail" | "emailbans";
const banRow = {
  id: 11,
  ip: "203.0.113.10",
  reason: "测试",
  banned_by: "admin",
  created_at: "2026-01-02T03:04:05Z",
};
const mailRow = {
  id: 11,
  subject: "通知",
  recipients: 100,
  created_at: "2026-01-02T03:04:05Z",
  sender: "admin",
  audience: "class:5",
};
const emailBanRow = {
  id: 11,
  pattern: "@spam.example",
  mode: "allow",
  note: "备注",
  created_by: "admin",
  created_at: "2026-01-02T03:04:05Z",
};

function mount(tab: Tab) {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <StaffSecurityPanel tab={tab} flash={flash} />
    </LocaleProvider>,
  );
}

beforeEach(() => {
  get.mockReset();
  post.mockReset();
  del.mockReset();
  flash.mockReset();
  get.mockResolvedValue([]);
});

describe("安全域新建表单收进 Modal", () => {
  const initial = [
    ["bans", t.banNew, t.banEmpty],
    ["mail", t.mailNew, t.mailEmpty],
    ["emailbans", t.ebNew, t.ebEmpty],
  ] as const;

  it.each(initial)("%s 初始无表单字段，只有新建按钮", async (
    tab,
    newLabel,
    empty,
  ) => {
    mount(tab);
    await screen.findByText(empty);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(document.querySelector(".cmgmt-form")).toBeNull();
    expect(screen.getByRole("button", { name: newLabel }))
      .toBeInTheDocument();
  });

  it("封禁：提交成功后关闭、flash 并刷新列表", async () => {
    get.mockResolvedValueOnce([]).mockResolvedValueOnce([banRow]);
    mount("bans");
    await screen.findByText(t.banEmpty);
    await userEvent.click(screen.getByRole("button", { name: t.banNew }));
    const dlg = await screen.findByRole("dialog", { name: t.banNew });
    await userEvent.type(within(dlg).getByLabelText(t.fldIp), "203.0.113.10");
    await userEvent.type(within(dlg).getByLabelText(t.fldReason), "测试");
    await userEvent.click(within(dlg).getByRole("button", { name: t.btnBan }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post).toHaveBeenCalledWith("/api/v1/admin/bans", {
      ip: "203.0.113.10",
      reason: "测试",
    });
    expect(flash).toHaveBeenCalledWith(t.banAdded);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(banRow.ip)).toBeInTheDocument();
  });

  it("取消 / ESC / 遮罩关闭都会清空封禁草稿", async () => {
    mount("bans");
    await screen.findByText(t.banEmpty);
    const open = () =>
      userEvent.click(screen.getByRole("button", { name: t.banNew }));
    await open();
    let dlg = await screen.findByRole("dialog");
    await userEvent.type(within(dlg).getByLabelText(t.fldIp), "198.51.100.7");
    await userEvent.click(
      within(dlg).getByRole("button", { name: zhCN.common.cancel }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await open();
    dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByLabelText(t.fldIp)).toHaveValue("");
    await userEvent.type(within(dlg).getByLabelText(t.fldIp), "198.51.100.8");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await open();
    dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByLabelText(t.fldIp)).toHaveValue("");
    fireEvent.click(dlg.parentElement as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("封禁失败提示显示在弹窗内，弹窗不关闭", async () => {
    post.mockRejectedValueOnce(new ApiError(1002, "IP 不合规"));
    mount("bans");
    await screen.findByText(t.banEmpty);
    await userEvent.click(screen.getByRole("button", { name: t.banNew }));
    const dlg = await screen.findByRole("dialog", { name: t.banNew });
    await userEvent.type(within(dlg).getByLabelText(t.fldIp), "203.0.113.10");
    await userEvent.click(within(dlg).getByRole("button", { name: t.btnBan }));
    const alert = await within(dlg).findByRole("alert");
    expect(alert).toHaveTextContent("IP 不合规");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(flash).not.toHaveBeenCalled();
  });

  it("批量邮件：class:N 组装成功并关闭弹窗", async () => {
    get.mockResolvedValueOnce([]).mockResolvedValueOnce([mailRow]);
    mount("mail");
    await screen.findByText(t.mailEmpty);
    await userEvent.click(screen.getByRole("button", { name: t.mailNew }));
    const dlg = await screen.findByRole("dialog", { name: t.mailNew });
    await userEvent.type(
      within(dlg).getByLabelText(t.fldSubject),
      "通知",
    );
    await userEvent.type(within(dlg).getByLabelText(t.fldBody), "正文");
    await userEvent.selectOptions(
      within(dlg).getByLabelText(t.fldAudience),
      "class",
    );
    await userEvent.type(within(dlg).getByPlaceholderText("1-12"), "5");
    await userEvent.click(within(dlg).getByRole("button", { name: t.btnSend }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post).toHaveBeenCalledWith("/api/v1/admin/massmail", {
      subject: "通知",
      body: "正文",
      audience: "class:5",
    });
    expect(flash).toHaveBeenCalledWith(t.mailQueued);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("通知")).toBeInTheDocument();
    await waitFor(() => expect(
      screen.getByRole("button", { name: t.mailNew }),
    ).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: t.mailNew }));
    const again = await screen.findByRole("dialog");
    expect(within(again).getByLabelText(t.fldSubject)).toHaveValue("");
    expect(within(again).getByLabelText(t.fldAudience)).toHaveValue("all");
  });

  it("批量邮件失败提示在弹窗内，且不关闭", async () => {
    post.mockRejectedValueOnce(new ApiError(1002, "正文太长"));
    mount("mail");
    await screen.findByText(t.mailEmpty);
    await userEvent.click(screen.getByRole("button", { name: t.mailNew }));
    const dlg = await screen.findByRole("dialog", { name: t.mailNew });
    await userEvent.type(within(dlg).getByLabelText(t.fldSubject), "通知");
    await userEvent.type(within(dlg).getByLabelText(t.fldBody), "正文");
    await userEvent.click(
      within(dlg).getByRole("button", { name: t.btnSend }),
    );
    expect(await within(dlg).findByRole("alert")).toHaveTextContent(
      "正文太长",
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(flash).not.toHaveBeenCalled();
  });

  it("邮箱规则：提交 mode/note 成功并刷新", async () => {
    get.mockResolvedValueOnce([]).mockResolvedValueOnce([emailBanRow]);
    mount("emailbans");
    await screen.findByText(t.ebEmpty);
    await userEvent.click(screen.getByRole("button", { name: t.ebNew }));
    const dlg = await screen.findByRole("dialog", { name: t.ebNew });
    await userEvent.type(
      within(dlg).getByLabelText(t.ebPattern),
      "@spam.example",
    );
    await userEvent.selectOptions(
      within(dlg).getByLabelText(t.ebMode),
      "allow",
    );
    await userEvent.type(within(dlg).getByLabelText(t.ebNote), "备注");
    await userEvent.click(within(dlg).getByRole("button", { name: t.btnSave }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post).toHaveBeenCalledWith("/api/v1/admin/emailbans", {
      pattern: "@spam.example",
      mode: "allow",
      note: "备注",
    });
    expect(flash).toHaveBeenCalledWith(t.saved);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("@spam.example")).toBeInTheDocument();
  });

  it("邮箱规则失败时错误留在弹窗内，取消可清空", async () => {
    post.mockRejectedValueOnce(new ApiError(1002, "规则已存在"));
    mount("emailbans");
    await screen.findByText(t.ebEmpty);
    await userEvent.click(screen.getByRole("button", { name: t.ebNew }));
    const dlg = await screen.findByRole("dialog", { name: t.ebNew });
    await userEvent.type(
      within(dlg).getByLabelText(t.ebPattern),
      "@spam.example",
    );
    await userEvent.click(within(dlg).getByRole("button", { name: t.btnSave }));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent(
      "规则已存在",
    );
    await userEvent.click(
      within(dlg).getByRole("button", { name: zhCN.common.cancel }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: t.ebNew }));
    const again = await screen.findByRole("dialog");
    expect(within(again).getByLabelText(t.ebPattern)).toHaveValue("");
    expect(within(again).getByLabelText(t.ebMode)).toHaveValue("ban");
  });
});
