"use client";

import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

/** 后台用户详情·确认对话框组（W-34 从 admin-user-detail.tsx 拆出）：
 *  禁言/封禁理由输入 + 改名/重置密码/删除用户三连确认——
 *  原先散在 hook 里的 window.confirm/prompt 全部收口到这两个对话框。 */

// 状态理由输入框样式（防 JSX 超宽）
const ASK_INPUT =
  "min-h-11 rounded-[var(--r-sm)] border border-line " +
  "bg-[var(--surface-card)] px-3 text-sm text-ink";

export type AskAct =
  | "rename"
  | "resetPass"
  | "deleteUser"
  | "clearUp"
  | "clearDown";

export function UserDetailDialogs({
  busy,
  askStatus,
  setAskStatus,
  statusReason,
  setStatusReason,
  askAct,
  setAskAct,
  username,
  newName,
  uid,
  onStatus,
  onAct,
}: {
  busy?: boolean;
  askStatus: 0 | 1 | 2 | null;
  setAskStatus: (v: 0 | 1 | 2 | null) => void;
  statusReason: string;
  setStatusReason: (v: string) => void;
  askAct: AskAct | null;
  setAskAct: (v: AskAct | null) => void;
  username: string;
  newName: string;
  uid: number;
  onStatus: (
    next: 0 | 1 | 2, reason: string,
  ) => void | boolean | Promise<boolean | void>;
  onAct: (act: AskAct) => void | boolean | Promise<boolean | void>;
}) {
  const { dict } = useI18n();
  const ud = dict.userDetail;
  return (
    <>
      <ConfirmDialog
        open={askStatus !== null}
        onClose={() => setAskStatus(null)}
        onConfirm={async () => {
          const reason = statusReason.trim();
          if (!askStatus || !reason || busy) return;
          const done = await onStatus(askStatus, reason);
          if (done !== false) setAskStatus(null);
        }}
        busy={busy}
        confirmDisabled={!statusReason.trim()}
        confirmLabel={askStatus === 2 ? ud.btnBan : ud.btnMute}
        message={`${username} (#${uid})`}
        tone="danger"
        title={askStatus === 2 ? ud.btnBan : ud.btnMute}
      >
        <label className="mt-2 flex flex-col gap-1 text-xs text-sub">
          {askStatus === 2 ? ud.banReason : ud.muteReason}
          <input
            value={statusReason}
            disabled={busy}
            maxLength={200}
            autoFocus
            onChange={(e) => setStatusReason(e.target.value)}
            className={ASK_INPUT}
          />
        </label>
      </ConfirmDialog>
      <ConfirmDialog
        open={askAct !== null}
        onClose={() => setAskAct(null)}
        busy={busy}
        onConfirm={async () => {
          if (askAct && !busy) {
            const done = await onAct(askAct);
            if (done !== false) setAskAct(null);
          }
        }}
        tone={
          askAct === "deleteUser" ||
          askAct === "clearUp" ||
          askAct === "clearDown"
            ? "danger"
            : "neutral"
        }
        // 清空流量不是「删除」：确认键写清空，别落到 danger 的默认文案
        confirmLabel={
          askAct === "clearUp" || askAct === "clearDown"
            ? ud.clearTrafficGo
            : undefined
        }
        title={
          askAct === "rename"
            ? dict.adminrename.btn
            : askAct === "resetPass"
              ? ud.btnResetPass
              : askAct === "clearUp"
                ? ud.btnClearUp
                : askAct === "clearDown"
                  ? ud.btnClearDown
                  : ud.btnDeleteUser
        }
        message={
          askAct === "rename"
            ? dict.adminrename.confirm
                .replace("{old}", username)
                .replace("{new}", newName.trim())
            : askAct === "resetPass"
              ? fmt(ud.resetPwdConfirm, { name: username })
              : askAct === "clearUp" || askAct === "clearDown"
                ? fmt(ud.clearTrafficConfirm, { name: username })
                : fmt(ud.delUserConfirm, { name: username, id: uid })
        }
        // 删号是约 50 张表的物理清理，且名字撞车时 uid 才是唯一身份——
        // 要求把用户名原样打一遍，确认钮才解禁。
        requireText={askAct === "deleteUser" ? username : undefined}
      />
    </>
  );
}
