import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ApiError } from "@/lib/api-client";
import { zhCN } from "@/i18n/zh-CN";
import {
  postWithCsrfRetry,
  setupErrorMessage,
} from "@/app/setup/_parts/csrf-retry";

/**
 * 装站向导的 CSRF 兜底回归闸门（2026-12-17 站长反馈「这啥权限」）。
 *
 * 向导的 POST 都带会话 cookie；首次写之前 api-client 先 GET /me/csrf 取令牌。
 * 站点未装完时这一口曾被安装闸门拦掉 ⇒ 令牌取不到 ⇒ 改密/完成安装被回
 * 403 / 2003「无权限」。这里锁住三件事：
 *  1) 缺令牌 + 2003 ⇒ 续期一次再重发（能救回跑在旧镜像上的站长）；
 *  2) 已有令牌 + 2003 ⇒ **不**重试——那是真权限问题，重试只会把真错误洗掉；
 *  3) 非 2003 原样抛出；2003 的文案不再是裸「无权限」。
 */

const { apiMock, rawMock } = vi.hoisted(() => ({
  apiMock: { post: vi.fn() },
  rawMock: { csrf: vi.fn() },
}));

vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/api-client")
  >("@/lib/api-client");
  return {
    ...actual,
    api: apiMock,
    rawFetchHelpers: rawMock,
  };
});

function setCsrfCookie(v: string | null) {
  const cur = document.cookie
    .split("; ")
    .filter((c) => c && !c.startsWith("flux_csrf="))
    .join("; ");
  document.cookie = `flux_csrf=; path=/; max-age=0`;
  if (cur) document.cookie = cur;
  if (v !== null) document.cookie = `flux_csrf=${v}; path=/`;
}

const forbidden = () =>
  new ApiError(2003, "无权限", null, 403, "req-1");

beforeEach(() => {
  vi.clearAllMocks();
  setCsrfCookie(null);
});

afterEach(() => {
  setCsrfCookie(null);
});

describe("postWithCsrfRetry", () => {
  it("缺令牌 + 2003：续期一次后重发，第二次成功", async () => {
    apiMock.post
      .mockRejectedValueOnce(forbidden())
      .mockResolvedValueOnce({ ok: 1 });
    rawMock.csrf.mockResolvedValue({});
    const out = await postWithCsrfRetry("/api/v1/setup", { a: 1 });
    expect(out).toEqual({ ok: 1 });
    expect(rawMock.csrf).toHaveBeenCalledTimes(1);
    expect(apiMock.post).toHaveBeenCalledTimes(2);
    expect(apiMock.post).toHaveBeenNthCalledWith(2, "/api/v1/setup", {
      a: 1,
    });
  });

  it("已有令牌 + 2003：不重试（真权限问题不能被洗掉）", async () => {
    setCsrfCookie("tok-present");
    apiMock.post.mockRejectedValue(forbidden());
    await expect(
      postWithCsrfRetry("/api/v1/setup", { a: 1 }),
    ).rejects.toMatchObject({ code: 2003 });
    expect(rawMock.csrf).not.toHaveBeenCalled();
    expect(apiMock.post).toHaveBeenCalledTimes(1);
  });

  it("非 2003 错误：原样抛出，不续期", async () => {
    apiMock.post.mockRejectedValue(
      new ApiError(1002, "参数校验失败: 新旧密码相同", null, 400, "r"),
    );
    await expect(
      postWithCsrfRetry("/api/v1/me/password/change", {}),
    ).rejects.toMatchObject({ code: 1002 });
    expect(rawMock.csrf).not.toHaveBeenCalled();
    expect(apiMock.post).toHaveBeenCalledTimes(1);
  });

  it("续期后仍 2003：只重发一次，然后把 2003 抛给调用方", async () => {
    apiMock.post.mockRejectedValue(forbidden());
    rawMock.csrf.mockResolvedValue({});
    await expect(
      postWithCsrfRetry("/api/v1/setup", { a: 1 }),
    ).rejects.toMatchObject({ code: 2003 });
    expect(apiMock.post).toHaveBeenCalledTimes(2);
  });

  it("续期自身抛错：错误向上冒泡，不吞", async () => {
    apiMock.post.mockRejectedValueOnce(forbidden());
    rawMock.csrf.mockRejectedValue(new Error("网络断了"));
    await expect(
      postWithCsrfRetry("/api/v1/setup", { a: 1 }),
    ).rejects.toThrow("网络断了");
    expect(apiMock.post).toHaveBeenCalledTimes(1);
  });
});

describe("setupErrorMessage", () => {
  const t = (_k: string, fb: string) => fb;

  it("2003 → 可操作的处置提示，不再是裸「无权限」", () => {
    // 真实调用点传的是 setup 字典的 t：键在字典里 ⇒ 用户看到的是中文文案
    const zhCn: Record<string, string> = zhCN.setup;
    const msg = setupErrorMessage(forbidden(), (k, fb) => zhCn[k] ?? fb);
    expect(msg).toMatch(/不是权限问题/);
    expect(msg).toMatch(/刷新页面/);
    expect(msg).not.toBe("无权限");
  });

  it("字典缺键时的兜底串：同义英文，且不含硬编码中文（i18n 门禁）", () => {
    const msg = setupErrorMessage(forbidden(), t);
    expect(msg).toMatch(/not a permissions problem/i);
    expect(msg).toMatch(/refresh the page/i);
    // 门禁的 CJK 判定口径：命中即新增硬编码
    expect(msg).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it("非 2003：保留后端原始消息（改密指路等下游正则依赖它）", () => {
    expect(
      setupErrorMessage(new ApiError(2004, "凭证无效", null, 401, "r"), t),
    ).toBe("凭证无效");
  });

  it("非 ApiError：String(e)，与改动前的向导口径一致", () => {
    // String(new Error) 自带 "Error: " 前缀是 JS 既定行为；改动前的两个
    // 调用点用的也是 String(e)，这里锁的是「不悄悄换口径」。
    expect(setupErrorMessage(new Error("boom"), t)).toBe("Error: boom");
  });
});
