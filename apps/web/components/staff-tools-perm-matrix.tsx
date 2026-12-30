"use client";

import { Fragment, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";

import type { PermDef, PermMatrixData, RoleDef } from "./staff-tools-perm";

/** 权限配置面板·角色权限矩阵（从 components/staff-tools-perm.tsx
 *  按域拆出）：勾选即生效（仅站长可改）。
 *  等级为累进式，勾选低档会同时作用于更高档；
 *  职务权限仅对持有该职务的用户生效。 */

// 「未接入」徽标
const NOT_IMPL_TAG = "ml-1 rounded-full bg-sun/40 px-1.5 text-xs text-ink";
// 角色列表头 / 权限类别的显示名在 i18n（adminPerm.roleHeads / adminPerm.cats）；
// 取不到时回落后端下发的 name / 原始 key。

export function RoleMatrix({
  permData,
  roleDefs: _roleDefs,
  busy,
  setPermData,
  guard,
}: {
  permData: PermMatrixData | null;
  roleDefs: RoleDef[];
  busy: boolean;
  setPermData: React.Dispatch<React.SetStateAction<PermMatrixData | null>>;
  guard: (fn: () => Promise<void>, ok: string) => void;
}) {
  const { dict } = useI18n();
  const t = dict.adminPerm;
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const all = permData?.roles ?? [];
  const roles = all.filter(r =>
    !role || `${r.role_type}:${r.role_key}` === role);
  const terms = search.toLowerCase().trim().split(/\s+/);
  const rows = (permData?.permissions ?? []).filter(p => {
    const text = [p.name, p.key, p.descr, t.cats[p.category]].join(" ");
    return terms.every(k => text.toLowerCase().includes(k));
  });
  return (
    <section className="brand-panel p-4">
      <h2 className="mb-2 text-base font-bold">{t.matrixTitle}</h2>
      <p className="mb-3 text-xs text-sub">{t.matrixIntro}</p>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <input type="search" value={search} aria-label={dict.admin.filterPerms}
          placeholder={dict.admin.filterPerms}
          className="w-56 rounded-[var(--r-sm)] border border-line px-3"
          onChange={e => setSearch(e.target.value)} />
        <select value={role} onChange={e => setRole(e.target.value)}
          className="rounded-[var(--r-sm)] border border-line px-2"
          aria-label={t.roleIsRole}>
          <option value="">{dict.admin.allRoles}</option>
          {all.map(r => {
            const key = `${r.role_type}:${r.role_key}`;
            return <option key={key} value={key}>
              {t.roleHeads[r.role_key] ?? r.name}
            </option>;
          })}
        </select>
        <span role="status">
          {rows.length} / {permData?.permissions.length}
        </span>
      </div>
      <div className="brand-wide-table-scroll ux-admin-matrix">
        <table className="nexus-table text-xs">
          <thead>
            <tr>
              <th scope="col" className="colhead">
                {t.colPerm}
              </th>
              {roles.map((r) => (
                <th scope="col"
                  key={`${r.role_type}:${r.role_key}`}
                  className="colhead text-center"
                  style={{ minWidth: 70 }}
                >
                  <span className="block">
                    {t.roleHeads[r.role_key] ?? r.name}
                  </span>
                  <span className="block text-xs font-normal">
                    {r.role_type === "class"
                      ? fmt(t.roleIsClass, { key: r.role_key })
                      : t.roleIsRole}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(
              rows.reduce<Record<string, PermDef[]>>(
                (m, x) => {
                  (m[x.category] ||= []).push(x);
                  return m;
                },
                {},
              ),
            ).map(([cat, items]) => (
              <Fragment key={cat}>
                <tr key={cat}>
                  <td
                    colSpan={1 + roles.length}
                    className="bg-[var(--tone-brand-soft)] font-bold"
                  >
                    {t.cats[cat] ?? cat}
                  </td>
                </tr>
                {items.map((p) => (
                  <tr key={p.key}>
                    <td className="rowfollow">
                      <span className="font-bold">{p.name}</span>
                      {!p.implemented && (
                        <span
                          className={NOT_IMPL_TAG}
                          title={t.notImplTip}
                        >
                          {t.notImpl}
                        </span>
                      )}
                      <span className="block font-mono text-xs text-sub">
                        {p.key}
                      </span>
                    </td>
                    {roles.map((r) => {
                      const on = (permData?.grants ?? []).some(
                        (g) =>
                          g.role_type === r.role_type &&
                          g.role_key === r.role_key &&
                          g.permission_key === p.key,
                      );
                      return (
                        <td
                          key={`${r.role_type}:${r.role_key}:${p.key}`}
                          className="rowfollow text-center"
                        >
                          <label className="inline-flex items-center
                            justify-center rounded-[var(--r-sm)]">
                          <input
                            aria-label={`${p.name} · ${
                              t.roleHeads[r.role_key] ?? r.name
                            }`}
                            type="checkbox"
                            checked={on}
                            disabled={busy}
                            onChange={(e) =>
                              guard(
                                async () => {
                                  await api.put(
                                    "/api/v1/admin/permission-matrix",
                                    {
                                      items: [
                                        {
                                          role_type: r.role_type,
                                          role_key: r.role_key,
                                          permission_key: p.key,
                                          granted: e.target.checked,
                                        },
                                      ],
                                    },
                                  );
                                  setPermData((prev) => {
                                    if (!prev) return prev;
                                    const grants = e.target.checked
                                      ? [
                                          ...prev.grants,
                                          {
                                            role_type: r.role_type,
                                            role_key: r.role_key,
                                            permission_key: p.key,
                                          },
                                        ]
                                      : prev.grants.filter(
                                          (g) =>
                                            !(
                                              g.role_type === r.role_type &&
                                              g.role_key === r.role_key &&
                                              g.permission_key === p.key
                                            ),
                                        );
                                    return { ...prev, grants };
                                  });
                                },
                                e.target.checked ? t.granted : t.revoked,
                              )
                            }
                          />
                          </label>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={1 + roles.length}
                  className="py-4 text-center text-sub">
                  {search ? dict.admin.noPerms : t.permEmpty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
