"use client";

import { BTN_LG_SKY, INPUT_LG } from "@/lib/ui-classes";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  api,
  setSessionCookie,
  hasSessionCookie,
  ApiError,
} from "@/lib/api-client";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { AuthCanvas } from "@/components/auth-canvas";

/** 重置表单（useSearchParams 需 Suspense 包裹） */
function ResetForm() {
  const { dict } = useI18n();
  const router = useRouter();
  const search = useSearchParams();
  const token = search.get("token") ?? "";
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const confirmation = useRef<HTMLInputElement>(null);
  const timer = useRef<number | null>(null);

  // 兜底：已登录访问重置页直接回资源库
  useEffect(() => {
    if (hasSessionCookie()) router.replace("/torrents");
  }, [router]);
  // 卸载时清理跳转定时器，避免在已离开页面后触发路由跳转
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOkMsg(null);
    if (newPassword !== confirm) {
      setError(dict.reset.mismatch);
      confirmation.current?.focus();
      confirmation.current?.select();
      return;
    }
    setBusy(true);
    try {
      await api.post("/api/v1/auth/password/reset", {
        token: token.trim(),
        new_password: newPassword,
      });
      setOkMsg(dict.reset.success);
      setDone(true);
      // 2 秒后跳登录页用新密码登录（卸载时由上方 effect 清理）
      timer.current = window.setTimeout(
        () => router.push("/login"),
        2000,
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setError(apiErrorMessage(dict, err));
      } else {
        setError(dict.common.networkError);
      }
    } finally {
      setBusy(false);
    }
  }

  const inputCls =
    INPUT_LG;

  if (!token) {
    return (
      <div className="flex w-full flex-col items-center gap-3">
        <p role="alert" className="text-sm text-[var(--danger-text)]">
          {dict.reset.noToken}
        </p>
        <Link href="/forgot" className="font-bold text-[var(--text-brand)]">
          {dict.reset.backToForgot}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex w-full flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-sm text-sub">{dict.reset.token}</span>
        <input
          value={token}
          readOnly
          className={`${inputCls} num bg-[var(--surface-sunken)]`}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm text-sub">{dict.reset.newPassword}</span>
        <input
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          autoComplete="new-password"
          required
          minLength={8}
          className={inputCls}
        />
        <span className="text-xs text-sub">{dict.reset.passwordHint}</span>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm text-sub">{dict.reset.confirmPassword}</span>
        <input
          type="password"
          value={confirm}
          ref={confirmation}
          aria-invalid={error === dict.reset.mismatch}
          aria-describedby={error === dict.reset.mismatch ?
            "reset-error" : undefined}
          onChange={(e) => {
            setConfirm(e.target.value);
            if (error === dict.reset.mismatch) setError(null);
          }}
          autoComplete="new-password"
          required
          minLength={8}
          className={inputCls}
        />
        <span className="text-xs text-sub">{dict.reset.confirmHint}</span>
      </label>
      {error && (
        <p id="reset-error" role="alert"
          className="text-sm text-[var(--danger-text)]">
          {error}
        </p>
      )}
      {okMsg && (
        <p role="status" className="text-sm text-[var(--success-text)]">
          {okMsg}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || done}
        aria-busy={busy}
        className={BTN_LG_SKY}
      >
        {busy ? dict.reset.busy : dict.reset.submit}
      </button>
    </form>
  );
}

/** 密码重置落地页：/reset?token=…（邮件链接直达，对接 POST /auth/password/reset） */
export default function ResetPage() {
  const { dict } = useI18n();
  return (
    <AuthCanvas
      title={dict.reset.title}
      desc={dict.reset.subtitle}
      heroTag={dict.reset.heroTag}
      heroDesc={dict.reset.heroDesc}
      notice={dict.reset.notice}
    >
      <Suspense fallback={<div className="h-[280px]" aria-hidden />}>
        <ResetForm />
      </Suspense>
      <div className="auth-card__links">
        <span>
          {dict.reset.remembered}{" "}
          <Link href="/login">{dict.reset.backToLogin}</Link>
        </span>
      </div>
    </AuthCanvas>
  );
}
