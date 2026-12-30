"use client";

import { BTN_LG_SKY, INPUT_LG } from "@/lib/ui-classes";
import { apiErrorMessage, useI18n } from "@/i18n/client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getRegisterMode } from "@/lib/use-register-mode";
import { api, ApiError } from "@/lib/api-client";
import { AuthCanvas } from "@/components/auth-canvas";

/** 申请制入站页（0227，P2 触点 #3，UNIT3D application 口径）：
 *  站长开启 application_signup=open 后生效；匿名提交举证，staff 人审，
 *  通过自动发绑定邮箱的邀请码（邮件通知）。通道关闭时整页降级提示。
 *
 *  2026-10-18 对齐样图 § 账户与认证：改用认证画布（本页此前匿名根本
 *  到不了——middleware 只放行登录/注册/找回/重置/邮箱验证，/apply 被
 *  弹回登录；已在 PUBLIC_PATHS 补上）。字段补样图的四处提示。 */

export default function ApplyPage() {
  const { dict } = useI18n();
  const [open, setOpen] = useState<boolean | null>(null);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [proofLinks, setProofLinks] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getRegisterMode<{ application_signup?: string }>()
      .then((r) => setOpen(r.application_signup === "open"))
      .catch(() => setOpen(false));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    setOkMsg(null);
    try {
      const r = await api.post<{ note: string }>("/api/v1/apply", {
        username: username.trim(),
        email: email.trim(),
        proof_links: proofLinks.trim(),
        reason: reason.trim(),
      });
      setOkMsg(r.note);
    } catch (err) {
      setMsg(
        err instanceof ApiError
          ? apiErrorMessage(dict, err)
          : dict.common.networkError,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCanvas
      title={dict.apply.title}
      heroTag={dict.apply.heroTag}
      heroDesc={dict.apply.heroDesc}
      badge={open ? dict.apply.badge : undefined}
      notice={open ? dict.apply.notice : undefined}
    >
      {open === null ? (
        <p role="status">{dict.common.loading}</p>
      ) : !open ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-sub">{dict.apply.closedNote}</p>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm text-sub">{dict.apply.usernameLabel}</span>
            <input
              value={username}
              autoComplete="username"
              onChange={(e) => setUsername(e.target.value)}
              required
              minLength={3}
              maxLength={24}
              className={INPUT_LG}
            />
            <span className="text-xs text-sub">{dict.apply.usernameHint}</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm text-sub">{dict.apply.emailLabel}</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className={INPUT_LG}
            />
            <span className="text-xs text-sub">{dict.apply.emailHint}</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm text-sub">{dict.apply.proofLabel}</span>
            <textarea
              value={proofLinks}
              onChange={(e) => setProofLinks(e.target.value)}
              required
              rows={3}
              className={INPUT_LG}
            />
            <span className="text-xs text-sub">{dict.apply.proofHint}</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm text-sub">{dict.apply.reasonLabel}</span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              minLength={20}
              rows={4}
              className={INPUT_LG}
            />
            <span className="text-xs text-sub">{dict.apply.reasonHint}</span>
          </label>
          {msg && (
            <p role="alert" className="text-sm text-[var(--danger-text)]">
              {msg}
            </p>
          )}
          {okMsg && (
            <p role="status" className="text-sm text-[var(--success-text)]">
              {okMsg}
            </p>
          )}
          <button type="submit" disabled={busy} className={BTN_LG_SKY}>
            {busy ? dict.apply.busy : dict.apply.submit}
          </button>
        </form>
      )}
      <div className="auth-card__links">
        <Link href="/login">{dict.apply.backToLogin}</Link>
      </div>
    </AuthCanvas>
  );
}
