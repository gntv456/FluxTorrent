import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { zhCN } from "@/i18n/zh-CN";

/** V-08 受限会话守卫（2026-12-17 论坛主题页实例）：高危账号未开两步验证时
 *  详情口回 400，页面二次探测把它当后端故障抛进全站错误页。守卫要在取数前
 *  拦下并给出「去开两步验证」的出口；判据取 /me/overview 的 twofa_restricted
 *  （放行清单内的权威声明），不解析错误文案。 */

vi.mock("@/i18n/server", () => ({
  getDict: async () => ({
    dict: zhCN,
    locale: "zh-CN",
    currency: "魔力",
  }),
}));

import { api, ApiError } from "@/lib/api-client";
import { getMeOverview, requireActiveSession } from "@/components/session-gate";

// React cache() 在 RSC 请求上下文之外不记忆化（两次调用各执行一次），
// 所以这里不必 resetModules：每个用例 spyOn 一次即可，上一例的标志不会串味。
beforeEach(() => {
  vi.restoreAllMocks();
});

describe("受限会话守卫", () => {
  it("受限：返回引导块（含原因与安全设置出口）", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ twofa_restricted: true });
    const node = await requireActiveSession();
    expect(node).not.toBeNull();
    // 引导块要说出原因并给出口：复用页顶横幅同一组文案
    const html = renderToStaticMarkup(node as React.ReactElement);
    expect(html).toContain(zhCN.security2fa.requiredBanner);
    expect(html).toContain('href="/my?tab=security"');
  });

  it("未受限：放行（null），页面照常取数", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ twofa_restricted: false });
    expect(await requireActiveSession()).toBeNull();
  });

  it("字段缺失（旧版后端 / 匿名）：放行", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ username: "x" });
    expect(await requireActiveSession()).toBeNull();
  });

  it("overview 取不到（401/网络）：放行，交页面原有的 401/404 口径", async () => {
    vi.spyOn(api, "get").mockRejectedValue(new Error("boom"));
    expect(await requireActiveSession()).toBeNull();
  });

  it("只打放行清单内的 /me/overview，且引导态不再取别的接口", async () => {
    const spy = vi.spyOn(api, "get").mockResolvedValue({
      twofa_restricted: true,
    });
    await requireActiveSession();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]?.[0]).toBe("/api/v1/me/overview");
  });
});

/** getMeOverview 是 (main)/layout 的侧栏摘要与受限横幅的共用取数源。
 *  布局原来的写法是 `api.get(...).catch(() => null)`——失败回 null 是契约
 *  （未登录/接口挂了不能让整站布局一起崩），搬进共享函数后必须原样保留。 */
describe("getMeOverview（布局与守卫的共用源）", () => {
  it("成功：原样返回 overview", async () => {
    const ov = { username: "u", twofa_restricted: false };
    vi.spyOn(api, "get").mockResolvedValue(ov);
    expect(await getMeOverview()).toEqual(ov);
  });

  it("取不到：回 null 而不是抛（布局不崩）", async () => {
    vi.spyOn(api, "get").mockRejectedValue(new ApiError(2001, "未登录"));
    expect(await getMeOverview()).toBeNull();
  });
});

/** 用户主页取数段的等价性（接守卫腾行数时把
 *  `let x; try { x = await … } catch (e) { 404→notFound(); else throw }`
 *  改成了 `await ….catch(e => { 404→notFound(); else throw })`）。
 *  notFound() 靠抛异常实现——在 .catch 回调里抛出必须冒泡，被吞就成了
 *  「页面带着 undefined 渲染」而不是 404。页面本身带 CSS import 进不了单测
 *  （vitest.config：app/ 由 e2e 覆盖），这里用同构的最小结构钉这条语义。 */
function notFound(): never {
  throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
}

describe("Promise.all().catch() 取数段的 404 分流", () => {
  function load(fail: unknown) {
    return Promise.all([Promise.reject(fail), Promise.resolve(1)]).catch(
      (e: unknown) => {
        if (e instanceof ApiError && e.status === 404) notFound();
        throw e;
      },
    );
  }

  it("404 → notFound 抛出的异常冒泡到调用方，不被同一个 catch 吞掉", async () => {
    const e = new ApiError(2004, "不存在", undefined, 404);
    await expect(load(e)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("非 404 → 原错误对象原样冒泡", async () => {
    const boom = new ApiError(1000, "服务异常", undefined, 500);
    await expect(load(boom)).rejects.toBe(boom);
  });
});
