"use client";

import Link from "next/link";
import { useState } from "react";

import { useI18n } from "@/i18n/client";

import { AdminAiAssist } from "./admin-ai-assist";
import { AdminAiAgent } from "./admin-ai-agent";

/** AI 助手主面板（0590）：A 只读辅助 10 任务 + B 站长授权范围内 AI 代管。 */
export function AdminAiPanel() {
  const { dict } = useI18n();
  const t = dict.adminAi;
  const [tab, setTab] = useState<"assist" | "agent">("assist");

  const btn =
    "min-h-11 rounded-full border px-4 text-sm font-bold transition-colors";
  const btnOn =
    btn + " border-[var(--border-strong)] bg-[var(--surface-raised)] text-ink";
  const btnOff = btn + " border-line text-sub";

  return (
    <section className="brand-panel p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold">{t.title}</h2>
        <Link
          href="/admin/settings?group=ai"
          className="inline-flex min-h-11 items-center rounded-full border
            border-line bg-[var(--surface-card)] px-4 text-xs font-bold
            text-ink"
        >
          {t.configLink}
        </Link>
      </div>
      <p className="mb-3 text-xs text-sub">{t.intro}</p>

      <div
        className="mb-4 flex flex-wrap gap-2"
        role="group"
        aria-label={t.title}
      >
        <button
          type="button"
          aria-pressed={tab === "assist"}
          className={tab === "assist" ? btnOn : btnOff}
          onClick={() => setTab("assist")}
        >
          {t.tabAssist}
        </button>
        <button
          type="button"
          aria-pressed={tab === "agent"}
          className={tab === "agent" ? btnOn : btnOff}
          onClick={() => setTab("agent")}
        >
          {t.tabAgent}
        </button>
      </div>

      {tab === "assist" ? <AdminAiAssist /> : <AdminAiAgent />}
    </section>
  );
}
