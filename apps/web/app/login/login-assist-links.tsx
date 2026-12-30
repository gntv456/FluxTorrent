"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { getRegisterMode } from "@/lib/use-register-mode";
import { BottomSheet } from "@/components/bottom-sheet";

/** register-mode 响应里辅助卡关心的字段（开放轮窗口） */
type RegModeResp = {
  mode?: string;
  application_signup?: string;
  reg_window?: { slots_left?: number; slots_total?: number | null };
};

/** 一条出路：左问句、右动作词（桌面卡与手机抽屉共用同一份清单） */
type HelpItem = { href: string; intro: string; action: string };

export function LoginAssistLinks({ openReg }: { openReg: boolean | null }) {
  const { dict } = useI18n();
  // P-684 开放轮窗口（横幅里显示剩余名额）
  const [win, setWin] = useState<{
    slots_left?: number;
    slots_total?: number | null;
  } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [canApply, setCanApply] = useState(false);

  useEffect(() => {
    let alive = true;
    getRegisterMode<RegModeResp>()
      .then((r) => {
        if (!alive) return;
        setCanApply(r.application_signup === "open");
        setWin(
          r.mode === "open" || r.mode === "email_verify"
            ? (r.reg_window ?? null)
            : null,
        );
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // P-103：「收不到激活邮件？」是后端拦截文案指的那条路——resend 表单
  // 只在 /email-verify 页，而那页过去只能由邮件抵达。
  // 申请邀请码：邀请制站点的无码用户在登录页就能申请，不必先摸到注册
  // 页；开放注册时降级隐藏（有码申请的语境不存在，横幅已是主入口）。
  const items: HelpItem[] = [
    {
      href: "/forgot",
      intro: dict.login.forgotPassword,
      action: dict.login.forgotLink,
    },
    {
      href: "/email-verify",
      intro: dict.login.activateIntro,
      action: dict.login.activateLink,
    },
    {
      href: "/ban-log",
      intro: dict.login.bannedIntro,
      action: dict.login.bannedLog,
    },
    {
      href: "/appeals",
      intro: dict.login.appealIntro,
      action: dict.login.appealLink,
    },
    ...(openReg || !canApply
      ? []
      : [
          {
            href: "/apply",
            intro: dict.login.applyIntro,
            action: dict.login.applyLink,
          },
        ]),
  ];

  return (
    <div className="bz-account-links">
      {openReg && win?.slots_left != null && (
        <p role="status" className="bz-open-reg-slots">
          {dict.login.openRegBadge}
          {fmt(dict.login.openRegSlots, { n: win.slots_left })}
        </p>
      )}
      <div className="bz-assist-desktop">
        {items.map((it) => (
          <Link key={it.href} href={it.href} className="bz-help-row">
            <span>{it.intro}</span>
            <em>{it.action}</em>
          </Link>
        ))}
      </div>
      {/* 手机端：找回密码是最高频出路，留在原位常显；其余进抽屉 */}
      <div className="bz-m-help">
        <Link href="/forgot" className="bz-m-help-link">
          {dict.login.forgotLink}
        </Link>
        <span className="bz-m-help-sep" aria-hidden />
        <button
          type="button"
          className="bz-m-help-btn"
          aria-expanded={helpOpen}
          aria-haspopup="dialog"
          onClick={() => setHelpOpen(true)}
        >
          {dict.login.moreHelp}
        </button>
      </div>
      {/* 跳出表单卡的玻璃层，遮罩需要覆盖整个视口。 */}
      {helpOpen && createPortal(
        <BottomSheet
          open
          onClose={() => setHelpOpen(false)}
          title={dict.login.moreHelp}
        >
          <nav className="bz-help-list">
            {items.slice(1).map((it) => (
              <Link key={it.href} href={it.href} className="bz-help-row">
                {it.intro.replace(/[？?]$/, "")}
                <em>{it.action}</em>
              </Link>
            ))}
          </nav>
          <button
            type="button" className="ui-btn ui-btn--secondary w-full"
            onClick={() => setHelpOpen(false)}
          >
            {dict.common.cancel}
          </button>
        </BottomSheet>,
        document.body,
      )}
    </div>
  );
}
