"use client";

import { BTN_SM_DANGER } from "@/lib/ui-classes";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api-client";
import { encodeQr } from "@/lib/qr-matrix";
import { useI18n, apiErrorMessage } from "@/i18n/client";

const PW_INPUT_CLS =
  "w-40 rounded-[var(--r-sm)] border border-line " +
  "bg-[var(--surface-card)] px-2 py-1 text-sm";

/**
 * 把文本编成二维码画成 SVG（零依赖编码器见 lib/qr-*.ts）。
 *
 * 颜色固定黑/白、不跟主题：ISO 18004 规定深色模块须明显暗于浅色模块，
 * 夜间主题若反相成浅码深底，多数验证器读不出。白底同时充当静区。
 */
function QrCodeSvg({ text, label }: { text: string; label: string }) {
  const matrix = useMemo(() => encodeQr(text), [text]);
  const n = matrix.length;
  const quiet = 4;
  const side = n + quiet * 2;
  let cells = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) cells += `M${c + quiet} ${r + quiet}h1v1h-1z`;
    }
  }
  return (
    <svg
      viewBox={`0 0 ${side} ${side}`}
      width={176}
      height={176}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className="rounded-[var(--r-sm)]"
      // design-cov-exempt: 二维码黑白由 ISO 18004 规定，不随主题
      style={{ background: "#ffffff", color: "#000000" }}
    >
      <path d={cells} fill="currentColor" />
    </svg>
  );
}

/** 安全中心 2FA 自助绑定/解绑（TOTP RFC 6238）：setup → 扫码/手抄密钥 → enable；已启用可 disable */
export function TwoFactorSetup() {
  const { dict } = useI18n();
  const t = dict.security2fa ?? {
    statusOn: "已启用",
    statusOff: "未启用",
    statusLoading: "查询中…",
    setup: "生成 2FA 密钥",
    qrHint: "Scan the QR code with your authenticator app, or type the secret",
    qrAlt: "Two-factor setup QR code",
    secretLabel: "密钥（验证器手动输入用）",
    codeLabel: "验证器 6 位动态码",
    enable: "确认启用",
    disable: "关闭两步验证",
    enabledOk: "两步验证已启用",
    disabledOk: "两步验证已关闭",
  };

  // enabled 状态三态：null=未知（无专用查询接口，enable/setup 报错即未启用）
  const [enabled, setEnabled] = useState<boolean | null>(null);
  // P-608：探测失败曾一直停在「查询中…」，得让失败自己说话
  const [probeFailed, setProbeFailed] = useState(false);
  const [setup, setSetup] = useState<{
    secret: string;
    otpauth_uri: string;
  } | null>(null);
  const [code, setCode] = useState("");
  // P-496：签发密钥前要复核本人密码——会话被偷的人不能抢先绑上自己的
  // 验证器再把原主锁在门外。标签复用改密行的「当前密码」。
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const beginSetup = useCallback(async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.post<{ secret: string; otpauth_uri: string }>(
        "/api/v1/me/2fa/setup",
        { password },
      );
      setSetup(r);
      setPassword("");
    } catch (e) {
      // 已启用的用户 setup 会报"2FA 已启用"；密码错等其它失败不改状态
      const text = apiErrorMessage(dict, e);
      if (text.includes("已启用")) setEnabled(true);
      setMsg(text);
    } finally {
      setBusy(false);
    }
  }, [dict, password]);

  useEffect(() => {
    // /me/overview 的 totp_enabled 字段探测启用态
    api
      .get<{ totp_enabled?: boolean }>("/api/v1/me/overview")
      .then((s) => setEnabled(Boolean(s.totp_enabled)))
      .catch(() => {
        setEnabled(null);
        setProbeFailed(true);
      });
  }, []);

  async function enable() {
    const c = parseInt(code, 10);
    if (!Number.isFinite(c) || code.length !== 6) {
      setMsg(t.codeLabel);
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      await api.post("/api/v1/me/2fa/enable", { code: c });
      setEnabled(true);
      setSetup(null);
      setCode("");
      setMsg(t.enabledOk);
    } catch (e) {
      setMsg(apiErrorMessage(dict, e));
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    const c = parseInt(code, 10);
    if (!Number.isFinite(c) || code.length !== 6) {
      setMsg(t.codeLabel);
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      await api.post("/api/v1/me/2fa/disable", { code: c });
      setEnabled(false);
      setCode("");
      setMsg(t.disabledOk);
    } catch (e) {
      setMsg(apiErrorMessage(dict, e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        {probeFailed
          ? dict.common.loadFailed
          : enabled === null
            ? t.statusLoading
            : enabled
              ? `✅ ${t.statusOn}`
              : `⚪ ${t.statusOff}`}
      </p>

      {!enabled && !setup && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            placeholder={dict.usercp.security.oldPassword}
            aria-label={dict.usercp.security.oldPassword}
            className={PW_INPUT_CLS}
          />
          <button
            type="button"
            disabled={busy || !password}
            onClick={beginSetup}
            className="min-h-11 w-fit rounded-full bg-sky px-4 text-xs font-bold
              text-[var(--text-on-accent)] disabled:opacity-50"
          >
            {t.setup}
          </button>
        </div>
      )}

      {setup && (
        <div className="flex flex-col gap-1">
          <p className="text-xs text-sub">{t.qrHint}</p>
          <QrCodeSvg text={setup.otpauth_uri} label={t.qrAlt} />
          <p className="mt-1 text-xs text-sub">{t.secretLabel}：</p>
          <code className="num break-all rounded-[var(--r-sm)] bg-cloud px-2 py-1 text-xs">
            {setup.secret}
          </code>
          <code className="break-all text-xs text-sub">
            {setup.otpauth_uri}
          </code>
          {/* P1：验证器丢失的补救出口——启用时不给备份码，之后换手机
              就彻底死锁（登录要码、解绑也要码）。本版本后端未下发备份码，
              先给出明确的补救路径，不再让用户面对死胡同。 */}
          <p className="mt-1 text-xs text-sub">
            {dict.review.twofaBackupTitle}
          </p>
          <p className="text-xs text-sub">
            {dict.review.twofaBackupLost}{" "}
            <a href="/mail?v=tickets" className="text-link underline">
              {dict.mail.title} · {dict.mail.myTickets}
            </a>
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <input
              value={code}
              onChange={(e) =>
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              inputMode="numeric"
              placeholder={t.codeLabel}
              aria-label={t.codeLabel}
              className="num w-28 rounded-[var(--r-sm)] border border-line
                bg-[var(--surface-card)] px-2 py-1 text-sm"
            />
            <button
              type="button"
              disabled={busy}
              onClick={enable}
              className="min-h-11 rounded-full bg-mint px-4 text-xs font-bold
                text-[var(--text-on-accent)] disabled:opacity-50"
            >
              {t.enable}
            </button>
          </div>
        </div>
      )}

      {enabled && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={code}
            onChange={(e) =>
              setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
            }
            inputMode="numeric"
            placeholder={t.codeLabel}
            aria-label={t.codeLabel}
            className="num w-28 rounded-[var(--r-sm)] border border-line
              bg-[var(--surface-card)] px-2 py-1 text-sm"
          />
          <button
            type="button"
            disabled={busy}
            onClick={disable}
            className={BTN_SM_DANGER}
          >
            {t.disable}
          </button>
        </div>
      )}

      {msg && (
        <p
          role="status"
          className={`text-xs ${msg.startsWith("✓") ? "text-mint" : "text-coral"}`}
        >
          {msg}
        </p>
      )}
    </div>
  );
}
