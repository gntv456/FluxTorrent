"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { FeedbackLine } from "@/components/ui/feedback-line";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  AdminAiAgentHistory,
} from "./admin-ai-agent-history";
import type {
  ExecItem as ExecResult,
  HistoryRun as RunRow,
} from "./admin-ai-agent-history";
import {
  AdminAiPlanList,
} from "./admin-ai-plan-list";
import type { PlanRow as PlanEntry } from "./admin-ai-plan-list";
import { fmt } from "@/i18n/config";
import { api, ApiError } from "@/lib/api-client";
import { apiErrorMessage, useI18n } from "@/i18n/client";

type ScopeTask = "review" | "trumps" | "tickets" | "cheat";

interface Policy {
  enabled: boolean;
  auto: boolean;
  max_actions: number;
  scopes: Record<ScopeTask, boolean>;
}
interface HistoryResp {
  policy: Policy;
  runs: RunRow[];
}
interface AgentRunResp {
  mode: string;
  summary: string;
  plan: PlanEntry[];
  results: ExecResult[];
}

const SCOPES: ScopeTask[] = ["review", "trumps", "tickets", "cheat"];

/** B 类 AI 代管面板：范围授权状态 + 提案确认 / 自动执行 + 执行记录。 */
export function AdminAiAgent() {
  const { dict } = useI18n();
  const t = dict.adminAi;
  const g = t.agent;
  const a = dict.admin as unknown as Record<string, string>;

  const scopeName: Record<ScopeTask, string> = {
    review: g.reviewName,
    trumps: g.trumpsName,
    tickets: g.ticketsName,
    cheat: g.cheatName,
  };
  const scopeHint: Record<ScopeTask, string> = {
    review: g.reviewHint,
    trumps: g.trumpsHint,
    tickets: g.ticketsHint,
    cheat: g.cheatHint,
  };
  const actionNames: Record<string, string> = {
    approve_torrent: g.actionApprove,
    reject_torrent: g.actionReject,
    resolve_trump: g.actionResolve,
    reply_ticket: g.actionReply,
    close_ticket: g.actionClose,
    claim_case: g.actionClaim,
    release_case: g.actionRelease,
    note_case: g.actionNote,
  };

  const [scope, setScope] = useState<ScopeTask>("review");
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [plan, setPlan] = useState<PlanEntry[]>([]);
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [results, setResults] = useState<ExecResult[]>([]);
  const [summary, setSummary] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const h = await api.get<HistoryResp>(
        "/api/v1/admin/ai/agent/history",
      );
      setPolicy(h.policy);
      setRuns(h.runs);
    } catch {
      // 历史读取失败不挡主流程（面板错误行在调用动作时给出）
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  function pickScope(next: ScopeTask) {
    setScope(next);
    setPlan([]);
    setResults([]);
    setSummary("");
    setMsg(null);
  }

  async function preview() {
    if (busy) return;
    setBusy("preview");
    setMsg(null);
    try {
      const r = await api.post<AgentRunResp>("/api/v1/admin/ai/agent", {
        task: scope,
        execute: false,
      });
      setSummary(r.summary);
      setPlan(r.plan);
      const sel: Record<number, boolean> = {};
      r.plan.forEach((p, i) => {
        if (p.eligible) sel[i] = true;
      });
      setChecked(sel);
      setResults([]);
    } catch (e) {
      setMsg(e instanceof ApiError ? apiErrorMessage(dict, e) : a.actionFailed);
    } finally {
      setBusy(null);
    }
  }

  async function autoRound() {
    if (busy) return;
    setBusy("auto");
    setMsg(null);
    try {
      const r = await api.post<AgentRunResp>("/api/v1/admin/ai/agent", {
        task: scope,
        execute: true,
      });
      setSummary(r.summary);
      setResults(r.results);
      setPlan([]);
      void loadHistory();
    } catch (e) {
      setMsg(e instanceof ApiError ? apiErrorMessage(dict, e) : a.actionFailed);
    } finally {
      setBusy(null);
    }
  }

  async function executeSelected() {
    if (busy) return;
    const chosen = plan
      .filter((p, i) => p.eligible && checked[i])
      .map((p) => p.proposed);
    if (!chosen.length) return;
    setBusy("exec");
    setMsg(null);
    try {
      const r = await api.post<AgentRunResp>(
        "/api/v1/admin/ai/agent/execute",
        { task: scope, actions: chosen },
      );
      setResults(r.results);
      setPlan([]);
      setSummary(r.summary);
      void loadHistory();
    } catch (e) {
      setMsg(e instanceof ApiError ? apiErrorMessage(dict, e) : a.actionFailed);
    } finally {
      setBusy(null);
    }
  }

  const scopeOn = policy?.scopes[scope] ?? false;
  const autoReady = Boolean(policy?.enabled && policy?.auto && scopeOn);
  const selectedCount = plan.filter(
    (p, i) => p.eligible && checked[i],
  ).length;

  return (
    <div className="flex flex-col gap-3">
      {policy && (
        <div
          className="rounded-[var(--r-md)] border border-line
            bg-[var(--surface-sunken)] p-3 text-xs"
        >
          <p className="font-bold text-ink">
            {policy.enabled ? g.policyOn : g.policyOff}
          </p>
          <p className="mt-1 text-sub">
            {policy.auto ? g.modeAuto : g.modeConfirm} ·{" "}
            {fmt(g.maxActions, { n: policy.max_actions })}
          </p>
          {!policy.enabled && (
            <p className="mt-1 text-sub">
              {g.needMasterHint}{" "}
              <Link
                href="/admin/settings?group=ai"
                className="font-bold text-ink underline"
              >
                {t.configLink}
              </Link>
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {SCOPES.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={scope === k}
            onClick={() => pickScope(k)}
            className={`min-h-11 rounded-[var(--r-sm)] border px-2 py-1.5
              text-left text-xs font-bold ${
                scope === k
                  ? "border-[var(--border-strong)] " +
                    "bg-[var(--surface-raised)] text-ink"
                  : "border-line text-sub"
              }`}
          >
            {scopeName[k]}
            <span className="ml-1 font-normal text-sub">
              {policy?.scopes[k] ? g.scopeOn : g.scopeOff}
            </span>
          </button>
        ))}
      </div>
      <p className="text-xs text-sub">{scopeHint[scope]}</p>

      <div className="flex flex-wrap gap-2">
        <SubmitButton
          type="button"
          busy={busy === "preview"}
          label={g.previewBtn}
          busyLabel={t.running}
          onClick={() => void preview()}
        />
        <button
          type="button"
          disabled={busy !== null || !autoReady}
          title={!autoReady ? g.autoNeedAutoHint : undefined}
          onClick={() => void autoRound()}
          className="min-h-11 rounded-full border border-line px-4 text-xs
            font-bold text-ink disabled:opacity-40"
        >
          {busy === "auto" ? t.running : g.autoRunBtn}
        </button>
      </div>

      {msg && <FeedbackLine ok={false}>{msg}</FeedbackLine>}

      {summary && (
        <p className="rounded-[var(--r-md)] bg-[var(--surface-sunken)]
          p-2 text-xs text-ink">
          {summary}
        </p>
      )}

      <AdminAiPlanList
        plan={plan}
        checked={checked}
        busy={busy !== null}
        enabled={Boolean(policy?.enabled)}
        title={g.planTitle}
        busyLabel={t.running}
        buttonLabel={g.execSelected}
        actionNames={actionNames}
        onToggle={(i, next) =>
          setChecked((prev) => ({ ...prev, [i]: next }))}
        onExecute={() => void executeSelected()}
      />
      {results.length > 0 && (
        <div className="rounded-[var(--r-md)] border border-line p-3 text-xs">
          {results.map((r, i) => (
            <p key={i} className="py-0.5">
              <b>{r.ok ? g.okTag : g.failTag}</b>{" "}
              {actionNames[r.action] ?? r.action} #{r.id} · {r.msg}
            </p>
          ))}
        </div>
      )}

      <AdminAiAgentHistory
        runs={runs}
        title={g.historyTitle}
        empty={g.noHistory}
        okTag={g.okTag}
        failTag={g.failTag}
        scopeLabel={(k) => scopeName[k as ScopeTask] ?? k}
      />
    </div>
  );
}
