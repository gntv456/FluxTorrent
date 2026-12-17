import {
  api,
  ApiError,
  CSRF_COOKIE,
  rawFetchHelpers,
} from "@/lib/api-client";

/**
 * 装站向导的写请求 + 错误归一（从 step-site.tsx / setup/page.tsx 共用口径拆出）。
 *
 * 背景（2026-12-17 站长反馈「这啥权限」）：向导的每一次 POST 都带会话 cookie，
 * 首次写之前 api-client 会先来 `GET /me/csrf` 取令牌。站点未装完时这一口曾被
 * 安装闸门拦掉 ⇒ 令牌取不到 ⇒ 改密与「完成安装」都被 csrf_mw 回 403 / 2003
 * 「无权限」。后端已把签发口加进白名单；这里再兜一层，让仍跑在旧镜像上的
 * 站长不至于卡死，并把那句「无权限」换成说得清的提示。
 */

/** 信封码 2003 = 无权限（403 是 HTTP 状态，P-501）。 */
const CODE_FORBIDDEN = 2003;

function hasCsrfCookie(): boolean {
  if (typeof document === "undefined") return true;
  return document.cookie
    .split("; ")
    .some(
      (c) =>
        c.startsWith(`${CSRF_COOKIE}=`) &&
        c.length > CSRF_COOKIE.length + 1,
    );
}

/**
 * 发一次写请求；若被 2003 拒且本地确实没有 CSRF cookie，则强制续期一次再重发。
 *
 * 只重试这一种形态：有 cookie 还 2003 的是真权限问题，重试无意义；
 * 非 2003 的错误原样抛出。续期走 api-client 自己的裸 fetch（不带令牌头），
 * 成功后 `flux_csrf` 落盘，第二次请求由 api-client 照常回填。
 */
export async function postWithCsrfRetry<T>(
  path: string,
  body: unknown,
): Promise<T> {
  try {
    return await api.post<T>(path, body);
  } catch (e) {
    if (
      !(e instanceof ApiError) ||
      e.code !== CODE_FORBIDDEN ||
      hasCsrfCookie()
    ) {
      throw e;
    }
    await rawFetchHelpers.csrf("POST");
    return api.post<T>(path, body);
  }
}

/** 向导里的报错文案：2003 → 说得清的处置提示，其余保留原始消息。
 *  文案走 setup 字典的 `csrfDenied`（四语齐全）；兜底串只在字典缺键时
 *  露出，所以用英文——中文兜底会被 i18n 门禁记成新增硬编码。 */
export function setupErrorMessage(
  e: unknown,
  t: (k: string, fallback: string) => string,
): string {
  if (e instanceof ApiError && e.code === CODE_FORBIDDEN) {
    return t(
      "csrfDenied",
      "Security check failed (missing or expired anti-cross-site " +
        "token). This is not a permissions problem. Refresh the page " +
        "and try again; if it persists, your version still has this " +
        "issue - please upgrade to the latest release.",
    );
  }
  return e instanceof ApiError ? e.message : String(e);
}
