"use client";

import { BTN_LG_SKY, PANEL_LG_COL } from "@/lib/ui-classes";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, ApiError } from "@/lib/api-client";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { CheatAppealBox } from "@/components/cheat-appeal-box";
import { PageHeader } from "@/components/ui/page-header";
import {
  AppealRows,
  type AppealRow,
} from "@/components/appeal-records";


interface Captcha {
  captcha_id: string;
  question: string;
}

/**
 * 申诉通道（NexusPHP complains.php 口径）：提交申诉 + 我的申诉记录。
 * 未登录（含被封禁用户）可凭「用户名 + 图形验证码」提交封禁申诉（P0 修复）；
 * 已登录用户提交任意类型申诉。
 */
export default function AppealsPage() {
  const { dict, locale } = useI18n();
  const [rows, setRows] = useState<AppealRow[] | null>(null);
  const [kind, setKind] = useState("ban");
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 未登录（被封）申诉字段
  const [guest, setGuest] = useState(false);
  const [username, setUsername] = useState("");
  const [captcha, setCaptcha] = useState<Captcha | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState("");

  const refreshCaptcha = useCallback(async () => {
    setCaptcha(null);
    try {
      setCaptcha(await api.get<Captcha>("/api/v1/auth/captcha"));
    } catch {
      /* 限流时保留 null，提交会被后端校验拦下 */
    }
  }, []);

  useEffect(() => {
    // 尝试拉取自己的申诉记录：被封/未登录会 401/403，转入游客封禁申诉模式
    (async () => {
      try {
        setRows(await api.get<AppealRow[]>("/api/v1/me/appeals"));
      } catch {
        setGuest(true);
        refreshCaptcha();
      }
    })();
  }, [refreshCaptcha]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setOkMsg(null);
    try {
      const payload: Record<string, unknown> = { kind, body: body.trim() };
      if (guest) {
        payload.username = username.trim();
        payload.captcha_id = captcha?.captcha_id ?? "";
        payload.captcha_answer = captchaAnswer ? Number(captchaAnswer) : 0;
      }
      await api.post("/api/v1/appeals", payload);
      setOkMsg(dict.appeals.submitOk);
      setBody("");
      setCaptchaAnswer("");
      if (guest) refreshCaptcha();
    } catch (e2) {
      setMsg(
        e2 instanceof ApiError
          ? (apiErrorMessage(dict, e2))
          : dict.common.networkError,
      );
      if (guest) refreshCaptcha();
    } finally {
      setBusy(false);
    }
  }

  const inputCls =
    "min-h-[44px] rounded-[var(--r-sm)] border border-line bg-cloud px-3 text-sm outline-none focus:border-sky";
  const kinds: [string, string][] = [
    ["ban", dict.appeals.kindBan],
    ["hr", dict.appeals.kindHr],
    ["warn", dict.appeals.kindWarn],
    ["other", dict.appeals.kindOther],
  ];

  return (
    <main
      id="main-content"
      className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4"
    >
      <PageHeader
        eyebrow={dict.appeals.eyebrow}
        title={dict.appeals.title}
        sub={dict.appeals.subtitle}
        aside={
          <span className="sticker">{dict.appeals.sla}</span>
        }
      />

      <form
        onSubmit={submit}
        className={PANEL_LG_COL}
      >
        {guest ? (
          <p className="rounded-[var(--r-sm)] bg-cloud p-2 text-xs text-sub">
            {dict.appeals.guestHint}
          </p>
        ) : null}
        <label className="flex flex-col gap-1">
          <span className="text-sm text-sub">{dict.appeals.kind}</span>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            className={inputCls}
            disabled={guest}
          >
            {kinds.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          {guest ? (
            <span className="text-xs text-sub">
              {dict.appeals.guestKindLocked}
            </span>
          ) : null}
        </label>
        {guest ? (
          <label className="flex flex-col gap-1">
            <span className="text-sm text-sub">
              {dict.appeals.bannedUsername}
            </span>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              autoComplete="username"
              className={inputCls}
              placeholder={dict.appeals.bannedUsernamePlaceholder}
            />
          </label>
        ) : null}
        <label className="flex flex-col gap-1">
          <span className="text-sm text-sub">{dict.appeals.body}</span>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            required
            minLength={10}
            maxLength={2000}
            rows={5}
            placeholder={dict.appeals.bodyPlaceholder}
            className="min-h-[100px] rounded-[var(--r-sm)] border border-line bg-cloud px-3 py-2 text-sm outline-none focus:border-sky"
          />
        </label>
        {guest ? (
          <label className="flex flex-col gap-1">
            <span className="text-sm text-sub">{dict.appeals.captcha}</span>
            <div className="flex items-center gap-2">
              <span className="min-w-24 rounded-[var(--r-sm)] border border-line bg-cloud px-3 py-2 text-sm font-mono">
                {captcha?.question ?? "…"}
              </span>
              <button
                type="button"
                onClick={refreshCaptcha}
                className="text-xs font-bold text-sky"
                aria-label={dict.appeals.captchaRefresh}
              >
                ↻
              </button>
              <input
                value={captchaAnswer}
                onChange={(e) => setCaptchaAnswer(e.target.value)}
                required
                inputMode="numeric"
                className={`${inputCls} min-w-0 flex-1`}
                placeholder={dict.appeals.captchaAnswer}
              />
            </div>
          </label>
        ) : null}
        {msg && (
          <p role="alert" className="text-sm text-[var(--danger-text)]">
            {msg}
          </p>
        )}
        {okMsg && (
          <p role="status" className="text-sm text-mint">
            {okMsg}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className={BTN_LG_SKY}
        >
          {busy ? dict.appeals.busy : dict.appeals.submit}
        </button>
      </form>

      {/* 作弊处置申诉（0369 M3）：一次性令牌 + 我的作弊申诉 */}
      <CheatAppealBox />

      {!guest && <AppealRows rows={rows} kinds={kinds} />}

      <p className="text-sm text-sub">
        <Link href="/login" className="tapx font-bold text-sky">
          {dict.appeals.backToLogin}
        </Link>
      </p>
    </main>
  );
}
