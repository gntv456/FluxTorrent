import { afterEach, describe, expect, it, vi } from "vitest";
import {
  api, ApiError, csrfHeaderAsync, CSRF_HEADER, hasSessionCookie,
  setSessionCookie,
} from "@/lib/api-client";
import { SPARK_EVENT } from "@/lib/spark-event";

const writePath = "/api/v1/attendance/checkin";
const renewPath = "/api/v1/me/csrf";
const success = () => Response.json({ code: 0, data: null });
const changed = vi.fn();

afterEach(() => {
  window.removeEventListener(SPARK_EVENT, changed);
  changed.mockClear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setSessionCookie(false);
  document.cookie = "flux_csrf=; max-age=0; path=/";
  history.replaceState(null, "", "/");
});

describe("首次并发写入", () => {
  it("JSON、下载与原始上传共享一次续期，各自使用新 cookie", async () => {
    let release!: () => void;
    const renewed = new Promise<void>(ok => { release = ok; });
    const fetch = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === renewPath) {
        await renewed;
        document.cookie = "flux_csrf=new; path=/";
        return success();
      }
      expect(new Headers(init?.headers).get(CSRF_HEADER)).toBe("new");
      return path === writePath ? success() : new Response("file");
    });
    vi.stubGlobal("fetch", fetch);
    const writes = Promise.all([
      api.post(writePath),
      api.postBlob("/api/v1/torrents/batch-download"),
      csrfHeaderAsync("PATCH", null),
    ]);
    expect(fetch).toHaveBeenCalledOnce();
    release();
    const [json, file, headers] = await writes;
    expect(json).toBeNull();
    expect(file.data.byteLength).toBe(4);
    expect(headers[CSRF_HEADER]).toBe("new");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("续期超时后放行一次写入，收到拒绝不重发，下次写入重新续期", async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const fetch = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === renewPath) {
        if (++attempts === 1) {
          return new Promise<Response>((_, reject) => {
            init?.signal?.addEventListener("abort", () => reject(Error()));
          });
        }
        document.cookie = "flux_csrf=retry; path=/";
        return success();
      }
      if (new Headers(init?.headers).has(CSRF_HEADER)) return success();
      return Response.json({ code: 2003, message: "拒绝" }, { status: 403 });
    });
    vi.stubGlobal("fetch", fetch);
    const first = expect(api.post(writePath)).rejects.toMatchObject({
      code: 2003, status: 403, message: "拒绝",
    });
    await vi.advanceTimersByTimeAsync(5_000);
    await first;
    expect(fetch.mock.calls.map(c => c[0])).toEqual([renewPath, writePath]);
    await expect(api.post(writePath)).resolves.toBeNull();
    expect(fetch.mock.calls.map(c => c[0])).toEqual([
      renewPath, writePath, renewPath, writePath,
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("响应错误不伪装成功", () => {
  it.each([
    [200, "{"],
    [200, "null"],
    [200, '{"data":{}}'],
    [200, '{"code":"0"}'],
    [500, '{"code":0,"message":"ok","data":{}}'],
  ] as const)("HTTP %i，响应 %s", async (status, raw) => {
    document.cookie = "flux_csrf=valid; path=/";
    window.addEventListener(SPARK_EVENT, changed);
    vi.stubGlobal("fetch", async () => new Response(raw, {
      status,
      headers: { "content-type": "application/json", "x-request-id": "r1" },
    }));
    const err = await api.post(writePath).catch(e => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: 1000, status, requestId: "r1" });
    expect(changed).not.toHaveBeenCalled();
  });

  it("业务失败保留字段级说明与请求标识", async () => {
    const data = [{ field: "name", error: "必填" }];
    vi.stubGlobal("fetch", async () => Response.json({
      code: 1002, message: "校验失败", request_id: "body-id", data,
    }, { status: 400, headers: { "x-request-id": "header-id" } }));
    await expect(api.get("/api/v1/me")).rejects.toMatchObject({
      status: 400, code: 1002, requestId: "body-id",
      message: "校验失败", fields: { name: ["必填"] },
    });
  });

  it.each([
    "/reset", "/email-verify", "/apply", "/offline", "/self-unban",
    "/help", "/setup", "/maintenance", "/p/example",
  ])("公开页面 %s 收到会话错误仍由页面处理", async path => {
    setSessionCookie(true);
    history.replaceState(null, "", path);
    vi.stubGlobal("fetch", async () => Response.json({
      code: 2001, message: "会话已过期",
    }, { status: 401 }));
    await expect(api.get("/api/v1/me")).rejects.toMatchObject({ code: 2001 });
    expect(hasSessionCookie()).toBe(true);
    expect(window.location.pathname).toBe(path);
  });
});
