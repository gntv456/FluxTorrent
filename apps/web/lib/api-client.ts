import type { Page, PageParams } from "@fluxtorrent/domain-types";
import { LOCALE_COOKIE } from "@/i18n/config";
import { ApiError, isRetryableNetError } from "@/lib/api-error";

export { ApiError, isRetryableNetError };
import { apiServerBase } from "@/lib/api-upstream";
import { blobRequest } from "@/lib/blob-error";
import { readEnvelope } from "@/lib/api-envelope";
import { netMsg } from "@/lib/net-msg";
import { maybeNotifyAvatarChanged } from "@/lib/avatar-event";
import { maybeNotifyMailUnreadChanged } from "@/lib/mail-event";

export { netMsg };

/**
 * 统一 API 客户端（方案 §8.3.2：组件内禁止裸 fetch）。
 * 双地址：服务端 RSC 用内网直连（API_SERVER_URL），浏览器用公开地址（NEXT_PUBLIC_API_URL）。
 */

/** 浏览器侧：登录/登出时同步会话标记 cookie（12h，与 JWT 24h 保守对齐）。
 *  安全收敛（P1）：token 已不再进 localStorage/JS 可读 cookie——登录接口经
 *  Set-Cookie 下发 HttpOnly flux_token（根路径 /），浏览器 fetch 自动携带；
 *  flux.session 仅为 middleware 存在性标记；服务端 RSC 需要转发 Bearer 时，
 *  由 Next rewrites 转发的请求同样自动带 flux_token cookie（api 侧
 *  require_auth 已接受 Cookie 凭证，见 token_from_request）。 */
export const SESSION_COOKIE = "flux.session";

/** 与 middleware 的 PUBLIC_PATHS 对齐；公开页面的 401 交调用方处理。 */
const ANON_PAGES = [
  "/login", "/register", "/forgot", "/reset", "/email-verify",
  "/apply", "/offline", "/appeals", "/ban-log", "/self-unban",
  "/rules", "/faq", "/help", "/setup", "/maintenance",
];

function handleExpiredSession(path: string) {
  if (typeof window === "undefined" || !hasSessionCookie()) return;
  const { pathname, search } = window.location;
  if (
    path.startsWith("/api/v1/auth/") || pathname.startsWith("/p/") ||
    ANON_PAGES.includes(pathname)
  ) return;
  setSessionCookie(false);
  const next = encodeURIComponent(pathname + search);
  window.location.assign(`/login?next=${next}&expired=1`);
}

/** CSRF 双提交 cookie 名（后端 csrf.rs 的契约，后端改这里要同步）。 */
export const CSRF_COOKIE = "flux_csrf";
/** CSRF 请求头名（与后端 CSRF_HEADER 同源）。 */
export const CSRF_HEADER = "x-csrf-token";

/** 浏览器侧：读 flux_csrf cookie（双提交模式要求它**非** HttpOnly——
 *  前端要能读出来放进请求头，服务端比对 cookie 与 header 是否逐字相等）。 */
export function csrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(
    new RegExp("(?:^|;\\s*)" + CSRF_COOKIE + "=([^;]+)"),
  );
  return m ? decodeURIComponent(m[1]) : null;
}

// /me/csrf 会轮换 cookie。同一浏览器上下文内并发首写必须共用一次续期。
let renewing: Promise<void> | undefined;
async function renewCsrf(bearer: string | null) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5_000);
  try {
    await fetch(`${baseUrl()}/api/v1/me/csrf`, {
      credentials: "same-origin",
      cache: "no-store",
      signal: ctrl.signal,
      headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
    });
  } catch {
    // 无 cookie 时仍只发送一次业务请求，由后端判定是否需登录或拒绝。
  } finally {
    clearTimeout(timer);
  }
}

export async function csrfHeaderAsync(
  method: string | undefined,
  bearer: string | null,
): Promise<Record<string, string>> {
  const m = (method ?? "").toUpperCase();
  if (m === "" || m === "GET" || m === "HEAD" || m === "OPTIONS") return {};
  const t = csrfToken();
  if (t) return { [CSRF_HEADER]: t };
  // 服务端 RSC 走 Bearer 直连、不带会话 cookie，闸本身不会触发
  if (typeof window === "undefined") return {};
  renewing ??= renewCsrf(bearer).finally(() => { renewing = undefined; });
  await renewing;
  const fresh = csrfToken();
  return fresh ? { [CSRF_HEADER]: fresh } : {};
}

/** 登录态判定（P1 收敛）：token 已 HttpOnly 化（flux_token，根路径 /），
 *  JS 不可读；浏览器侧以 flux.session 标记 cookie 判断。 */
export function hasSessionCookie(): boolean {
  if (typeof document === "undefined") return false;
  const prefix = `${SESSION_COOKIE}=`;
  return document.cookie.split(";").some(part => {
    const cookie = part.trim();
    return cookie.startsWith(prefix) && cookie.length > prefix.length;
  });
}

/** ttl 传登录响应里那枚票的剩余秒数（见 lib/session-ttl）：「记住登录」
 * 时标记必须跟着票一起长，否则 middleware 会在 12h 后把还持有有效票的人
 * 当游客。缺省仍是 12h 保守口径，其余调用点行为不变。 */
export function setSessionCookie(loggedIn: boolean, ttl?: number): void {
  if (typeof document === "undefined") return;
  if (loggedIn) {
    document.cookie =
      `${SESSION_COOKIE}=1; path=/; max-age=${ttl ?? 43200}; samesite=lax`;
  } else {
    document.cookie = `${SESSION_COOKIE}=; path=/; max-age=0; samesite=lax`;
  }
}

export function baseUrl(): string {
  if (typeof window === "undefined") {
    // 服务端（RSC/容器内）：直连 api 服务（单源见 api-upstream.ts）
    return apiServerBase();
  }
  // 浏览器：同源相对路径，经 Next rewrites 转发（免 CORS、免暴露 API 端口）
  return process.env.NEXT_PUBLIC_API_URL ?? "";
}

/** 浏览器侧：读语言 Cookie → Accept-Language，后端错误消息按语言返回 */
export function acceptLanguage(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const m = document.cookie.match(
    new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]+)`),
  );
  return m ? decodeURIComponent(m[1]) : undefined;
}

export const rawFetchHelpers = {
  base: baseUrl,
  lang: acceptLanguage,
  csrf: (method?: string) => csrfHeaderAsync(method, null),
};

async function request<T>(
  path: string,
  init?: RequestInit,
  /** 分页头回收袋（见 pagedGet）：调用方给一个空壳，这里回填。 */
  meta?: { total?: number | null; hasMore?: boolean; facets?: string | null },
): Promise<T> {
  // 凭证（P1 收敛）：token 不再进 localStorage。浏览器依赖登录时 Set-Cookie 的
  // HttpOnly flux_token（同源 rewrites 转发，fetch 默认同源携带 cookie）；
  // 服务端 RSC 走 API_SERVER_URL 跨源直连，cookie 不随行——改为显式转发
  // 入站请求的 flux_token。
  let bearer: string | null = null;
  if (typeof window === "undefined") {
    const { cookies } = await import("next/headers");
    const store = await cookies();
    bearer = store.get("flux_token")?.value ?? null;
  }
  const lang = acceptLanguage();
  // revalidate（P1-2 布局缓存）：仅服务端 RSC 且调用方显式传值时用
  // Next data cache（next.revalidate 与 cache:'no-store' 互斥，二选一）。
  // 默认仍 no-store——页面自身数据绝不过期。浏览器侧忽略 revalidate。
  const serverCache =
    typeof window === "undefined" &&
    (init as { next?: { revalidate?: number } } | undefined)?.next?.revalidate;
  // P-689 请求超时（浏览器侧 30s）：公网链路抖动时 fetch 会悬挂几十秒，
  // 调用方的 busy 态永远不复位——用户看到的就是「按钮一直转圈」。
  // 超时归一化为网络错误（catch 分支会复位表单并提示重试）。
  // 调用方自带 signal 时以调用方为准；SSE/上传等长请求不受影响
  //（它们不走本函数或显式传 signal——见 message_stream/upload 的裸 fetch）。
  let signal = init?.signal ?? undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (!signal && typeof window !== "undefined") {
    const ctrl = new AbortController();
    timer = setTimeout(() => ctrl.abort(), 30_000);
    signal = ctrl.signal;
  }
  try {
  const res = await fetch(`${baseUrl()}${path}`, {
    ...init,
    signal,
    headers: {
      "Content-Type": "application/json",
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...(lang ? { "Accept-Language": lang } : {}),
      // CSRF 双提交：写方法回填 token（服务端 csrf_mw 比对 cookie/header）
      ...(await csrfHeaderAsync(init?.method, bearer)),
      ...init?.headers,
    },
    ...(serverCache ? {} : { cache: "no-store" as const }),
  });
  const body = await readEnvelope<T>(res, lang);
  // 分页头（X-Total-Count / X-Has-More）：部分列表接口把总数放在响应头里
  // 而不是改 body 形状（body 形状被多个消费方共享，改了就打断它们）。
  if (meta) {
    const tc = res.headers.get("x-total-count");
    meta.total = tc === null ? null : Number(tc);
    meta.hasMore = res.headers.get("x-has-more") === "1";
    meta.facets = res.headers.get("x-facets");
  }
  // 成功的写操作通知顶栏刷新余额、头像或未读数。spark-event 是客户端模块，
  // 从也供 RSC 使用的 API 客户端动态加载。
  if (typeof window !== "undefined") {
    const { maybeNotifySparkChanged } = await import("@/lib/spark-event");
    maybeNotifySparkChanged(path, init?.method);
    maybeNotifyAvatarChanged(path, init?.method);
    maybeNotifyMailUnreadChanged(path, init?.method);
  }
  return body.data;
  } catch (e) {
    if (e instanceof ApiError && e.code === 2001) handleExpiredSession(path);
    throw e;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** 二进制下载与写入共用 blobRequest 的会话、CSRF 和错误处理。 */
async function requestBlob(path: string): Promise<ArrayBuffer> {
  return (await blobRequest(path)).data;
}

export const api = {
  /** revalidate（可选，P1-2）：服务端 RSC 的跨请求缓存秒数（Next data
   *  cache）；浏览器侧忽略。仅布局级「每页都取、允许短陈旧」的数据
   *  （site-profile / menu-items）传值，页面自身数据保持 no-store。 */
  get: <T>(path: string, revalidate?: number) =>
    request<T>(
      path,
      revalidate !== undefined && typeof window === "undefined"
        ? { next: { revalidate } }
        : undefined,
    ),
  getBlob: (path: string) => requestBlob(path),
  /** POST 取字节（批量收种）：CSRF 续期与失败归一与 GET 同一条路 */
  postBlob: (path: string, body?: unknown) =>
    blobRequest(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    }),
  post: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: "POST", body: JSON.stringify(data ?? {}) }),
  put: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: "PUT", body: JSON.stringify(data ?? {}) }),
  patch: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: "PATCH", body: JSON.stringify(data ?? {}) }),
  del: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: "DELETE", body: JSON.stringify(data) }),
  /** "PUT /api/v1/xxx {json}" 快捷调用（content-manage 内部用） */
  call: <T>(spec: string): Promise<T> => {
    const m = spec.match(/^(GET|POST|PUT|DELETE) (\S+)(?: (\{.*\}))?$/);
    if (!m) throw new ApiError(1002, "invalid call spec");
    const [, method, path, body] = m;
    return request<T>(path, {
      method,
      ...(body ? { body } : {}),
    });
  },
};

/** 分页 GET 回传总数/HasMore/X-Facets；init 可带 AbortSignal。旧消费方不变。 */
export async function pagedGet<T>(
  path: string, init?: RequestInit, facetsOut?: { value?: string | null },
): Promise<{ items: T[]; total: number | null; hasMore: boolean }> {
  const meta = {
    total: null as number | null, hasMore: false,
    facets: null as string | null,
  };
  const items = await request<T[]>(path, init, meta);
  if (facetsOut) facetsOut.value = meta.facets;
  return { items, total: meta.total, hasMore: meta.hasMore };
}

/** 游标分页列表 */
export async function paged<T, P extends Page<T> = Page<T>>(
  resource: string,
  params: PageParams & Record<string, string | number | boolean | undefined>,
): Promise<P> {
  const qs = new URLSearchParams();
  if (params.cursor) qs.set("cursor", params.cursor);
  if (params.limit) qs.set("limit", String(params.limit));
  for (const [k, v] of Object.entries(params)) {
    if (["cursor", "limit"].includes(k) || v === undefined) continue;
    qs.set(k, String(v));
  }
  return request<P>(`${resource}?${qs.toString()}`);
}
