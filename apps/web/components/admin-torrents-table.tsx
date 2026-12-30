"use client";

import {
  approvalList,
  promoLabels,
  fmtBytes,
  type AdminTorrentRow,
} from "./admin-torrents-shared";
import { useRef, useState } from "react";
import { useI18n } from "@/i18n/client";

/** 种子批量工作台·列表表格（从 admin-torrents-list.tsx 按域拆出）。
 *  M4：触屏长按行 500ms 进入多选态（等价勾选该行），桌面 checkbox 不变。 */
export function TorrentTable(props: {
  data: { page: number; rows: AdminTorrentRow[] } | null;
  sel: Set<number>;
  setSel: React.Dispatch<React.SetStateAction<Set<number>>>;
  decide: (id: number, approve: boolean) => void;
  hr?: boolean;
}) {
  const { data, sel, setSel, decide } = props;
  const { dict } = useI18n();
  // M4 长按多选：长按行即勾选该行并进入多选；已选数量与批量操作条
  // 复用既有 sel 展示（admin-torrents-list）。每行 onActivate 各自绑定。
  // M4 长按多选：长按行 → 进入多选 + 勾选本行（每行独立计时器）
  const [multi, setMulti] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const makeMultiBind = (id: number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType !== "touch") return;
      pressTimer.current = setTimeout(() => {
        if (navigator.vibrate) navigator.vibrate(10);
        setMulti(true);
        setSel((prev) => new Set(prev).add(id));
      }, 500);
    },
    onPointerUp: () => {
      if (pressTimer.current) clearTimeout(pressTimer.current);
    },
    onPointerCancel: () => {
      if (pressTimer.current) clearTimeout(pressTimer.current);
    },
  });
  const at = dict.adminTorrents;
  const APPROVAL = approvalList(at.approval);
  const PROMO_LABEL = promoLabels(at.promo);
  return (
    <>
      {multi && (
        <p className="mb-2 text-xs font-bold text-sky">
          {at.multiSelectOn.replace("{n}", String(sel.size))}
          <button
            type="button"
            className="ml-2 underline"
            onClick={() => {
              setMulti(false);
              setSel(new Set());
            }}
          >
            {at.multiSelectExit}
          </button>
        </p>
      )}
      <table className={multi ? "nexus-table is-multiselect" : "nexus-table"}>
      <thead>
        <tr>
          <th scope="col" className="colhead w-10"></th>
          <th scope="col" className="colhead">ID</th>
          <th scope="col" className="colhead">{at.fName}</th>
          <th scope="col" className="colhead">{at.fOwner}</th>
          <th scope="col" className="colhead">{at.dimsCol}</th>
          <th scope="col" className="colhead">{at.thSize}</th>
          <th scope="col" className="colhead">{at.thSeeders}</th>
          <th scope="col" className="colhead">{at.fStatus}</th>
          <th scope="col" className="colhead">{at.fPos}</th>
          <th scope="col" className="colhead">{at.fPromo}</th>
          <th scope="col" className="colhead">{at.fPick}</th>
          <th scope="col" className="colhead">H&R</th>
          <th scope="col" className="colhead">{at.thAction}</th>
        </tr>
      </thead>
      <tbody>
        {data?.rows.map((t) => (
          <tr
            key={t.id}
            {...makeMultiBind(t.id)}
            onContextMenu={(e) => {
              // 长按在部分浏览器触发 contextmenu：进入多选时抑制菜单
              if (matchMedia("(pointer: coarse)").matches) {
                e.preventDefault();
                setSel((prev) => new Set(prev).add(t.id));
              }
            }}
          >
            <td>
              <label className="ux-check-cell">
              <input
                type="checkbox"
                aria-label={t.name}
                checked={sel.has(t.id)}
                onChange={(e) =>
                  setSel((prev) => {
                    const n = new Set(prev);
                    if (e.target.checked) n.add(t.id);
                    else n.delete(t.id);
                    return n;
                  })
                }
              />
              </label>
            </td>
            <td>{t.id}</td>
            <td className="max-w-[240px] truncate">
              <a className="font-bold text-link" href={`/torrents?id=${t.id}`}>
                {t.name}
              </a>
              {t.deny_reason && (
                <span className="ml-1 text-xs text-[var(--danger-text)]">
                  {t.deny_reason}
                </span>
              )}
            </td>
            <td className="text-xs">{t.owner_name ?? "—"}</td>
            <td className="max-w-[180px] text-xs text-sub">
              {t.sec_names?.length ? t.sec_names.join(" · ") : "—"}
            </td>
            <td className="text-xs">{fmtBytes(t.size)}</td>
            <td>
              {t.seeders} / {t.leechers}
            </td>
            <td>{APPROVAL[t.approval_status] ?? t.approval_status}</td>
            <td>
              {t.pos_state === 1 ? (
                <span className="text-[var(--text-brand)]">
                  {at.fPos}
                  {t.pos_state_until
                    ? `·${new Date(t.pos_state_until).toLocaleDateString()}`
                    : ""}
                </span>
              ) : (
                "—"
              )}
            </td>
            <td>
              {t.promotion ? (
                <span className="text-[var(--tone-success)]">
                  {PROMO_LABEL[t.promotion] ?? t.promotion}
                  {t.promotion_ends_at
                    ? `·${new Date(t.promotion_ends_at).toLocaleDateString()}`
                    : ""}
                </span>
              ) : (
                "—"
              )}
            </td>
            <td>
              {t.pick_type === 1 ? (
                <span className="text-[var(--danger-text)]">{at.optPickRec}</span>
              ) : t.pick_type === 2 ? (
                <span className="text-[var(--sun-text)]">
                  {at.optPickClassic}
                </span>
              ) : (
                "—"
              )}
            </td>
            <td>{t.hr ? <span className="text-[var(--danger-text)]">H&R</span> : "—"}</td>
            <td>
              {t.approval_status === 0 && (
                <>
                  <button
                    className="cmgmt-act"
                    onClick={() => decide(t.id, true)}
                  >
                    {APPROVAL[1]}
                  </button>
                  <button
                    className="cmgmt-act cmgmt-act--danger"
                    onClick={() => decide(t.id, false)}
                  >
                    {APPROVAL[2]}
                  </button>
                </>
              )}
            </td>
          </tr>
        ))}
        {data?.rows.length === 0 && (
          <tr>
            <td colSpan={13} className="py-6 text-center text-sub">
              {at.tableEmpty}
            </td>
          </tr>
        )}
      </tbody>
      </table>
    </>
  );
}
