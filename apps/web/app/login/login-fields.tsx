"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { IconUser, IconLock, IconShield } from "./login-icons";

/** 标签与控件分开，填入或自动填充之后仍能辨认每个字段。 */
export function LoginFields({
  username, password, totp, showTotp, totpError,
  onUsername, onPassword, onTotp,
}: {
  username: string;
  password: string;
  totp: string;
  showTotp: boolean;
  totpError: string | null;
  onUsername: (value: string) => void;
  onPassword: (value: string) => void;
  onTotp: (value: string) => void;
}) {
  const { dict: { login } } = useI18n();
  const [showPwd, setShowPwd] = useState(false);
  const code = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (showTotp) {
      code.current?.focus();
      if (totpError) code.current?.select();
    }
  }, [showTotp, totpError]);
  return (
    <div className="bz-fields">
      <div>
        <label htmlFor="login-username">{login.username}</label>
        <div className="bz-field">
          <span className="bz-field-icon"><IconUser /></span>
          <input
            id="login-username"
            value={username}
            onChange={(e) => onUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </div>
      </div>
      <div>
        <label htmlFor="login-password">{login.password}</label>
        <div className="bz-field">
          <span className="bz-field-icon"><IconLock /></span>
          <input
            id="login-password"
            type={showPwd ? "text" : "password"}
            value={password}
            onChange={(e) => onPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
          <button
            type="button"
            className="bz-pwd-toggle"
            aria-controls="login-password"
            aria-label={showPwd ? login.hidePwd : login.showPwd}
            onClick={() => setShowPwd((v) => !v)}
          >
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z" />
              <circle cx="12" cy="12" r="2.6" />
              {!showPwd && <path d="M5 5l14 14" />}
            </svg>
          </button>
        </div>
      </div>
      {showTotp && (
        <div id="login-code">
          <label htmlFor="login-totp">{login.verificationCode}</label>
          <div className="bz-field">
            <span className="bz-field-icon"><IconShield /></span>
            <input
              id="login-totp"
              ref={code}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              aria-invalid={!!totpError}
              aria-describedby={totpError ? "login-code-error" : undefined}
              value={totp}
              onChange={(e) => onTotp(e.target.value.replace(/\D/g, ""))}
            />
          </div>
          {totpError && (
            <p id="login-code-error" className="bz-form-error" role="alert">
              {totpError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
