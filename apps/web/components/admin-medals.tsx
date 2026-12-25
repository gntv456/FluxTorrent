"use client";

import { BTN_SM_BOLD } from "@/lib/ui-classes";

import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { Modal } from "@/components/modal";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { MedalIcon } from "@/components/medal-icon";
import { MedalRarityChip } from "@/components/medal-rarity-chip";
import {
  DEFAULT_MEDAL_RARITIES,
  isKnownRarity,
  type MedalRarity,
} from "@/lib/medal-rarity";
import {
  CUSTOM_RARITY,
  MedalImagePreview,
  RarityDict,
} from "@/components/admin-medals-rarity";
import { MedalHeldPanel } from "./admin-medals-held";
import type { MedalRow, UserMedalRow } from "./admin-medals-shared";
import { MedalForm } from "./admin-medals-form";
import { useMedalUploadSession } from "./admin-medals-asset";
import { getTypeLabels } from "./admin-medals-shared";
import { useFlashMsg } from "./use-flash-msg";

/** 第八轮 P2-7：勋章管理（同类站 system/medals 简化口径）
 *  字典 CRUD + 全站持有浏览 + 回收（授予入口在用户详情页）。
 *  稀有度词表编辑与图片预览拆出 admin-medals-rarity.tsx；
 *  持有浏览拆至 ./admin-medals-held.tsx；类型拆至
 *  ./admin-medals-shared.ts（300 门禁）。 */

/** 圆角描边小按钮（取消） */
const PLAIN_BTN_CLS = BTN_SM_BOLD;
/** 「限定」徽标 */
const LIMITED_CHIP_CLS =
  "ml-1 rounded-full bg-coral/20 px-1.5 text-xs text-[var(--danger-text)]";

export function AdminMedals() {
  const { currency, dict } = useI18n();
  const at = dict.adminMedals;
  const GET_TYPE = getTypeLabels(at.getType);
  const [rows, setRows] = useState<MedalRow[]>([]);
  const [held, setHeld] = useState<UserMedalRow[]>([]);
  const [heldUid, setHeldUid] = useState("");
  const [edit, setEdit] = useState<{ id: number | null; f: Partial<MedalRow> }>(
    { id: null, f: { name: "", get_type: 2, category_id: 0, limited: false } },
  );
  const { msg, flash, reset } = useFlashMsg();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const upload = useMedalUploadSession();
  const [formOpen, setFormOpen] = useState(false);
  /** 稀有度选「自定义…」时为 true（DB 列是自由文本，允许站长新增稀有度） */
  const [customRarity, setCustomRarity] = useState(false);
  /** 稀有度词表（0143）：下拉候选与列表标签都读它 */
  const [rarities, setRarities] = useState<MedalRarity[]>(
    DEFAULT_MEDAL_RARITIES,
  );

  const blankForm = {
    id: null,
    f: { name: "", get_type: 2, category_id: 0, limited: false },
  };
  const resetForm = () => {
    setEdit(blankForm);
    setCustomRarity(false);
  };
  function openNew() {
    if (busyRef.current || upload.busyRef.current) return;
    reset();
    upload.reset();
    setFormOpen(true);
    resetForm();
  }
  function startEdit(m: MedalRow) {
    if (busyRef.current || upload.busyRef.current) return;
    reset();
    upload.reset();
    setFormOpen(true);
    setEdit({ id: m.id, f: { ...m } });
    setCustomRarity(false);
  }
  function closeForm() {
    if (busyRef.current || upload.busyRef.current) return;
    finishClose();
  }
  /** 显式取消可中止在途上传并关闭；遮罩/ESC 仍由 closeForm 挡住误关。 */
  function cancelForm() {
    if (busyRef.current) return;
    finishClose();
  }
  function finishClose() {
    upload.reset();
    setFormOpen(false);
    resetForm();
    reset();
  }
  // 已有值不在候选表里（历史数据 / 站长自定义）→ 自动落到自定义输入
  const rarityIsCustom =
    customRarity ||
    (!!edit.f.rarity && !isKnownRarity(rarities, edit.f.rarity));

  const load = useCallback(async () => {
    try {
      setRows(await api.get<MedalRow[]>("/api/v1/admin/medals"));
      // 词表拉不到就用内置兜底，不让整个面板报错
      setRarities(
        await api
          .get<MedalRarity[]>("/api/v1/admin/medal-rarities")
          .catch(() => DEFAULT_MEDAL_RARITIES),
      );
      const q = heldUid.trim()
        ? `?uid=${encodeURIComponent(heldUid.trim())}`
        : "";
      // 后端返回分页信封 {rows,total,page,per_page}（0096 前是裸数组，双形态兼容）
      const r = await api.get<UserMedalRow[] | { rows: UserMedalRow[] }>(
        `/api/v1/admin/user-medals${q}`,
      );
      setHeld(Array.isArray(r) ? r : r.rows);
    } catch (e) {
      flash(e instanceof ApiError ? e.message : at.loadFail);
    }
  }, [heldUid, at.loadFail, flash]);
  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    if (busyRef.current || upload.busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (edit.id === null) await api.post("/api/v1/admin/medals", edit.f);
      else await api.put(`/api/v1/admin/medals/${edit.id}`, edit.f);
      flash(at.saved);
      resetForm();
      upload.reset();
      setFormOpen(false);
      await load();
    } catch (e) {
      flash(e instanceof ApiError ? e.message : at.opFail);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const inp =
    "min-h-11 rounded-[var(--r-sm)] border border-line bg-cloud " +
    "px-2 text-sm outline-none focus:border-sky";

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

        <table className="nexus-table text-xs">
          <thead>
            <tr>
              <th scope="col" className="colhead">{at.thId}</th>
              <th scope="col" className="colhead">{at.thIcon}</th>
              <th scope="col" className="colhead">{at.thName}</th>
              <th scope="col" className="colhead">{at.thGetType}</th>
              <th scope="col" className="colhead">{at.thRarity}</th>
              <th scope="col" className="colhead">{at.thPrice}</th>
              <th scope="col" className="colhead">{at.thBonus}</th>
              <th scope="col" className="colhead">{at.thDuration}</th>
              <th scope="col" className="colhead">{at.thHeld}</th>
              <th scope="col" className="colhead text-right">
                {at.thAction}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td className="num">{m.id}</td>
                <td>
                  <MedalIcon src={m.asset_ref} size={28} title={m.name} />
                </td>
                <td className="font-bold">
                  {m.name}
                  {m.limited && (
                    <span className={LIMITED_CHIP_CLS}>{at.limitedChip}</span>
                  )}
                </td>
                <td>{GET_TYPE[m.get_type] ?? m.get_type}</td>
                <td>
                  {m.rarity ? (
                    <MedalRarityChip list={rarities} value={m.rarity} />
                  ) : (
                    "—"
                  )}
                </td>
                <td className="num">{m.price ?? "—"}</td>
                <td className="num">{m.bonus_addition_factor ?? 0}</td>
                <td className="num">{m.duration_days ?? at.forever}</td>
                <td className="num">{m.held_count}</td>
                <td className="text-right">
                  <button
                    className="cmgmt-act"
                    disabled={busy}
                    onClick={() => startEdit(m)}
                  >
                    {at.edit}
                  </button>
                  <button
                    className="cmgmt-act cmgmt-act--danger"
                    disabled={busy}
                    onClick={async () => {
                      try {
                        await api.del(`/api/v1/admin/medals/${m.id}`);
                        flash(at.deleted);
                        await load();
                      } catch (e) {
                        flash(e instanceof ApiError ? e.message : at.delFail);
                      }
                    }}
                  >
                    {at.del}
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={10} className="py-6 text-center text-sub">
                  {at.empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>

        <RarityDict rows={rarities} onChanged={load} flash={flash} />

        {/* 持有浏览/回收（拆至 ./admin-medals-held.tsx） */}
        <MedalHeldPanel
          held={held}
          heldUid={heldUid}
          setHeldUid={setHeldUid}
          busy={busy}
          flash={flash}
          load={load}
        />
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
        <MedalForm
          edit={edit}
          setEdit={setEdit}
          rarities={rarities}
          customRarity={customRarity}
          setCustomRarity={setCustomRarity}
          rarityIsCustom={rarityIsCustom}
          save={save}
          onCancel={cancelForm}
          busy={busy}
          uploading={upload.uploading}
          uploadSession={upload.session}
          onUploadBusy={upload.setBusy}
          msg={msg}
          inp={inp}
          currency={currency}
          flash={flash}
          plainBtn={PLAIN_BTN_CLS}
        />
      </Modal>
    </>
  );
}
