"use client";

import { PropsForm } from "./admin-props-form";

import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { Modal } from "@/components/modal";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { FramesPanel } from "@/components/admin-props-frames";
import { PropsPanel } from "./admin-props-user-bag";
import { OrdersPanel } from "./admin-orders-panel";
import { VoucherPanel } from "./admin-props-vouchers";
import type {
  EditState,
  FrameRow,
  ShopItemRow,
  UserPropRow,
} from "./admin-props-shared";
import { PropsTable, type PropsEditForm } from "./admin-props-table";

/** 第八轮 P2-8：道具管理（同类站 prop/props + prop/user-props 口径）
 *  道具 CRUD（上下架）+ 用户背包浏览与回收；头像框库拆出
 *  admin-props-frames.tsx；类型/常量拆至 ./admin-props-shared.ts；
 *  用户背包拆至 ./admin-props-user-bag.tsx（300 门禁）。 */

export const EMPTY_EDIT: EditState = {
  id: null,
  f: {
    name: "",
    kind: "custom_title",
    price: "0",
    config: "{}",
    active: true,
    stockQuota: "",
  },
};

export function AdminProps() {
  const { currency, dict } = useI18n();
  const at = dict.adminProps;
  const [items, setItems] = useState<ShopItemRow[]>([]);
  const [props, setProps] = useState<UserPropRow[]>([]);
  const [frames, setFrames] = useState<FrameRow[]>([]);
  const [uid, setUid] = useState("");
  const [edit, setEdit] = useState<EditState>(EMPTY_EDIT);
  const [formOpen, setFormOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const savingRef = useRef(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = (m: string) => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
    setMsg(m);
    flashTimer.current = setTimeout(() => setMsg(null), 3000);
  };
  useEffect(() => () => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
  }, []);

  const load = useCallback(async () => {
    try {
      setItems(await api.get<ShopItemRow[]>("/api/v1/admin/shop-items"));
      const q = uid.trim() ? `?uid=${encodeURIComponent(uid.trim())}` : "";
      // 后端返回分页信封 {rows,total,page,per_page}（旧版是裸数组，双形态兼容）
      const r = await api.get<UserPropRow[] | { rows: UserPropRow[] }>(
        `/api/v1/admin/user-props${q}`,
      );
      setProps(Array.isArray(r) ? r : r.rows);
      setFrames(await api.get<FrameRow[]>("/api/v1/admin/avatar-frames"));
    } catch (e) {
      flash(e instanceof ApiError ? e.message : at.propsLoadFail);
    }
  }, [uid, at.propsLoadFail]);
  useEffect(() => {
    load();
  }, [load]);

  function openNew() {
    if (busy || savingRef.current) return;
    setMsg(null);
    setEdit(EMPTY_EDIT);
    setFormOpen(true);
  }

  function startEdit(id: number, f: PropsEditForm) {
    if (busy || savingRef.current) return;
    setMsg(null);
    setEdit({ id, f });
    setFormOpen(true);
  }

  function finishForm() {
    setFormOpen(false);
    setEdit(EMPTY_EDIT);
    setMsg(null);
  }

  function closeForm() {
    if (busy || savingRef.current) return;
    finishForm();
  }

  async function save() {
    if (savingRef.current) return;
    let config: unknown;
    try {
      config = JSON.parse(edit.f.config || "{}");
    } catch {
      flash(at.cfgBadJson);
      return;
    }
    // 装扮类自动补 slot/dressup（结构化字段只管效果键，槽位口径不该让站长手填）
    if (
      [
        "avatar_frame",
        "animated_avatar",
        "rainbow_id",
        "rainbow_name",
      ].includes(edit.f.kind)
    ) {
      const c = (config && typeof config === "object" ? config : {}) as Record<
        string,
        unknown
      >;
      c.dressup = true;
      c.slot =
        edit.f.kind === "rainbow_id" || edit.f.kind === "rainbow_name"
          ? "username"
          : "avatar";
      config = c;
    }
    savingRef.current = true;
    setBusy(true);
    try {
      const payload = {
        name: edit.f.name,
        kind: edit.f.kind,
        price: Number(edit.f.price) || 0,
        config,
        active: edit.f.active,
        stock_quota:
          edit.f.stockQuota.trim() === "" ? null : Number(edit.f.stockQuota),
      };
      if (edit.id === null) await api.post("/api/v1/admin/shop-items", payload);
      else await api.put(`/api/v1/admin/shop-items/${edit.id}`, payload);
      finishForm();
      flash(at.saved);
      await load();
    } catch (e) {
      flash(e instanceof ApiError ? e.message : at.opFail);
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        {msg && !formOpen && (
          <p className="rounded-[var(--r-md)] bg-sky-soft p-3 text-sm text-ink">
            {msg}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            className="brand-button"
            disabled={busy}
            onClick={openNew}
          >
            {at.formNew}
          </button>
        </div>

        <PropsTable
          items={items}
          currency={currency}
          busy={busy}
          onEdit={startEdit}
          onDel={async (id) => {
            try {
              const r = await api.del<{
                deleted?: number;
                disabled?: boolean;
              }>(`/api/v1/admin/shop-items/${id}`);
              flash(r?.disabled ? at.disabledWithHeld : at.deleted);
              await load();
            } catch (e) {
              flash(e instanceof ApiError ? e.message : at.delFail);
            }
          }}
        />

        <FramesPanel frames={frames} currency={currency} load={load} />

        <PropsPanel
          props={props}
          currency={currency}
          uid={uid}
          setUid={setUid}
          busy={busy}
          flash={flash}
          load={load}
        />

        {/* 券：读口与作废在同一块面板（UID 与背包共用，一次圈定两处都看） */}
        <VoucherPanel uid={uid} setUid={setUid} flash={flash} />

        {/* 订单中心（P2-1）：全站订单浏览，回收动作在背包/券面板 */}
        <OrdersPanel />
      </div>

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={
          edit.id === null
            ? at.formNew
            : fmt(at.formEdit, { id: edit.id })
        }
      >
        <PropsForm
          edit={edit}
          setEdit={setEdit}
          save={save}
          busy={busy}
          frames={frames}
          msg={msg}
          onCancel={closeForm}
        />
      </Modal>
    </>
  );
}
