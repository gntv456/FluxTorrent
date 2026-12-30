"use client";

import { BTN_SM_DANGER, BTN_SM_SKY } from "@/lib/ui-classes";

import { statusLabels } from "./admin-user-detail-shared";
import { useI18n } from "@/i18n/client";

/** 用户列表与批量操作面板（从 admin-users.tsx 按域拆出，300 门禁）：
 *  用户表格（多选/排序）/ 批量操作条 / 分页条。数据与动作留在 admin-users.tsx。 */

function fmtBytes(n: number): string {
  if (n >= 1099511627776) return `${(n / 1099511627776).toFixed(2)} TB`;
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(2)} GB`;
  if (n >= 1048576) return `${(n / 1048576).toFixed(2)} MB`;
  return `${(n / 1024).toFixed(2)} KB`;
}

interface AdminUserRow {
  id: number;
  username: string;
  email: string;
  class_id: number;
  class_name: string | null;
  uploaded: number;
  downloaded: number;
  status: number;
  download_enabled: boolean;
  suspended: boolean;
  created_at: string;
  last_seen_at: string | null;
}

export function UsersBatchBar({
  sel,
  busy,
  batch,
  classes,
  batchClass,
  setBatchClass,
}: {
  sel: Set<number>;
  busy: boolean;
  batch: (action: "status" | "class", value: number) => void;
  classes: [number, string][];
  batchClass: string;
  setBatchClass: React.Dispatch<React.SetStateAction<string>>;
}) {
  const at = useI18n().dict.adminUsers;
  return (
    <section className="brand-panel flex flex-wrap items-end gap-2 p-3">
      <p className="w-full text-xs font-bold text-sub">
        {at.batchHint.replace("{n}", String(sel.size))}
      </p>
      <button
        disabled={busy || sel.size === 0}
        onClick={() => batch("status", 0)}
        className="min-h-11 rounded-full bg-mint px-4 text-xs font-bold text-[var(--text-on-accent)] disabled:opacity-50"
      >
        {at.batchNormal}
      </button>
      <button
        disabled={busy || sel.size === 0}
        onClick={() => batch("status", 1)}
        className="min-h-11 rounded-full border border-line px-4 text-xs font-bold disabled:opacity-50"
      >
        {at.batchMute}
      </button>
      <button
        disabled={busy || sel.size === 0}
        onClick={() => batch("status", 2)}
        className={BTN_SM_DANGER}
      >
        {at.batchBan}
      </button>
      <label className="flex flex-col gap-1 text-xs">
        {at.batchClassLabel}
        <select
          value={batchClass}
          onChange={(e) => setBatchClass(e.target.value)}
          className="min-h-11 rounded-[var(--r-sm)] border border-line bg-[var(--surface-card)] px-2"
        >
          <option value="">{at.pickClass}</option>
          {classes
            .filter(([id]) => id > 0 && id < 99)
            .map(([id, label]) => (
              <option key={id} value={id}>
                {id} {label}
              </option>
            ))}
        </select>
      </label>
      <button
        disabled={busy || sel.size === 0 || !batchClass}
        onClick={() => batch("class", Number(batchClass))}
        className={BTN_SM_SKY}
      >
        {at.run}
      </button>
    </section>
  );
}

/** 列表页数据信封（与 admin-users.tsx 的 UsersPage 同构） */
interface UsersPageData {
  rows: AdminUserRow[];
  total: number;
  page: number;
  per_page: number;
}

export function UsersTable({
  data,
  sel,
  setSel,
  sortBtn,
}: {
  data: UsersPageData | null;
  sel: Set<number>;
  setSel: React.Dispatch<React.SetStateAction<Set<number>>>;
  sortBtn: (key: string, label: string) => React.ReactNode;
}) {
  const { dict } = useI18n();
  const au = dict.adminUsers;
  const ud = dict.userDetail;
  const STATUS_LABELS = statusLabels(ud.statusLabels);
  return (
    <table className="nexus-table">
      <thead>
        <tr>
          <td className="colhead w-10">
            <label className="ux-check-cell">
            <input
              type="checkbox"
              aria-label={dict.admin.pickPage}
              checked={
                (data?.rows.length ?? 0) > 0 &&
                data!.rows.every((u) => sel.has(u.id))
              }
              onChange={(e) =>
                setSel(
                  new Set(e.target.checked ? data!.rows.map((u) => u.id) : []),
                )
              }
            />
            </label>
          </td>
          <th scope="col" className="colhead">
            {sortBtn("id", "Id")}
          </th>
          <th scope="col" className="colhead">
            {au.thUsername}
          </th>
          <th scope="col" className="colhead">
            {au.thEmail}
          </th>
          <th scope="col" className="colhead">
            {sortBtn("class", au.fClass)}
          </th>
          <th scope="col" className="colhead">
            {sortBtn("uploaded", ud.uploaded)}
          </th>
          <th scope="col" className="colhead">
            {sortBtn("downloaded", ud.downloaded)}
          </th>
          <th scope="col" className="colhead">
            {au.thStatus}
          </th>
          <th scope="col" className="colhead">
            {au.thDownload}
          </th>
          <th scope="col" className="colhead">
            {au.thSuspended}
          </th>
          <th scope="col" className="colhead">
            {sortBtn("created", ud.createdAt)}
          </th>
          <th scope="col" className="colhead">
            {au.thAction}
          </th>
        </tr>
      </thead>
      <tbody>
        {data?.rows.map((u) => (
          <tr key={u.id}>
            <td>
              <label className="ux-check-cell">
              <input
                type="checkbox"
                aria-label={u.username}
                checked={sel.has(u.id)}
                onChange={(e) =>
                  setSel((prev) => {
                    const n = new Set(prev);
                    if (e.target.checked) n.add(u.id);
                    else n.delete(u.id);
                    return n;
                  })
                }
              />
              </label>
            </td>
            <td>{u.id}</td>
            <td>
              <a className="font-bold text-link" href={`/admin/users/${u.id}`}>
                {u.username}
              </a>
              {u.status > 0 && (
                <span className="ml-1 rounded-full bg-[var(--tone-danger-soft)] px-2 py-0.5 text-xs text-[var(--danger-text)]">
                  {STATUS_LABELS[u.status] ?? u.status}
                </span>
              )}
            </td>
            <td className="text-xs text-sub">{u.email}</td>
            <td>{u.class_name ?? `LV${u.class_id}`}</td>
            <td>{fmtBytes(u.uploaded)}</td>
            <td>{fmtBytes(u.downloaded)}</td>
            <td>
              {u.status >= 2
                ? au.stBanned
                : u.status === 1
                  ? au.stMuted
                  : au.stNormal}
            </td>
            <td>{u.download_enabled ? "yes" : "no"}</td>
            <td>{u.suspended ? "yes" : "no"}</td>
            <td className="text-xs">
              {new Date(u.created_at).toLocaleDateString()}
            </td>
            <td>
              <a className="cmgmt-act" href={`/admin/users/${u.id}`}>
                {au.detail}
              </a>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
