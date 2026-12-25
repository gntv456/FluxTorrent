"use client";

import { ExamsForm } from "./admin-exams-form";

import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { Modal } from "@/components/modal";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { ExamsTable } from "./admin-exams-table";
import type { JixiaoTypeRow } from "./admin-exams-shared";
import {
  EMPTY_FORM,
  jsonToReqs,
  reqsToJson,
} from "./admin-exams-shared";

/** 第八轮 P3-13 + 0106 结构化改版：考核岗位类型配置
 *  指标门槛不再手写 JSON —— 下拉选指标 + 填数值（可多行 AND 组合）；
 *  加成规则也不再写代码：选档位数（每 N 个达标月）和加成百分比。
 *  底层仍存 min_requirements / bonus_rules JSONB，兼容旧数据。
 *  岗位表拆至 ./admin-exams-table.tsx；指标目录与换算拆至
 *  ./admin-exams-shared.ts。 */

/** 「+ 添加指标」小按钮 */
export function AdminExams() {
  const { currency, dict } = useI18n();
  const t = dict.adminExams;
  const [rows, setRows] = useState<JixiaoTypeRow[]>([]);
  const blankEdit = () => ({
    id: null as number | null,
    f: { ...EMPTY_FORM, reqs: [...EMPTY_FORM.reqs] },
  });
  const [edit, setEdit] = useState<{ id: number | null; f: typeof EMPTY_FORM }>(
    blankEdit,
  );
  const [formOpen, setFormOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const savingRef = useRef(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = (m: string) => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
    setMsg(m);
    flashTimer.current = setTimeout(() => setMsg(null), 3500);
  };
  useEffect(() => () => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
  }, []);

  const load = useCallback(async () => {
    try {
      setRows(await api.get<JixiaoTypeRow[]>("/api/v1/admin/jixiao-types"));
    } catch (e) {
      flash(e instanceof ApiError ? e.message : t.loadFail);
    }
  }, [t.loadFail]);
  useEffect(() => {
    load();
  }, [load]);

  function startEdit(r: JixiaoTypeRow) {
    if (busy || savingRef.current) return;
    const rules = r.bonus_rules as {
      months_per_step?: number;
      percent_per_step?: number;
    };
    setMsg(null);
    setFormOpen(true);
    setEdit({
      id: r.id,
      f: {
        name: r.name,
        base_pay: String(r.base_pay),
        description: r.description ?? "",
        reqs: jsonToReqs(r.min_requirements ?? {}),
        bonusStep: String(rules.months_per_step ?? 3),
        bonusPct: String(rules.percent_per_step ?? 10),
      },
    });
  }

  function openNew() {
    if (busy || savingRef.current) return;
    setMsg(null);
    setEdit(blankEdit());
    setFormOpen(true);
  }

  function finishForm() {
    setFormOpen(false);
    setEdit(blankEdit());
    setMsg(null);
  }

  function closeForm() {
    if (busy || savingRef.current) return;
    finishForm();
  }

  async function save() {
    if (savingRef.current) return;
    savingRef.current = true;
    setBusy(true);
    try {
      const payload = {
        name: edit.f.name,
        metrics: {},
        base_pay: Number(edit.f.base_pay) || 0,
        min_requirements: reqsToJson(edit.f.reqs),
        // bonus_rules 结构化落库（当前结算走 site_settings 全局配置，
        // 此处存岗位级意图，后续按岗位覆盖时直接可用）
        bonus_rules: {
          months_per_step: Number(edit.f.bonusStep) || 3,
          percent_per_step: Number(edit.f.bonusPct) || 0,
        },
        description: edit.f.description,
      };
      if (edit.id === null)
        await api.post("/api/v1/admin/jixiao-types", payload);
      else await api.put(`/api/v1/admin/jixiao-types/${edit.id}`, payload);
      finishForm();
      flash(t.saved);
      await load();
    } catch (e) {
      flash(e instanceof ApiError ? e.message : t.actionFail);
    } finally {
      savingRef.current = false;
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
            {t.formTitleNew}
          </button>
        </div>

        {/* 岗位表（拆至 ./admin-exams-table.tsx） */}
        <ExamsTable
          rows={rows}
          busy={busy}
          currency={currency}
          flash={flash}
          load={load}
          startEdit={startEdit}
        />
      </div>
      <Modal
        open={formOpen}
        onClose={closeForm}
        title={
          edit.id === null
            ? t.formTitleNew
            : fmt(t.formTitleEdit, { id: edit.id })
        }
      >
        <ExamsForm
          edit={edit}
          setEdit={setEdit}
          save={save}
          busy={busy}
          msg={msg}
          onCancel={closeForm}
        />
      </Modal>
    </>
  );
}
