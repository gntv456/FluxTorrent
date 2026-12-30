import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { zhCN } from "@/i18n/zh-CN";
import { ApiError, setSessionCookie } from "@/lib/api-client";
import AppealsPage from "@/app/appeals/page";
import BanLogPage from "@/app/ban-log/page";
import { ExamCapsule } from "@/components/exam-capsule";

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();
  return {
    ...actual,
    api: { ...actual.api, get, post },
  };
});

const captcha = { captcha_id: "c1", question: "1+1" };
const a = zhCN.appeals;
const b = zhCN.banlog;
const cheat = zhCN.cheaterbox;
const submit = () => screen.getByRole("button", { name: a.submit });
const enter = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });

beforeEach(() => {
  get.mockReset();
  post.mockReset().mockResolvedValue({});
  setSessionCookie(false);
});

afterEach(() => {
  setSessionCookie(false);
});

describe("游客公开页不探测会员接口", () => {
  it("游客只能提交账号申诉，提交后换题并清空答案", async () => {
    get.mockResolvedValueOnce(captcha)
      .mockResolvedValueOnce({ captcha_id: "c2", question: "4+3" });
    render(<AppealsPage />);
    expect(await screen.findByText(captcha.question)).toBeVisible();
    expect(get.mock.calls).toEqual([["/api/v1/auth/captcha"]]);
    expect(screen.getByRole("combobox")).toBeDisabled();
    expect(screen.queryByText(a.myRecords)).toBeNull();
    expect(screen.queryByText(cheat.myAppealTitle)).toBeNull();
    enter(screen.getByPlaceholderText(a.bannedUsernamePlaceholder), "demo");
    enter(screen.getByPlaceholderText(a.bodyPlaceholder), "测试账号处罚申诉详细说明");
    const answer = screen.getByPlaceholderText(a.captchaAnswer);
    enter(answer, "2");
    fireEvent.click(submit());
    expect(await screen.findByText("4+3")).toBeVisible();
    expect(answer).toHaveValue("");
    expect(post).toHaveBeenCalledWith("/api/v1/appeals", {
      kind: "ban", username: "demo", body: "测试账号处罚申诉详细说明",
      captcha_id: "c1", captcha_answer: 2,
    });
  });

  it("验证码失败可刷新，令牌申诉仍独立可用", async () => {
    get.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(captcha);
    render(<AppealsPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      zhCN.common.loadFailed,
    );
    expect(submit()).toBeDisabled();
    const body = "一次性令牌申诉测试详细说明";
    enter(screen.getByPlaceholderText(cheat.tokenPlaceholder), " T ");
    enter(screen.getByPlaceholderText(cheat.tokenBodyPlaceholder), body);
    fireEvent.click(screen.getByRole("button", { name: cheat.tokenSubmit }));
    expect(await screen.findByText(cheat.tokenOk)).toBeVisible();
    expect(post).toHaveBeenCalledWith("/api/v1/appeals/token", {
      token: "T", body,
    });
    fireEvent.click(screen.getByRole("button", { name: a.captchaRefresh }));
    expect(await screen.findByText(captcha.question)).toBeVisible();
    expect(submit()).toBeEnabled();
  });

  it("名单只提示登录；公开查状态仍可使用，封号时给申诉入口", async () => {
    get.mockResolvedValue({ status: 2, changed_at: null });
    render(<BanLogPage />);
    expect(screen.getByText(b.needLogin)).toBeVisible();
    expect(screen.queryByPlaceholderText(b.searchPh)).toBeNull();
    expect(get).not.toHaveBeenCalled();
    enter(screen.getByLabelText(b.username), "demo");
    fireEvent.click(screen.getByRole("button", { name: b.submit }));
    expect(await screen.findByRole("status")).toHaveTextContent(b.banned);
    expect(get.mock.calls).toEqual([
      ["/api/v1/auth/ban-log?username=demo"],
    ]);
    expect(screen.getByText(zhCN.login.appealLink)).toHaveAttribute(
      "href", "/appeals",
    );
  });

  it("帮助和 FAQ 共用的顶栏不读取个人考核", () => {
    const { container } = render(<ExamCapsule />);
    expect(container).toBeEmptyDOMElement();
    expect(get).not.toHaveBeenCalled();
  });
});

describe("会员和过期会话", () => {
  beforeEach(() => setSessionCookie(true));

  it("会员读取考核并看到最落后指标", async () => {
    get.mockResolvedValue([{
      name: "进度", status: "active", kind: "onboard",
      metric: { uploads: 10, subtitles: 4 },
      current: { uploads: 8, subtitles: 1 },
    }]);
    render(<ExamCapsule />);
    expect(await screen.findByRole("link")).toHaveAttribute(
      "href", "/me/exams",
    );
    expect(screen.getByText("25")).toBeVisible();
  });

  it("会员可看名单，过期时隐藏搜索框及旧记录", async () => {
    get.mockResolvedValueOnce({
      total: 1, rows: [{ name_masked: "ab***", status: 2, cause: "admin" }],
    }).mockRejectedValueOnce(new ApiError(2001, "", null, 401));
    render(<BanLogPage />);
    expect(await screen.findByText("ab***")).toBeVisible();
    const field = screen.getByPlaceholderText(b.searchPh);
    enter(field, "abc");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(await screen.findByText(b.needLogin)).toBeVisible();
    expect(screen.queryByText("ab***")).toBeNull();
    expect(screen.queryByPlaceholderText(b.searchPh)).toBeNull();
  });

  it("读取失败允许重试，会员的申诉类型和草稿保留", async () => {
    let failed = false;
    get.mockImplementation(async (path: string) => {
      if (path === "/api/v1/me/appeals" && !failed) {
        failed = true;
        throw new ApiError(5000, "", null, 500);
      }
      return [];
    });
    render(<AppealsPage />);
    expect(await screen.findByText(zhCN.common.loadFailed)).toBeVisible();
    expect(screen.getByText(cheat.myAppealEmpty)).toBeVisible();
    expect(screen.queryByText(a.guestHint)).toBeNull();
    const body = "请核对我的保种和上传记录";
    enter(screen.getByRole("combobox"), "hr");
    enter(screen.getByPlaceholderText(a.bodyPlaceholder), body);
    fireEvent.click(screen.getByText(zhCN.common.retry));
    expect(await screen.findByText(a.empty)).toBeVisible();
    fireEvent.click(submit());
    expect(await screen.findByText(a.submitOk)).toBeVisible();
    expect(post).toHaveBeenCalledWith("/api/v1/appeals", { kind: "hr", body });
    expect(get).not.toHaveBeenCalledWith("/api/v1/auth/captcha");
  });

  it.each([401, 403])("凭证失效或封禁 %i 时仍可申诉", async (status) => {
    get.mockImplementation(async (path: string) => {
      if (path === "/api/v1/auth/captcha") return captcha;
      throw new ApiError(status === 401 ? 2001 : 2003, "", null, status);
    });
    render(<AppealsPage />);
    expect(await screen.findByText(captcha.question)).toBeVisible();
    expect(screen.getByText(a.guestHint)).toBeVisible();
    expect(screen.queryByText(a.myRecords)).toBeNull();
    expect(screen.queryByText(cheat.myAppealTitle)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
