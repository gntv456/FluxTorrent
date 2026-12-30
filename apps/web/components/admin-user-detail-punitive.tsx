"use client";

import { useI18n } from "@/i18n/client";
import { useAdminPermission } from "./use-admin-directory";

import type { Detail } from "./admin-user-detail-shared";
import { TAB_BTN_CLS } from "./admin-user-detail-actions-forms";
import { ClearTrafficButtons } from "./admin-user-detail-clear-traffic";

/** 后台用户详情·管理操作「处罚区」（2026-12-23 从 admin-user-detail-actions.tsx
 *  按域拆出）：禁下载 / 停权 / 禁言·解禁 / 封禁·解封 / 清空上传·下载量 /
 *  删号。状态仍在 admin-user-detail.tsx，经 props 注入、动作回调上抛；
 *  dangerCls 由调用方传（与 atomic 区的「改密码」共用一枚 danger 文字色）。 */

/** 下载/挂起切换按钮的两种态样式 */
const DANGER_CLS = "border border-line text-[var(--danger-text)]";
const MINT_CLS = "bg-[var(--tone-success)] text-[var(--tone-on-accent)]";
/** 下载开关按钮整串（避免行内模板超宽） */
const DL_BTN_CLS = `${TAB_BTN_CLS}${DANGER_CLS}`.trim();

/** 圆角实底小按钮（薄荷绿/珊瑚红） */
const SOLID_BASE =
  "min-h-11 rounded-full px-4 text-xs font-bold " +
  "text-[var(--text-on-accent)]";
const SOLID_MINT_CLS = `${SOLID_BASE} bg-[var(--tone-success)]`;
const SOLID_CORAL_CLS = `${SOLID_BASE} bg-[var(--tone-danger)]`;

export function PunitiveActions(props: {
  d: Detail;
  busy: boolean;
  onToggle: (flag: "download_enabled" | "suspended") => void;
  onChangeStatus: (next: number) => void;
  onDeleteUser: () => void;
  onClearTraffic: (w: "up" | "down") => void;
  /** 与「改密码」共用的一枚 danger 文字色小按钮 */
  dangerCls: string;
}) {
  const u = useI18n().dict.userDetail;
  const { d, busy } = props;
  const flags = useAdminPermission("user.flags");
  const status = useAdminPermission("user.status");
  const remove = useAdminPermission("user.delete_disabled");
  const adjust = useAdminPermission("user.adjust");
  return (
    <>
      {flags && <>
      <button
        disabled={busy}
        onClick={() => props.onToggle("download_enabled")}
        className={
          d.download_enabled ? DL_BTN_CLS : `${TAB_BTN_CLS}${MINT_CLS}`
        }
      >
        {d.download_enabled ? u.btnDlDisable : u.btnDlEnable}
      </button>
      <button
        disabled={busy}
        onClick={() => props.onToggle("suspended")}
        className={`${TAB_BTN_CLS}${d.suspended ? MINT_CLS : DANGER_CLS}`}
      >
        {d.suspended ? u.btnUnsuspend : u.btnSuspend}
      </button>
      </>}
      {status && d.status === 1 && (
        <button
          disabled={busy}
          onClick={() => props.onChangeStatus(0)}
          className={SOLID_MINT_CLS}
        >
          {u.btnUnmute}
        </button>
      )}
      {status && d.status === 2 && (
        <button
          disabled={busy}
          onClick={() => props.onChangeStatus(0)}
          className={SOLID_MINT_CLS}
        >
          {u.btnUnban}
        </button>
      )}
      {status && d.status === 0 && (
        <button
          disabled={busy}
          onClick={() => props.onChangeStatus(1)}
          className={props.dangerCls}
        >
          {u.btnMute}
        </button>
      )}
      {status && d.status < 2 && (
        <button
          disabled={busy}
          onClick={() => props.onChangeStatus(2)}
          className={props.dangerCls}
        >
          {u.btnBan}
        </button>
      )}
      {adjust &&
        <ClearTrafficButtons {...props} dangerCls={props.dangerCls} />}
      {remove && d.status >= 2 && (
        <button
          disabled={busy}
          onClick={props.onDeleteUser}
          className={SOLID_CORAL_CLS}
        >
          {u.btnDeleteUser}
        </button>
      )}
    </>
  );
}
