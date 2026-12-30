"use client";

/**
 * C7-#4 邮箱激活页：邮件链接落点（/auth/email/verify?token=...）。
 * 一次性 token：激活成功提示去登录；过期/已用给「重发」出口。
 *
 * 2026-10-18 对齐样图 § 账户与认证：改用认证画布。卡内按样图排：
 * 状态徽章 + 时效提示条 → 验证按钮 →「或」分隔 → 重发激活邮件
 * （输入框 + 重发）→ 返回登录。占位/按钮换回项目按钮原语
 * （旧版用的 .btn-primary 在样式表里没有定义，主按钮渲染成次按钮）。
 */
import { Suspense, useCallback, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { BTN_LG_SKY, INPUT_LG } from "@/lib/ui-classes";
import { AuthCanvas } from "@/components/auth-canvas";

function VerifyInner() {
  const { dict } = useI18n();
  const sp = useSearchParams();
  const token = sp.get("token") ?? "";
  const [state, setState] = useState<"idle" | "ok" | "already" | "err">(
    "idle",
  );
  const [msg, setMsg] = useState("");
  const [rmsg, setRmsg] = useState("");
  // P-567：注册成功后带 ?email 跳到本页，重发表单直接预填
  const [email, setEmail] = useState(sp.get("email") ?? "");
  const [resent, setResent] = useState(false);
  const [busy, setBusy] = useState(false);

  const verify = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setMsg("");
    try {
      const r = await api.get<{ verified: boolean; already: boolean }>(
        `/api/v1/auth/email/verify?token=${encodeURIComponent(token)}`,
      );
      setState(r.already ? "already" : "ok");
    } catch (e) {
      setState("err");
      setMsg(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [token, busy]);

  const resend = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setResent(false);
    setRmsg("");
    try {
      await api.post("/api/v1/auth/email/resend", { email });
      setResent(true);
    } catch (e) {
      setRmsg(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [email, busy]);

  const resendForm = (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void resend();
      }}
    >
      <label htmlFor="resend-email" className="text-sm text-sub">
        {dict.emailVerify.resendLabel}
      </label>
      <div className="auth-resend">
          <input
            id="resend-email"
            type="email"
            autoComplete="email"
            required
            className={`${INPUT_LG} flex-1`}
            placeholder={dict.emailVerify.emailPh}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            inputMode="email"
          />
          <button
            type="submit"
            className="min-h-[44px] shrink-0 rounded-full border
              border-line bg-[var(--surface-card)] px-4 text-sm font-bold
              text-ink disabled:opacity-40"
            disabled={busy}
            aria-busy={busy}
          >
            {dict.emailVerify.resendBtn}
          </button>
      </div>
      {/* P-110：重发的失败必须有落点。旧版把错误写进 msg，而 msg 只在
          「验证失败」那一支渲染——空手进来（没带 token）的用户点重发，
          限流/未配邮件服务时界面一动不动，像按钮坏了。 */}
      {rmsg && (
        <p role="alert" className="text-sm text-[var(--danger-text)]">
          {rmsg}
        </p>
      )}
      {resent && (
        <p role="status" className="text-xs text-sub">
          {dict.emailVerify.resentNote}
        </p>
      )}
    </form>
  );

  return (
    <AuthCanvas
      title={dict.emailVerify.title}
      heroTag={dict.emailVerify.heroTag}
      heroDesc={dict.emailVerify.heroDesc}
      badge={state === "idle" ? dict.emailVerify.badge : undefined}
      notice={
        state !== "idle" ? undefined : token
          ? fmt(dict.emailVerify.intro, { hours: 48 })
          : dict.emailVerify.noTokenHint
      }
    >
      <div className="flex flex-col gap-3">
        {state === "idle" && token && (
          <button
            type="button"
            className={BTN_LG_SKY}
            disabled={busy}
            aria-busy={busy}
            onClick={() => void verify()}
          >
            {dict.emailVerify.verifyBtn}
          </button>
        )}
        {state === "idle" && !token && resendForm}
        {state === "ok" && (
          <p role="status" className="text-sm">
            {dict.emailVerify.okPrefix}
            <Link className="font-bold text-[var(--text-brand)]" href="/login">
              {dict.emailVerify.okLink}
            </Link>
            {dict.emailVerify.okSuffix}
          </p>
        )}
        {state === "already" && (
          <p role="status" className="text-sm">
            {dict.emailVerify.alreadyPrefix}
            <Link className="font-bold text-[var(--text-brand)]" href="/login">
              {dict.emailVerify.alreadyLink}
            </Link>
            {dict.emailVerify.alreadySuffix}
          </p>
        )}
        {state === "err" && (
          <div className="flex flex-col gap-3">
            <p role="alert" className="text-sm text-[var(--danger-text)]">
              {msg}
            </p>
            <p className="text-xs text-sub">{dict.emailVerify.expiredHint}</p>
            {resendForm}
          </div>
        )}
        {/* 「或」分隔（样图：一键验证 / 重发激活并排两条路） */}
        {state === "idle" && token && (
          <>
            <p className="auth-card__or">{dict.emailVerify.or}</p>
            {resendForm}
          </>
        )}
      </div>
      {(state === "idle" || state === "err") && (
        <div className="auth-card__links">
          <Link href="/login">{dict.forgot.backToLogin}</Link>
        </div>
      )}
    </AuthCanvas>
  );
}

export default function EmailVerifyPage() {
  return (
    <Suspense
      fallback={
        <p className="py-12 text-center text-sm text-sub">…</p>
      }
    >
      <VerifyInner />
    </Suspense>
  );
}
