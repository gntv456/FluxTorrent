"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, ApiError } from "@/lib/api-client";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { BTN_LG_SKY } from "@/lib/ui-classes";
import { AuthCanvas } from "@/components/auth-canvas";

/** P2 触点 #24：自助解封（首次宽恕，0226；0576 改令牌认人）。
 *  被封账号凭封禁通知邮件里的一次性链接（/self-unban?token=…）进入本页，
 *  点一下即解封一次；用掉后只能走申诉通道。前提：站长已开
 *  self_unban_cooldown_hours > 0，否则封禁邮件里根本不会带链接。
 *  旧口径「先登录再解封」对被封账号不可达（登录口过滤 status<2）。
 *
 *  2026-10-18 对齐样图 § 账户与认证：改用认证画布；顺带换掉一批已不存在的
 *  旧令牌类（text-muted / bg-[var(--panel)] / bg-[var(--accent)]）——
 *  那些类在当前样式表里没有定义，主按钮此前渲染成透明底。 */

export default function SelfUnbanPage() {
  const { dict } = useI18n();
  const [token, setToken] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  // 挂载后读 ?token=（SSR 阶段没有 window；不用 useSearchParams——它会要求
  // 调用方包 Suspense，同 useGameTab / shj-atlas 口径）
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("token");
    setToken(t && /^[A-Za-z0-9_]+$/.test(t) ? t : "");
  }, []);

  async function unban() {
    if (busy || !token) return;
    setBusy(true);
    setMsg("");
    try {
      await api.post("/api/v1/auth/self-unban", { token });
      setDone(true);
      setMsg(dict.selfUnban.done);
      // 令牌已焚：从地址栏摘掉，别留在历史记录里
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname,
      );
    } catch (e) {
      setMsg(
        e instanceof ApiError
          ? apiErrorMessage(dict, e)
          : dict.common.networkError,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCanvas
      title={dict.selfUnban.title}
      heroTag={dict.selfUnban.heroTag}
      heroDesc={dict.selfUnban.heroDesc}
      badge={dict.selfUnban.badge}
      notice={dict.selfUnban.note}
      foot={dict.selfUnban.closedHint}
    >
      <div className="flex flex-col gap-3">
        {msg && (
          <p
            role={done ? "status" : "alert"}
            className={`rounded-[var(--r-md)] px-3 py-2 text-sm ${
              done
                ? "bg-mint/10 text-mint-deep"
                : "bg-danger/5 text-[var(--danger-text)]"
            }`}
          >
            {msg}
          </p>
        )}
        {token === "" && (
          <p role="alert" className="text-sm text-sub">
            {dict.selfUnban.noToken}
          </p>
        )}
        {!done && token && (
          <button
            type="button"
            onClick={() => void unban()}
            disabled={busy || !token}
            className={BTN_LG_SKY}
          >
            {busy ? dict.selfUnban.busy : dict.selfUnban.btn}
          </button>
        )}
        {done && (
          <Link href="/login" className={BTN_LG_SKY}>
            {dict.selfUnban.doneLogin}
          </Link>
        )}
      </div>
      <div className="auth-card__links">
        {!done && <Link href="/login">{dict.forgot.backToLogin}</Link>}
        {/* IA 路由普查（2026-12-22）：本页此前只有「返回登录」一个出口——
            被封用户回到登录页还是登不进来，页脚文案让他「申诉」却没给路。
            补与登录页辅助链接同款的两条出路；文案复用 dict.login 现成键。 */}
        <Link href="/appeals">{dict.login.appealLink}</Link>
        <Link href="/ban-log">{dict.login.bannedLog}</Link>
      </div>
    </AuthCanvas>
  );
}
