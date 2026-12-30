"use client";

import { BTN_SM_BOLD } from "@/lib/ui-classes";
import { useContext } from "react";
import { AdminAccess } from "./use-admin-directory";

/**
 * 后台用户详情·管理操作面板（从 components/admin-user-detail.tsx 按域拆出）：
 * AdminActions 管理操作按钮墙 + 展开式管理表单。状态留在
 * admin-user-detail.tsx，经 props 全量注入（受控展示，动作回调上抛）。
 * 展开表单域拆至 ./admin-user-detail-actions-forms.tsx。
 */

import type { Detail } from "./admin-user-detail-shared";
import {
  AdminActionPanels,
  TAB_BTN_CLS,
} from "./admin-user-detail-actions-forms";
import { AdminActionPanelsMore } from "./admin-user-detail-actions-forms-more";
import { PunitiveActions } from "./admin-user-detail-punitive";
import { useI18n } from "@/i18n/client";

/** 面板切换按钮（激活/默认）样式 */
const ON_CLS = "bg-[var(--tone-brand-strong)] text-[var(--tone-on-accent)]";
const OFF_CLS = "border border-line";

/** 圆角描边小按钮（普通/danger 文案用） */
const PLAIN_BTN_CLS = BTN_SM_BOLD;
const DANGER_BTN_CLS = `${PLAIN_BTN_CLS} text-[var(--danger-text)]`;

export interface AdminActionsProps {
  d: Detail;
  busy: boolean;
  currency: string;
  classList: [number, string][];
  dict: {
    adminrename: Record<string, string>;
  };
  panel: "" | "class" | "role" | "perm" | "medal" | "item" | "jixiao";
  setPanel: (
    p: "" | "class" | "role" | "perm" | "medal" | "item" | "jixiao",
  ) => void;
  adjust: boolean;
  setAdjust: (v: boolean) => void;
  adj: {
    up: string;
    down: string;
    spark: string;
    invite: string;
    note: string;
    idem: string;
  };
  setAdj: (v: {
    up: string;
    down: string;
    spark: string;
    invite: string;
    note: string;
    idem: string;
  }) => void;
  classId: string;
  setClassId: (v: string) => void;
  roles: { key: string; name: string }[];
  roleKey: string;
  setRoleKey: (v: string) => void;
  roleExp: string;
  setRoleExp: (v: string) => void;
  newRole: { key: string; name: string; descr: string };
  setNewRole: (v: { key: string; name: string; descr: string }) => void;
  perms: {
    key: string;
    name: string | null;
    category: string | null;
    descr: string | null;
  }[];
  permKey: string;
  setPermKey: (v: string) => void;
  permGrant: "1" | "0" | "";
  setPermGrant: (v: "1" | "0" | "") => void;
  permData: {
    effective: string[];
    overrides: { permission_key: string; granted: boolean }[];
  } | null;
  medals: { id: number; name: string }[];
  medalId: string;
  setMedalId: (v: string) => void;
  medalDays: string;
  setMedalDays: (v: string) => void;
  items: { id: number; name: string; kind: string }[];
  itemId: string;
  setItemId: (v: string) => void;
  jixiaoTypes: { id: number; name: string }[];
  jixiaoTypeId: string;
  setJixiaoTypeId: (v: string) => void;
  jixiaoPeriod: string;
  setJixiaoPeriod: (v: string) => void;
  renameOpen: boolean;
  setRenameOpen: (v: boolean) => void;
  newName: string;
  setNewName: (v: string) => void;
  onSubmitAdjust: () => void;
  onSubmitClass: () => void;
  onSubmitRole: (grant: boolean) => void;
  onSubmitPerm: () => void;
  onSubmitMedal: () => void;
  onSubmitItem: () => void;
  onSubmitJixiao: () => void;
  onSubmitNewRole: () => void;
  onSubmitRename: () => void;
  onResetPass: () => void;
  onToggle: (flag: "download_enabled" | "suspended") => void;
  onChangeStatus: (next: number) => void;
  onDeleteUser: () => void;
  onClearTraffic: (w: "up" | "down") => void; // 清空流量：先 danger 确认
}

export function AdminActions(props: AdminActionsProps) {
  const { busy, dict, panel, setPanel, adjust, setAdjust } = props;
  const u = useI18n().dict.userDetail;
  const perms = useContext(AdminAccess);
  const can = (key: string) => perms.includes(key);
  const adjustAllowed = can("user.adjust");
  const resetAllowed = can("user.resetpass");
  const panels = [
    ["class", u.btnClass, can("user.class")],
    ["role", u.btnRole, can("roles.manage")],
    ["perm", u.btnPerm, can("user.class") && can("settings.manage")],
    ["medal", u.btnMedal, can("medal.manage")],
    ["item", u.btnItem, can("prop.manage") || adjustAllowed],
    ["jixiao", u.btnJixiao, can("jixiao.assign")],
  ] as const;
  const punitive = can("user.status") || can("user.flags") || adjustAllowed ||
    (can("user.delete_disabled") && props.d.status >= 2);
  if (!panels.some(x => x[2]) && !resetAllowed && !punitive) return null;
  // 操作按钮按语义分组（P2）：12+ 个按钮平铺一行折行，扫读性差。
  // 数值与身份是高频低危操作；惩戒/封禁是危险区，视觉隔开降低误触。
  const atomic = (
    <>
      {panels.map(([key, label, visible]) => visible && (
        <button
          key={key}
          disabled={busy}
          aria-expanded={panel === key}
          className={`${TAB_BTN_CLS}${panel === key ? ON_CLS : OFF_CLS}`}
          onClick={() => {
            setPanel(panel === key ? "" : key);
            props.setRenameOpen(false);
            setAdjust(false);
          }}
        >
          {label}
        </button>
      ))}
      {resetAllowed && <>
      <button
        disabled={busy}
        aria-expanded={props.renameOpen}
        className={`${TAB_BTN_CLS}${props.renameOpen ? ON_CLS : OFF_CLS}`}
        onClick={() => {
          props.setRenameOpen(!props.renameOpen);
          setPanel("");
          setAdjust(false);
        }}
      >
        {dict.adminrename.btn}
      </button>
      <button
        disabled={busy}
        onClick={props.onResetPass}
        className={PLAIN_BTN_CLS}
      >
        {u.btnResetPass}
      </button>
      </>}
    </>
  );
  return (
    <section className="brand-panel flex flex-col gap-3 p-4">
      <h2 className="text-base font-bold text-ink">{u.actionsTitle}</h2>
      <div className="grid gap-2 border-t border-line pt-3 md:grid-cols-2">
        <div className="flex flex-wrap gap-2">
          {adjustAllowed && <button
            className="brand-button"
            disabled={busy}
            aria-expanded={adjust}
            onClick={() => {
              props.setRenameOpen(false);
              setAdjust(!adjust);
              setPanel("");
            }}
          >
            {u.btnAdjust}
          </button>}
          {atomic}
        </div>
        {punitive && <div
          className="flex flex-wrap items-start gap-2 md:border-l
            md:border-line md:pl-3"
        >
          <PunitiveActions {...props} dangerCls={DANGER_BTN_CLS} />
        </div>}
      </div>

      <AdminActionPanels {...props} />
      <AdminActionPanelsMore {...props} />
    </section>
  );
}
