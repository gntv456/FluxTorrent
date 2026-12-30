"use client";

import { Suspense } from "react";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { AuthCanvas } from "@/components/auth-canvas";
import { LoginForm } from "./login-form";

export function LoginShell({
  brandName,
  brandLogo,
}: {
  brandName?: string | null;
  brandLogo?: string | null;
}) {
  const { dict } = useI18n();
  return (
    <main id="main-content">
      <AuthCanvas
        brandName={brandName}
        brandLogo={brandLogo}
        title={dict.login.loginTitle}
        desc={dict.login.subtitle}
        heroTag={dict.login.welcome}
      >
        <Suspense fallback={<div className="bz-form-skeleton" aria-hidden />}>
          <LoginForm />
        </Suspense>
        <p className="bz-login-notice">
          {dict.login.cookieNote}
          <br />
          {fmt(dict.login.failBanNote, { n: 5 })}
        </p>
      </AuthCanvas>
    </main>
  );
}
