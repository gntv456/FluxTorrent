import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";
import { api } from "@/lib/api-client";
import { AdminSections } from "@/components/admin-sections";
import { visibleKinds } from "@/components/admin-sections-shared";
import { useDetailTabs } from "@/components/admin-user-detail-hooks";
import { AdminAccess } from "@/components/use-admin-directory";
import { PunitiveActions } from "@/components/admin-user-detail-punitive";

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <LocaleProvider dict={zhCN} locale="zh-CN">{children}</LocaleProvider>
  );
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

afterEach(() => vi.restoreAllMocks());

const t = zhCN.adminSections;
const before = {
  id: 7, kind: "codec", name: "H264", sort: 2, mode_id: 9,
};
const kinds = [
  { kind: "codec", label: "编码", enabled: true, sort: 1, options: 1 },
  { kind: "custom", label: "自建维度", enabled: false, sort: 2, options: 1 },
];
const rows = [
  ["/api/v1/admin/section-modes", [
    { id: 1, name: "默认", visible_kinds: [], hidden_kinds: [] },
    { id: 9, name: "限制", visible_kinds: [], hidden_kinds: ["codec"] },
  ]],
  ["/api/v1/admin/section-dict", [
    before,
    { id: 8, kind: "custom", name: "自建选项", sort: 1, mode_id: null },
  ]],
  ["/api/v1/admin/categories", [
    { id: 8, name: "音乐", mode_id: null, auto_approve: false },
    { id: 9, name: "电影", mode_id: 9, auto_approve: true },
  ]],
  ["/api/v1/admin/section-kinds", kinds],
] as const;

function setup() {
  const data = new Map<string, unknown>(rows);
  const get = vi.spyOn(api, "get").mockImplementation(async path => {
    if (!data.has(path)) throw new Error("unexpected path");
    return data.get(path);
  });
  return { get, data };
}

describe("后台维度管理", () => {
  it("读取停用维度、切换字典不发请求，允许重新启用", async () => {
    const { get } = setup();
    const put = vi.spyOn(api, "put").mockResolvedValue({});
    render(<AdminSections />);
    await screen.findByText("H264");
    const select = screen.getByRole("combobox", { name: t.fKind });
    await userEvent.selectOptions(select, "custom");
    expect(screen.queryByText("H264")).toBeNull();
    expect(screen.getByText("自建选项")).toBeVisible();
    expect(get).toHaveBeenCalledTimes(4);
    const row = screen.getByRole("row", { name: /custom 自建维度/ });
    await userEvent.click(within(row).getByRole("button", { name: t.edit }));
    const enabled = screen.getByRole("checkbox", { name: t.thEnabled });
    expect(enabled).not.toBeChecked();
    await userEvent.click(enabled);
    await userEvent.click(screen.getByRole("button", { name: t.saveKind }));
    expect(put).toHaveBeenCalledWith("/api/v1/admin/section-kinds/custom",
      expect.objectContaining({ kind: "custom", enabled: true }));
  });

  it("切换维度会清空上一维度残留的新增草稿", async () => {
    setup();
    render(<AdminSections />);
    await screen.findByText("H264");
    const select = screen.getByRole("combobox", { name: t.fKind });
    const name = screen.getByRole("textbox", { name: t.phName });
    const sort = screen.getByRole("spinbutton", { name: t.phSort });
    await userEvent.selectOptions(select, "custom");
    await userEvent.type(name, "临时选项");
    await userEvent.clear(sort);
    await userEvent.type(sort, "8");
    await userEvent.selectOptions(select, "codec");
    expect(name).toHaveValue("");
    expect(sort).toHaveValue(0);
  });

  it("加载失败无假空态，重试后才显示真实归属和可见性", async () => {
    setup().get.mockRejectedValueOnce(new Error("offline"));
    const put = vi.spyOn(api, "put").mockResolvedValue({});
    render(<AdminSections />);
    expect(await screen.findByRole("alert")).toHaveTextContent(t.loadFail);
    expect(screen.queryByText(t.empty)).toBeNull();
    await userEvent.click(screen.getByRole("button", {
      name: zhCN.common.retry,
    }));
    await screen.findByText("H264");
    expect(screen.getByLabelText("默认 · 自建维度")).toBeChecked();
    expect(screen.getByLabelText("限制 · 自建维度")).not.toBeChecked();
    expect(screen.getByLabelText(`${t.thMode} · 音乐`)).toHaveValue("0");
    await userEvent.selectOptions(
      screen.getByLabelText(`${t.thMode} · 电影`), "0",
    );
    expect(put).toHaveBeenCalledWith(
      "/api/v1/admin/categories/9/flags", { mode_id: 0 },
    );
  });

  it("字典删除等待确认；写成功后读失败仅重试读取", async () => {
    const { get } = setup();
    const del = vi.spyOn(api, "del").mockResolvedValue({});
    render(<AdminSections />);
    const row = await screen.findByRole("row", { name: /H264/ });
    await userEvent.click(within(row).getByRole("button", { name: t.del }));
    const dlg = screen.getByRole("alertdialog");
    expect(dlg).toHaveTextContent("H264");
    expect(del).not.toHaveBeenCalled();
    get.mockRejectedValueOnce(new Error("offline"));
    await userEvent.click(within(dlg).getByRole("button", {
      name: zhCN.ui.confirmDelete,
    }));
    expect(await screen.findByRole("alert")).toHaveTextContent(t.loadFail);
    expect(screen.getByRole("status")).toHaveTextContent(t.deleted);
    await userEvent.click(screen.getByRole("button", {
      name: zhCN.common.retry,
    }));
    await screen.findByText("H264");
    expect(del).toHaveBeenCalledTimes(1);
  });

  it("重命名字典项保留原模式归属，失败时确认框不消失", async () => {
    setup();
    const put = vi.spyOn(api, "put")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({});
    render(<AdminSections />);
    const rename = await screen.findByRole("button", { name: t.rename });
    await userEvent.click(rename);
    const input = await screen.findByDisplayValue("H264");
    await userEvent.clear(input);
    await userEvent.type(input, "AV1");
    const confirm = screen.getByRole("button", { name: zhCN.ui.confirmOk });
    await userEvent.click(confirm);
    await waitFor(() => expect(put).toHaveBeenCalledWith(
      "/api/v1/admin/section-dict/7",
      { kind: "codec", name: "AV1", sort: 2, mode_id: 9 },
    ));
    expect(await screen.findByRole("alert")).toHaveTextContent(t.opFail);
    expect(input).toHaveValue("AV1");
    await userEvent.click(confirm);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(put).toHaveBeenCalledTimes(2);
  });

  it("显式空可见集保持全关，旧模式缺关联行时自定义维度仍可见", () => {
    const kinds = [
      { kind: "codec", label: "编码", sort: 1 },
      { kind: "resolution", label: "分辨率", sort: 2 },
    ];
    expect(visibleKinds({
      id: 1, name: "严格", categories: 0,
      show_source: true, show_medium: true, show_codec: false,
      show_audio_codec: true, show_standard: true,
      show_processing: true, show_team: true,
      visible_kinds: [], hidden_kinds: ["codec"],
    }, kinds)).toEqual(new Set());
    expect(visibleKinds({
      id: 1, name: "旧", categories: 0,
      show_source: false, show_medium: true, show_codec: true,
      show_audio_codec: true, show_standard: true,
      show_processing: true, show_team: true,
    }, kinds)).toEqual(new Set(["codec", "resolution"]));
  });
});

describe("后台用户详情关联页请求代次", () => {
  it("切换 tab 后，旧 tab 的迟到错误不污染当前页", async () => {
    const spark = deferred<{ rows: never[]; total: number }>();
    const logins = deferred<{ rows: never[]; total: number }>();
    const get = vi.spyOn(api, "get").mockImplementation((url: string) => {
      if (url.includes("spark-logs")) return spark.promise;
      if (url.includes("login-logs")) return logins.promise;
      return Promise.resolve(null);
    });
    const { result } = renderHook(() => useDetailTabs(3), { wrapper });
    act(() => result.current.setTab("spark"));
    await waitFor(() => expect(get).toHaveBeenCalledWith(
      expect.stringContaining("spark-logs"),
    ));
    act(() => result.current.setTab("logins"));
    await waitFor(() => expect(get).toHaveBeenCalledWith(
      expect.stringContaining("login-logs"),
    ));
    await act(async () => { logins.resolve({ rows: [], total: 0 }); });
    await act(async () => { spark.reject(new Error("stale")); });
    expect(result.current.tab).toBe("logins");
    expect(result.current.tabErr).toBeNull();
    expect(result.current.logins).toEqual({ rows: [], total: 0 });
  });
});

describe("后台用户详情按权限展示操作", () => {
  const d = {
    id: 3, username: "u", email: "", passkey_masked: "",
    class_id: 90, class_name: null, title: null, uploaded: 1,
    downloaded: 1, spark_balance: 1, status: 0, download_enabled: true,
    suspended: false, parked: false, donor: false, totp_enabled: false,
    invited_by: null, inviter_name: null, created_at: "", last_seen_at: null,
    seeding: 0, leeching: 0, uploads: 0, invites_unused: 0, comments: 0,
    downloaded_count: 0, medals: 0, warned_until: null, warned_reason: null,
    last_ip: null, seed_seconds: 0, attendance_days: 0,
  };
  const props = {
    d, busy: false, onToggle: vi.fn(), onChangeStatus: vi.fn(),
    onDeleteUser: vi.fn(), onClearTraffic: vi.fn(), dangerCls: "",
  };

  it("只有查看权限时不渲染任何写操作", () => {
    render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        <AdminAccess.Provider value={["user.view"]}>
          <PunitiveActions {...props} />
        </AdminAccess.Provider>
      </LocaleProvider>,
    );
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("禁言权限不泄露下载、流量和删号按钮", () => {
    render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        <AdminAccess.Provider value={["user.status"]}>
          <PunitiveActions {...props} />
        </AdminAccess.Provider>
      </LocaleProvider>,
    );
    expect(screen.getByRole("button", { name: zhCN.userDetail.btnMute }))
      .toBeInTheDocument();
    expect(screen.queryByRole("button", {
      name: zhCN.userDetail.btnDlDisable,
    })).toBeNull();
    expect(screen.queryByRole("button", {
      name: zhCN.userDetail.btnClearUp,
    })).toBeNull();
  });
});
