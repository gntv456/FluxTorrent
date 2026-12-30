"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/i18n/client";
import type { HomeMeView } from "@/components/mobile-home-header";

const LEGACY_SKIP = "flux-onboarding-skipped";
type Progress = { skipped: boolean; done: boolean[] };

function readProgress(key: string | null): Progress {
  const initial = { skipped: false, done: [false, false, false] };
  try {
    const saved = key && localStorage.getItem(key);
    if (saved) {
      const data = JSON.parse(saved);
      return {
        skipped: data?.skipped === true,
        done: initial.done.map((_, i) => data?.done?.[i] === true),
      };
    }
    // 旧版没有账号维度，只在首次有会员 ID 时承接一次设备上的偏好。
    if (localStorage.getItem(LEGACY_SKIP) === "1") {
      initial.skipped = true;
      if (key) {
        localStorage.setItem(key, JSON.stringify(initial));
        localStorage.removeItem(LEGACY_SKIP);
      }
    }
  } catch {
    /* 隐私模式或存储损坏：仍可在当前页面操作。 */
  }
  return initial;
}

/** 新手 5 分钟上手卡：三步勾选 + 跳过引导。
 *  跳过或全部完成后不再自动出现，驾驶舱的入口可手动重开。
 *  SSR 安全：localStorage 只在挂载后的 effect 里读，首帧恒为隐藏态。 */
export function OnboardingCard({
  me,
  openSignal = 0,
}: {
  me: HomeMeView | null;
  openSignal?: number;
}) {
  if (!me) return null;
  const key = me.id != null ? `flux-onboarding:${me.id}` : null;
  return (
    <MemberGuide
      key={key ?? me.username}
      storageKey={key}
      openSignal={openSignal}
    />
  );
}

function MemberGuide({ storageKey, openSignal }: {
  storageKey: string | null;
  openSignal: number;
}) {
  const { dict } = useI18n();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const lastOpen = useRef(openSignal);
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);

  useEffect(() => {
    const saved = readProgress(storageKey);
    setProgress(saved);
    setVisible(!saved.skipped && !saved.done.every(Boolean));
  }, [storageKey]);

  // 仅响应本账号显式发出的打开请求；自动展示或勾选时不抢焦点。
  useEffect(() => {
    if (lastOpen.current === openSignal) return;
    if (!visible) {
      setVisible(true);
      return;
    }
    lastOpen.current = openSignal;
    titleRef.current?.focus({ preventScroll: true });
    titleRef.current?.scrollIntoView?.({ block: "center" });
  }, [openSignal, visible]);

  if (!progress || !visible) return null;
  const { skipped, done } = progress;
  const count = done.filter(Boolean).length;
  const complete = count === done.length;
  const u = dict.uxOpt;
  const steps: [string, string][] = [
    [u.onboardingStep1, u.onboardingStep1Desc],
    [u.onboardingStep2, u.onboardingStep2Desc],
    [u.onboardingStep3, u.onboardingStep3Desc],
  ];
  const save = (next: Progress) => {
    setProgress(next);
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* 存储不可用时保留本次的勾选状态。 */
    }
  };
  const skip = () => {
    if (!complete && !skipped) save({ skipped: true, done });
    setVisible(false);
    document.getElementById("ux-onboard-trigger")?.focus();
  };

  return (
    <section className="ux-onboard" aria-labelledby="ux-onboard-title">
      <header className="ux-onboard__head">
        <h2
          id="ux-onboard-title"
          className="ux-onboard__title"
          ref={titleRef}
          tabIndex={-1}
        >
          {u.onboardingTitle}
        </h2>
        <button type="button" className="ux-onboard__skip" onClick={skip}>
          {complete || skipped ? dict.tsplit.close : u.onboardingSkip}
        </button>
      </header>
      <p className="ux-onboard__note" role="status">
        {skipped && !complete ? `${u.onboardingSkipped} · ` : ""}
        {complete ? "✓ " : ""}{count} / {done.length}
      </p>
      <ol className="ux-onboard__steps">
        {steps.map(([title, desc], i) => (
          <li
            key={title}
            className={
              done[i] ? "ux-onboard__step is-done" : "ux-onboard__step"
            }
          >
            <label className="ux-onboard__label">
              <input
                type="checkbox"
                checked={done[i]}
                onChange={() => save({
                  skipped,
                  done: done.map((v, j) => (j === i ? !v : v)),
                })}
              />
              <span className="ux-onboard__box" aria-hidden="true">
                {done[i] ? "✓" : ""}
              </span>
              <span className="ux-onboard__text">
                <b>{title}</b>
                <i>{desc}</i>
              </span>
            </label>
          </li>
        ))}
      </ol>
      <Link
        href="/help#survival"
        className="ux-onboard__why"
        data-ux-event="guide_open"
        data-ux-label="onboarding"
      >
        {u.guideRuleLink} ›
      </Link>
    </section>
  );
}
