"use client";

import { fmt } from "@/i18n/config";

export interface ProposalItem {
  action: string;
  id: number;
  reason?: string;
  note?: string;
  accept?: boolean | null;
}

export interface PlanRow {
  proposed: ProposalItem;
  eligible: boolean;
  why: string;
}

interface Props {
  plan: PlanRow[];
  checked: Record<number, boolean>;
  busy: boolean;
  enabled: boolean;
  title: string;
  busyLabel: string;
  buttonLabel: string;
  actionNames: Record<string, string>;
  onToggle: (index: number, next: boolean) => void;
  onExecute: () => void;
}

/** AI 代管提案勾选列表 + 确认执行按钮。 */
export function AdminAiPlanList({
  plan,
  checked,
  busy,
  enabled,
  title,
  busyLabel,
  buttonLabel,
  actionNames,
  onToggle,
  onExecute,
}: Props) {
  if (!plan.length) return null;
  const selected = plan.filter((p, i) => p.eligible && checked[i]).length;
  return (
    <div className="rounded-[var(--r-md)] border border-line p-3">
      <p className="mb-2 text-xs font-bold">{title}</p>
      <div className="flex flex-col gap-2">
        {plan.map((entry, i) => {
          const p = entry.proposed;
          const detail = p.reason || p.note || "";
          const tag =
            p.accept != null ? ` accept=${p.accept}` : "";
          return (
            <label
              key={`${p.action}-${p.id}-${i}`}
              className="flex items-start gap-2 text-xs"
            >
              <input
                type="checkbox"
                disabled={!entry.eligible || busy}
                checked={Boolean(entry.eligible && checked[i])}
                onChange={(e) => onToggle(i, e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <b>{actionNames[p.action] ?? p.action}</b>
                {" #" + p.id + tag}
                {detail && <span className="block text-sub">{detail}</span>}
                <span className="block text-sub">{entry.why}</span>
              </span>
            </label>
          );
        })}
      </div>
      <button
        type="button"
        disabled={busy || selected === 0 || !enabled}
        onClick={onExecute}
        className="mt-3 min-h-11 rounded-full border border-line
          px-4 text-xs font-bold text-ink disabled:opacity-40"
      >
        {busy ? busyLabel : fmt(buttonLabel, { n: selected })}
      </button>
    </div>
  );
}
