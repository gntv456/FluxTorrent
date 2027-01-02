"use client";

/** AI 助手面板（2027-01-01 路 B「管理端点直连」）：
 *  对应 POST /admin/ai/run。三类任务：群发文案起草（要点 → 文案）、
 *  审种辅助（种子 ID → 审核提示）、作弊巡检解读（近期案件 → 摘要）。
 *  prompt 模板在服务端拼装，本面板只传 task/id/input —— 不做任意转发器。
 *  LLM 未配置时接口返回明确文案，面板原样展示（导航项常驻是预期行为）。
 *  结果是辅助意见：面板明示「最终判断由管理员做出」。 */

import { useState } from "react";
import Link from "next/link";
import { api, ApiError } from "@/lib/api-client";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { FeedbackLine } from "@/components/ui/feedback-line";
import { SubmitButton } from "@/components/ui/submit-button";
import { INPUT_CARD } from "@/lib/ui-classes";

type AiTask = "draft" | "torrent" | "cheat" | "trumps";
const TASKS: AiTask[] = ["draft", "torrent", "cheat", "trumps"];
interface AiRunResp {
  task: string;
  route: string;
  ms: number;
  text: string;
}

export function AdminAiPanel() {
  const { dict } = useI18n();
  const t = dict.adminAi;
  const a = dict.admin as unknown as Record<string, string>;
  const taskLabel: Record<AiTask, string> = {
    draft: t.taskDraft,
    torrent: t.taskTorrent,
    cheat: t.taskCheat,
    trumps: t.taskTrumps,
  };
  const [task, setTask] = useState<AiTask>("draft");
  const [brief, setBrief] = useState("");
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [result, setResult] = useState<AiRunResp | null>(null);
  const [copied, setCopied] = useState(false);

  function pick(next: AiTask) {
    setTask(next);
    setMsg(null);
    setResult(null);
    setCopied(false);
  }

  async function run() {
    if (busy) return;
    if (task === "draft" && !brief.trim()) {
      setMsg(t.needBrief);
      return;
    }
    if (task === "torrent" && !id.trim()) {
      setMsg(t.needId);
      return;
    }
    setBusy(true);
    setMsg(null);
    setCopied(false);
    try {
      const r = await api.post<AiRunResp>("/api/v1/admin/ai/run", {
        task,
        id: task === "torrent" ? Number(id) : undefined,
        input: task === "draft" ? brief : undefined,
      });
      setResult(r);
    } catch (e) {
      setMsg(
        e instanceof ApiError ? apiErrorMessage(dict, e) : a.actionFailed,
      );
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const taskBtn =
    "rounded-full border px-4 py-1.5 text-sm font-bold " +
    "transition-colors disabled:cursor-not-allowed";
  const taskBtnOn =
    taskBtn + " border-[var(--border-strong)] bg-[var(--surface-raised)] " +
    "text-[var(--text-heading)]";
  const taskBtnOff =
    taskBtn + " border-[var(--border-soft)] text-sub hover:text-ink";

  return (
    <section className="brand-panel p-4">
      <h2 className="mb-1 text-base font-bold">{t.title}</h2>
      <p className="mb-3 text-xs text-sub">{t.intro}</p>
      <p className="mb-3">
        <Link
          href="/admin/settings?group=ai"
          className="inline-flex min-h-11 items-center rounded-full border
            border-line bg-[var(--surface-card)] px-4 text-xs font-bold
            text-ink hover:bg-[var(--surface-raised)]"
        >
          {t.configLink}
        </Link>
      </p>

      <div className="mb-3 flex flex-wrap gap-2" role="group"
           aria-label={t.taskLabel}>
        {TASKS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={task === k}
            className={task === k ? taskBtnOn : taskBtnOff}
            onClick={() => pick(k)}
          >
            {taskLabel[k]}
          </button>
        ))}
      </div>

      {task === "draft" && (
        <label className="mb-3 block text-sm">
          {t.briefLabel}
          <textarea
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            placeholder={t.briefPh}
            rows={4}
            maxLength={2000}
            className={INPUT_CARD + " mt-1 w-full"}
          />
        </label>
      )}
      {task === "torrent" && (
        <label className="mb-3 block text-sm">
          {t.torrentLabel}
          <input
            type="number"
            min={1}
            value={id}
            onChange={(e) => setId(e.target.value)}
            className={INPUT_CARD + " mt-1 w-40"}
          />
        </label>
      )}
      {(task === "cheat" || task === "trumps") && (
        <p className="mb-3 text-xs text-sub">
          {task === "cheat" ? t.cheatHint : t.trumpsHint}
        </p>
      )}

      <SubmitButton
        type="button"
        busy={busy}
        label={t.run}
        busyLabel={t.running}
        onClick={() => void run()}
      />

      {msg && (
        <FeedbackLine
          ok={false}
          className="mt-3 rounded-[var(--r-md)]
            bg-[var(--coral-soft)] p-2"
        >
          {msg}
        </FeedbackLine>
      )}

      {result && (
        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold">{t.resultTitle}</h3>
            <span className="text-xs text-sub">
              {result.route} · {result.ms}ms
            </span>
          </div>
          <pre
            className="max-h-96 overflow-y-auto whitespace-pre-wrap
              rounded-[var(--r-md)] bg-[var(--surface-sunken)] p-3 text-sm"
          >
            {result.text}
          </pre>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              className="rounded-[var(--r-sm)] border border-line px-3 py-1.5
                text-sm"
              onClick={() => void copy()}
            >
              {copied ? t.copied : t.copy}
            </button>
            <span className="text-xs text-sub">{t.hint}</span>
          </div>
        </div>
      )}
    </section>
  );
}
