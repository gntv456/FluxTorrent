"use client";

import { CELL_CARD_SUB, INPUT_W32 } from "@/lib/ui-classes";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import { Pager } from "@/components/ui/pager";

/** 第八轮 P2-6：用户记录（同类站 UsernameChangeLog / UserModifyLog 口径）
 *  改名记录 + 资料修改记录两个子页签 */

interface RenameRow {
  id: number;
  uid: number;
  username: string;
  old_name: string;
  new_name: string;
  operator_name: string | null;
  created_at: string;
}

interface ModifyRow {
  id: number;
  uid: number;
  username: string;
  modifier_name: string | null;
  content: string;
  created_at: string;
}

export function AdminUserLogs() {
  const { dict, locale } = useI18n();
  const at = dict.adminUserlogs;
  const [sub, setSub] = useState<"rename" | "modify">("rename");
  const [uid, setUid] = useState("");
  const [page, setPage] = useState(1);
  const [renames, setRenames] = useState<RenameRow[]>([]);
  const [modifies, setModifies] = useState<ModifyRow[]>([]);
  const [total, setTotal] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const p = new URLSearchParams({ page: String(page), per_page: "20" });
    if (uid.trim()) p.set("uid", uid.trim());
    try {
      if (sub === "rename") {
        const r = await api.get<{ rows: RenameRow[]; total: number }>(
          `/api/v1/admin/rename-logs?${p}`,
        );
        setRenames(r.rows);
        setTotal(r.total);
      } else {
        const r = await api.get<{ rows: ModifyRow[]; total: number }>(
          `/api/v1/admin/modify-logs?${p}`,
        );
        setModifies(r.rows);
        setTotal(r.total);
      }
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : at.loadFail);
    }
  }, [sub, uid, page, at.loadFail]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="flex flex-col gap-3">
      {msg && (
        <p className="rounded-[var(--r-md)] bg-sky-soft p-3 text-sm text-ink">
          {msg}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["rename", at.tabRename],
              ["modify", at.tabModify],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              aria-pressed={sub === k}
              onClick={() => {
                setSub(k);
                setPage(1);
              }}
              className={`min-h-11 rounded-full px-4 text-sm font-bold ${sub === k ? "bg-[var(--tone-brand)] text-[var(--text-on-accent)]" : CELL_CARD_SUB}`}
            >
              {l}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-xs">
          {at.fUid}
          <input
            value={uid}
            onChange={(e) => {
              setUid(e.target.value);
              setPage(1);
            }}
            placeholder={at.qAll}
            className={INPUT_W32}
          />
        </label>
      </div>

      {sub === "rename" ? (
        <table className="nexus-table text-xs">
          <thead>
            <tr>
              <th scope="col" className="colhead">{at.thId}</th>
              <th scope="col" className="colhead">{at.thUser}</th>
              <th scope="col" className="colhead">{at.thOldName}</th>
              <th scope="col" className="colhead">{at.thNewName}</th>
              <th scope="col" className="colhead">{at.thOperator}</th>
              <th scope="col" className="colhead">{at.thTime}</th>
            </tr>
          </thead>
          <tbody>
            {renames.map((r) => (
              <tr key={r.id}>
                <td className="num">{r.id}</td>
                <td>
                  <a
                    href={`/admin/users/${r.uid}`}
                    className="font-bold text-link"
                  >
                    {r.username}
                  </a>
                </td>
                <td>{r.old_name}</td>
                <td className="font-bold">{r.new_name}</td>
                <td>{r.operator_name ?? "—"}</td>
                <td className="text-sub">
                  {new Date(r.created_at).toLocaleString(dateLocale(locale))}
                </td>
              </tr>
            ))}
            {renames.length === 0 && (
              <tr>
                <td colSpan={6} className="py-6 text-center text-sub">
                  {at.renameEmpty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      ) : (
        <table className="nexus-table text-xs">
          <thead>
            <tr>
              <th scope="col" className="colhead">{at.thId}</th>
              <th scope="col" className="colhead">{at.thUser}</th>
              <th scope="col" className="colhead">{at.thContent}</th>
              <th scope="col" className="colhead">{at.thOperator}</th>
              <th scope="col" className="colhead">{at.thTime}</th>
            </tr>
          </thead>
          <tbody>
            {modifies.map((r) => (
              <tr key={r.id}>
                <td className="num">{r.id}</td>
                <td>
                  <a
                    href={`/admin/users/${r.uid}`}
                    className="font-bold text-link"
                  >
                    {r.username}
                  </a>
                </td>
                <td>{r.content}</td>
                <td>{r.modifier_name ?? "—"}</td>
                <td className="text-sub">
                  {new Date(r.created_at).toLocaleString(dateLocale(locale))}
                </td>
              </tr>
            ))}
            {modifies.length === 0 && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-sub">
                  {at.modifyEmpty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      <Pager
        page={page}
        pages={Math.max(1, Math.ceil(total / 20))}
        total={total}
        onStep={setPage}
      />
    </div>
  );
}
