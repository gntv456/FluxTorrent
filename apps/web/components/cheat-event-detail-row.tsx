/** 单条 cheat_events 明细行（自 cheat-events-table.tsx 拆出，守行数门禁）。 */
export interface CheatEventRow {
  id: number;
  user_id: number;
  username: string | null;
  agent: string;
  peer_ip: string | null;
  reason: string;
  hits: number;
  first_seen: string;
  last_seen: string;
  resolved_at: string | null;
}

/** agent 键 → 短类型标签（ghost:/speed:/reset:/torrent: 前缀约定见 worker） */
function kindLabel(agent: string): string {
  if (agent.startsWith("ghost:")) return "ghost";
  if (agent.startsWith("speed:")) return "speed";
  if (agent.startsWith("reset:")) return "reset";
  if (agent.startsWith("torrent:")) return "gap";
  if (agent === "login_ip_spread") return "ip";
  return agent.slice(0, 12);
}

/** 明细行：展开后每个 (user, torrent) 事件一行，处置/开案仍按事件 id 操作。 */
export function EventDetailRow({
  e,
  acting,
  t,
  locale,
  onResolve,
  onOpenCase,
}: {
  e: CheatEventRow;
  acting: number | null;
  t: Record<string, string>;
  locale: string;
  onResolve: (id: number, resolved: boolean) => void;
  onOpenCase: (id: number) => void;
}) {
  const td = "px-3 py-2 text-sm align-middle";
  return (
    <tr
      className={
        "border-b border-dashed border-[var(--bg-soft)] bg-[var(--bg-soft)]"
      }
    >
      <td className={`${td} pl-8 text-xs text-sub`} colSpan={2}>
        <code className="rounded bg-[var(--bg)] px-1">
          {kindLabel(e.agent)}
        </code>
        {" #"}
        {e.agent.split(":")[1] ?? ""}
      </td>
      <td className={td}>{e.hits}</td>
      <td className={`${td} max-w-[320px] truncate text-xs`}>{e.reason}</td>
      <td
        className={
          `${td} whitespace-nowrap text-xs ` + "text-[var(--text-faint)]"
        }
      >
        {new Date(e.last_seen).toLocaleString(locale)}
      </td>
      <td className={`${td} whitespace-nowrap`}>
        {e.resolved_at ? (
          <button
            type="button"
            className="text-xs text-sub hover:underline"
            disabled={acting === e.id}
            onClick={() => onResolve(e.id, false)}
          >
            {acting === e.id ? t.resolving : t.viewPending}
          </button>
        ) : (
          <>
            <button
              type="button"
              className={
                "text-xs font-bold " +
                "text-[var(--compat-orange-dark)] " +
                "hover:underline"
              }
              disabled={acting === e.id}
              onClick={() => onResolve(e.id, true)}
            >
              {acting === e.id ? t.resolving : t.resolve}
            </button>
            <button
              type="button"
              className={
                "ml-2 text-xs font-bold " +
                "text-[var(--compat-orange-dark)] " +
                "hover:underline"
              }
              disabled={acting === e.id}
              onClick={() => onOpenCase(e.id)}
            >
              {acting === e.id ? t.opening : t.openCase}
            </button>
          </>
        )}
      </td>
    </tr>
  );
}
