"use client";

export interface ExecItem {
  action: string;
  id: number;
  ok: boolean;
  msg: string;
}

export interface HistoryRun {
  id: number;
  task: string;
  mode: string;
  summary: string;
  results: ExecItem[];
  created_at: string;
}

interface Props {
  runs: HistoryRun[];
  title: string;
  empty: string;
  okTag: string;
  failTag: string;
  scopeLabel: (task: string) => string;
}

/** 最近 AI 代管执行记录（折叠查看逐条结果）。 */
export function AdminAiAgentHistory({
  runs,
  title,
  empty,
  okTag,
  failTag,
  scopeLabel,
}: Props) {
  return (
    <div className="mt-2">
      <h3 className="mb-2 text-xs font-bold">{title}</h3>
      {runs.length === 0 ? (
        <p className="text-xs text-sub">{empty}</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {runs.map((r) => (
            <details
              key={r.id}
              className="rounded-[var(--r-sm)] border border-line p-2 text-xs"
            >
              <summary className="cursor-pointer">
                <span className="font-bold">{scopeLabel(r.task)}</span>{" "}
                <span className="text-sub">
                  [{r.mode}] {r.summary}
                </span>
              </summary>
              <p className="mt-1 text-sub">{r.created_at}</p>
              {(Array.isArray(r.results) ? r.results : []).map((it, k) => (
                <p key={k} className="mt-0.5">
                  {it.ok ? okTag : failTag} #{it.id} · {it.msg}
                </p>
              ))}
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
