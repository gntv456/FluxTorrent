"use client";

import { useState } from "react";

import { FeedbackLine } from "@/components/ui/feedback-line";
import { SubmitButton } from "@/components/ui/submit-button";
import { api, ApiError } from "@/lib/api-client";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { INPUT_CARD } from "@/lib/ui-classes";

type AssistTask =
  | "draft" | "translate" | "torrent" | "cheat" | "trumps"
  | "ops_daily" | "tickets_digest" | "requests_digest"
  | "logs_digest" | "search_terms";

interface AiRunResp {
  task: string;
  route: string;
  ms: number;
  text: string;
}

/** A 类只读辅助 10 任务（不写任何业务数据）。 */
export function AdminAiAssist() {
  const { dict } = useI18n();
  const t = dict.adminAi;
  const a = dict.admin as unknown as Record<string, string>;

  const labels: Record<AssistTask, string> = {
    draft: t.taskDraft,
    translate: t.taskTranslate,
    torrent: t.taskTorrent,
    cheat: t.taskCheat,
    trumps: t.taskTrumps,
    ops_daily: t.taskOpsDaily,
    tickets_digest: t.taskTicketsDigest,
    requests_digest: t.taskRequestsDigest,
    logs_digest: t.taskLogsDigest,
    search_terms: t.taskSearchTerms,
  };
  const hints: Partial<Record<AssistTask, string>> = {
    cheat: t.cheatHint,
    trumps: t.trumpsHint,
    ops_daily: t.opsDailyHint,
    tickets_digest: t.ticketsDigestHint,
    requests_digest: t.requestsDigestHint,
    logs_digest: t.logsDigestHint,
    search_terms: t.searchTermsHint,
  };

  const [task, setTask] = useState<AssistTask>("draft");
  const [text, setText] = useState("");
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [result, setResult] = useState<AiRunResp | null>(null);
  const [copied, setCopied] = useState(false);

  function pick(next: AssistTask) {
    setTask(next);
    setMsg(null);
    setResult(null);
    setCopied(false);
  }

  async function run() {
    if (busy) return;
    if ((task === "draft" || task === "translate") && !text.trim()) {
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
        input: task === "draft" || task === "translate" ? text : undefined,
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

  return (
    <div>
      <label className="mb-3 block text-sm">
        {t.taskLabel}
        <select
          aria-label={t.taskLabel}
          value={task}
          onChange={(e) => pick(e.target.value as AssistTask)}
          className={INPUT_CARD + " mt-1 w-full"}
        >
          <optgroup label={t.groupWrite}>
            <option value="draft">{labels.draft}</option>
            <option value="translate">{labels.translate}</option>
          </optgroup>
          <optgroup label={t.groupReview}>
            <option value="torrent">{labels.torrent}</option>
            <option value="cheat">{labels.cheat}</option>
            <option value="trumps">{labels.trumps}</option>
          </optgroup>
          <optgroup label={t.groupOps}>
            <option value="ops_daily">{labels.ops_daily}</option>
            <option value="tickets_digest">{labels.tickets_digest}</option>
            <option value="requests_digest">
              {labels.requests_digest}
            </option>
            <option value="logs_digest">{labels.logs_digest}</option>
            <option value="search_terms">{labels.search_terms}</option>
          </optgroup>
        </select>
      </label>

      {(task === "draft" || task === "translate") && (
        <label className="mb-3 block text-sm">
          {task === "draft" ? t.briefLabel : t.translateLabel}
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={task === "draft" ? t.briefPh : t.translatePh}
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
      {hints[task] && (
        <p className="mb-3 text-xs text-sub">{hints[task]}</p>
      )}

      <SubmitButton
        type="button"
        busy={busy}
        label={t.run}
        busyLabel={t.running}
        onClick={() => void run()}
      />
      {msg && <FeedbackLine ok={false} className="mt-3">{msg}</FeedbackLine>}

      {result && (
        <div className="mt-4">
          <div className="mb-1 flex flex-wrap items-center
            justify-between gap-2">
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
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="rounded-[var(--r-sm)] border border-line
                px-3 py-1.5 text-sm"
              onClick={() => {
                void navigator.clipboard
                  .writeText(result.text)
                  .then(() => setCopied(true), () => setCopied(false));
              }}
            >
              {copied ? t.copied : t.copy}
            </button>
            <span className="text-xs text-sub">{t.hint}</span>
          </div>
        </div>
      )}
    </div>
  );
}
