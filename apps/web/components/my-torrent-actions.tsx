import Link from "next/link";
import type { Dict } from "@/i18n/zh-CN";
import { Badge } from "@/components/ui/badge";

export interface SnatchRow {
  torrent_id: number;
  name: string;
  size: number;
  seeders: number;
  leechers: number;
  seeding: boolean;
  leeching: boolean;
  completed_at: string | null;
  done: number;
  /** 0284 P0-1：仅 kind=uploads —— 0=待审 1=过审 2=被拒 */
  approval_status?: number;
  deny_reason?: string | null;
  /** 分类名 / 发布时刻（同样仅 uploads 投影） */
  category?: string | null;
  published_at?: string | null;
}

/** 两种布局共享审核状态、拒因、编辑深链和送审条件。 */
export function uploadControls(
  dict: Dict, busyId: number | null, resubmit: (id: number) => Promise<void>,
) {
  const status = (r: SnatchRow) => (
    <>
        {r.approval_status === 0 && (
          <Badge tone="brand">{dict.mytl.badgePending}</Badge>
        )}
        {r.approval_status === 1 && (
          <Badge tone="success">{dict.mytl.statsApproved}</Badge>
        )}
        {r.approval_status === 2 && (
          <Badge tone="danger" title={r.deny_reason ?? ""}>
            {dict.mytl.badgeRejected}
            {r.deny_reason ? `：${r.deny_reason}` : ""}
          </Badge>
        )}
    </>
  );
  const actions = (r: SnatchRow) => (
    <>
      <Link
        href={`/torrent/${r.torrent_id}?edit=1`}
        className="pt-edit text-sm font-bold text-link"
      >
        {dict.mytl.edit}
      </Link>
      {r.approval_status === 2 && (
        <button type="button"
          onClick={() => void resubmit(r.torrent_id)}
          disabled={busyId === r.torrent_id}
          className={
            "pt-edit rounded-full border border-line px-2 " +
            "py-[1px] text-xs disabled:opacity-40"
          }
        >
          {dict.mytl.resubmit}
        </button>
      )}
    </>
  );
  return { status, actions };
}
