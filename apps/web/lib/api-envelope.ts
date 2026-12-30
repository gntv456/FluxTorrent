import type { ApiEnvelope } from "@fluxtorrent/domain-types";
import { ApiError } from "./api-error";
import { netMsg } from "./net-msg";

/** 写入只有 HTTP 和业务码都成功时才能触发刷新。错误信封保留业务信息。 */
export async function readEnvelope<T>(
  res: Response,
  lang: string | undefined,
): Promise<ApiEnvelope<T>> {
  const type = res.headers.get("content-type") ?? "";
  let body: ApiEnvelope<T> | null = null;
  if (/^application\/(?:[\w.+-]+\+)?json\b/i.test(type)) {
    try {
      body = await res.json();
    } catch (e) {
      // 读响应体期间的取消仍由调用方处理，不能变成“服务器出错”。
      const name = (e as { name?: string } | null)?.name;
      if (name === "AbortError" || name === "TimeoutError") throw e;
    }
  }
  const id = typeof body?.request_id === "string" && body.request_id
    ? body.request_id : res.headers.get("x-request-id") ?? undefined;
  const fallback = () =>
    netMsg(lang, "httpServerError").replace("{status}", String(res.status));
  const failed = res.ok === false || res.status < 200 || res.status >= 300;
  if (
    !body || !Number.isSafeInteger(body.code) ||
    (body.code === 0 && failed)
  ) {
    throw new ApiError(1000, fallback(), undefined, res.status, id);
  }
  if (body.code !== 0) {
    const message = typeof body.message === "string" && body.message
      ? body.message : fallback();
    throw new ApiError(body.code, message, body.data, res.status, id);
  }
  return body;
}
