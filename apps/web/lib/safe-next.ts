/**
 * 登录后跳转目标（`?next=`）的站内收敛。
 *
 * 只接受「站内、相对、路径形态」的值；其余一律回落到默认页。登录页与
 * 注册/激活等会带着 `next` 走的入口共用这一把尺，别在组件里各写一份。
 */

/** 收敛失败时的默认去向。 */
export const DEFAULT_NEXT = "/torrents";

/**
 * `next` 是否可以作为站内跳转目标。
 *
 * 判据（全部满足才放行）：
 * - 以单个 `/` 开头：站内绝对路径；
 * - 不以 `//` 开头：协议相对地址（`//evil.example`）会被浏览器解析成外域；
 * - 不含反斜杠：WHATWG URL 把特殊协议里的 `\` 当 `/`，`/\evil.example`
 *   等价于 `//evil.example`（安全加固 U-06：旧校验只挡了字面量 `//`）；
 * - 不含控制字符与空白：`/\t/evil` 一类在解析时被折叠成 `//evil`；
 * - 长度有上限：防止把整页内容塞进登录跳转。
 */
export function isSafeNextPath(value: string): boolean {
  if (value.length === 0 || value.length > 2048) return false;
  if (!value.startsWith("/")) return false;
  if (value.startsWith("//")) return false;
  // eslint-disable-next-line no-control-regex -- 这里就是要拒绝控制字符
  if (/[\\\u0000-\u0020\u007f]/.test(value)) return false;
  return true;
}

/** 把请求里的 `next` 收敛成可安全跳转的站内路径。 */
export function safeNextPath(raw: string | null | undefined): string {
  const value = raw ?? "";
  return isSafeNextPath(value) ? value : DEFAULT_NEXT;
}
