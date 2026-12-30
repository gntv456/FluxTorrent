import {
  act, render, renderHook, screen, waitFor, within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api-client";
import { AdminUserDetailPage } from "@/components/admin-user-detail";
import { AdminAccess } from "@/components/use-admin-directory";
import { toast } from "@/components/ui/toast";
import {
  useDetailLoad,
  useDetailTabs,
} from "@/components/admin-user-detail-hooks";
import { zhCN } from "@/i18n/zh-CN";

const route = vi.hoisted(() => ({ id: "7" }));
vi.mock("next/navigation", () => ({
  useParams: () => route,
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/hooks/use-class-names", () => ({
  useClassNames: () => [[1, "成员"]],
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const detail = {
  id: 7,
  username: "alice",
  email: "",
  passkey_masked: "",
  class_id: 1,
  class_name: null,
  title: null,
  uploaded: 0,
  downloaded: 0,
  spark_balance: 0,
  status: 0,
  download_enabled: true,
  suspended: false,
  parked: false,
  donor: false,
  totp_enabled: false,
  invited_by: null,
  inviter_name: null,
  created_at: "",
  last_seen_at: null,
  seeding: 0,
  leeching: 0,
  uploads: 0,
  invites_unused: 0,
  comments: 0,
  downloaded_count: 0,
  medals: 0,
  warned_until: null,
  warned_reason: null,
  last_ip: null,
  seed_seconds: 0,
  attendance_days: 0,
};

afterEach(() => {
  route.id = "7";
  vi.restoreAllMocks();
});

function page(perm = "user.status") {
  return (
    <AdminAccess.Provider value={["user.view", perm]}>
      <AdminUserDetailPage />
    </AdminAccess.Provider>
  );
}

describe("后台用户详情确认对话框", () => {
  const t = zhCN.userDetail;
  it.each([
    [1, t.btnMute, t.muted],
    [2, t.btnBan, t.banned],
  ] as const)("状态 %i 对应确认文案、请求与反馈", async (
    status, name, message,
  ) => {
    const user = userEvent.setup();
    vi.spyOn(api, "get").mockResolvedValue(detail);
    const post = vi.spyOn(api, "post").mockResolvedValue({});
    const success = vi.spyOn(toast, "success").mockReturnValue(1);
    render(page());
    await user.click(await screen.findByRole("button", { name }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("alice (#7)");
    const input = within(dialog).getByRole("textbox");
    const confirm = within(dialog).getByRole("button", { name });
    await user.type(input, "  ");
    expect(confirm).toBeDisabled();
    await user.type(input, "违规 ");
    await user.click(confirm);
    expect(post).toHaveBeenCalledWith("/api/v1/admin/users/status", {
      user_id: 7, status, reason: "违规",
    });
    expect(success).toHaveBeenCalledWith(message);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("写入失败时保留对话框，重试成功后才关闭", async () => {
    const user = userEvent.setup();
    vi.spyOn(api, "get").mockResolvedValue(detail);
    const pending = deferred<unknown>();
    const post = vi.spyOn(api, "post")
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({});
    const error = vi.spyOn(toast, "error").mockReturnValue(1);
    vi.spyOn(toast, "success").mockReturnValue(1);
    render(page());
    await user.click(await screen.findByRole("button", { name: t.btnMute }));
    const dialog = await screen.findByRole("alertdialog");
    await user.type(within(dialog).getByRole("textbox"), "重复发帖");
    const confirm = within(dialog).getByRole("button", {
      name: zhCN.userDetail.btnMute,
    });
    await user.click(confirm);
    expect(confirm).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(dialog).toBeVisible();
    await act(async () => { pending.reject(new Error("offline")); });
    expect(error).toHaveBeenCalledOnce();
    expect(within(dialog).getByRole("textbox")).toHaveValue("重复发帖");
    await user.click(confirm);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("切换用户立即移除旧资料、处罚弹框和草稿", async () => {
    const pending = deferred<typeof detail>();
    vi.spyOn(api, "get").mockResolvedValueOnce(detail)
      .mockReturnValueOnce(pending.promise);
    const { rerender } = render(page());
    const name = t.btnBan;
    await userEvent.click(await screen.findByRole("button", { name }));
    await userEvent.type(screen.getByRole("textbox"), "仅对旧用户");
    route.id = "8";
    rerender(page());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByText("alice")).toBeNull();
    await act(async () => {
      pending.resolve({ ...detail, id: 8, username: "bob" });
    });
    await userEvent.click(await screen.findByRole("button", { name }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("bob (#8)");
    expect(screen.getByRole("textbox")).toHaveValue("");
  });
});

describe("后台用户详情道具权限", () => {
  const items = [
    { id: 1, name: "魔力卡", kind: "gift_spark" },
    { id: 2, name: "上传卡", kind: "upload_credit" },
    { id: 3, name: "邀请卡", kind: "invite" },
    { id: 4, name: "VIP", kind: "vip" },
  ];

  it.each([
    ["user.adjust", "#1 魔力卡", "#3 邀请卡"],
    ["prop.manage", "#3 邀请卡", "#1 魔力卡"],
  ])("%s 只显示有权发放、后台支持的道具", async (perm, shown, hidden) => {
    vi.spyOn(api, "get").mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(items);
    render(page(perm));
    const name = zhCN.userDetail.btnItem;
    await userEvent.click(await screen.findByRole("button", { name }));
    expect(await screen.findByRole("option", { name: shown })).toBeVisible();
    expect(screen.queryByRole("option", { name: hidden })).toBeNull();
    expect(screen.queryByRole("option", { name: "#4 VIP" })).toBeNull();
  });
});

describe("后台用户详情读取状态", () => {
  it("刷新失败会清除旧资料，重试成功后恢复", async () => {
    const get = vi.spyOn(api, "get")
      .mockResolvedValueOnce(detail)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(detail);
    const { result } = renderHook(() => useDetailLoad(7));
    await waitFor(() => expect(result.current.d?.username).toBe("alice"));
    await act(async () => {
      await result.current.load();
    });
    expect(result.current.d).toBeNull();
    expect(result.current.msg).toBe(zhCN.userDetail.loadFail);
    await act(async () => {
      await result.current.load();
    });
    expect(result.current.d?.id).toBe(7);
    expect(result.current.msg).toBeNull();
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("切换关联 tab 立即清除上一页结果", async () => {
    const get = vi.spyOn(api, "get").mockImplementation((url: string) => {
      if (url.includes("spark-logs")) {
        return Promise.resolve({ rows: [], total: 0 });
      }
      return Promise.resolve(null);
    });
    const { result } = renderHook(() => useDetailTabs(7));
    act(() => result.current.setTab("spark"));
    await waitFor(() => expect(result.current.spark).toEqual({
      rows: [], total: 0,
    }));
    act(() => result.current.setTab("spark"));
    expect(result.current.spark).toEqual({ rows: [], total: 0 });
    expect(get).toHaveBeenCalledOnce();
    act(() => result.current.setTab("logins"));
    expect(result.current.spark).toBeNull();
    expect(get).toHaveBeenCalledWith(expect.stringContaining("spark-logs"));
  });
});
