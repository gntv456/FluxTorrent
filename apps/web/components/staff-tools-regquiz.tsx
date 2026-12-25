"use client";

/**
 * 注册答题题库后台（0372 M5）：`?tool=regquiz`。
 * 题库 CRUD + 批量导入 + 近 N 天通过率。与「一次性邮箱域名」同属
 * 注册准入链（前置答题闸），但它是内容面而非拦截名单，故独立工具页。
 *
 * 出题口径：单选；选项 2-6 个；answer_index 0 基。判分票据由
 * /auth/quiz-challenge 签发（Redis 一次性），本页不改判分逻辑。
 * 表单与导入收进 Modal，组件本体在 staff-tools-regquiz-parts.tsx。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "@/components/modal";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import {
  RegQuizForm,
  RegQuizImport,
  useGuard,
  type ListResp,
  type QuizRow,
} from "./staff-tools-regquiz-parts";

export function StaffRegQuizPanel({ flash }: { flash: (m: string) => void }) {
  const { dict } = useI18n();
  const t = dict.stafftools;
  const [data, setData] = useState<ListResp | null>(null);
  const [editRow, setEditRow] = useState<QuizRow | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [modalBusy, setModalBusy] = useState(false);
  const busyRef = useRef(false);
  const { run } = useGuard(flash);

  const markModalBusy = useCallback((b: boolean) => {
    busyRef.current = b;
    setModalBusy(b);
  }, []);

  const load = useCallback(async () => {
    try {
      setData(await api.get<ListResp>("/api/v1/admin/reg-quiz?limit=500"));
    } catch {
      setData(null);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  function openNew() {
    if (busyRef.current) return;
    setEditRow(null);
    setFormOpen(true);
  }

  function startEdit(r: QuizRow) {
    if (busyRef.current) return;
    setEditRow(r);
    setFormOpen(true);
  }

  function openImport() {
    if (busyRef.current) return;
    setImportOpen(true);
  }

  function closeForm() {
    if (busyRef.current) return;
    setFormOpen(false);
    setEditRow(null);
  }

  function closeImport() {
    if (busyRef.current) return;
    setImportOpen(false);
  }

  function afterWrite() {
    setFormOpen(false);
    setEditRow(null);
    void load();
  }

  function afterImport() {
    setImportOpen(false);
    void load();
  }

  function toggle(r: QuizRow) {
    void run(async () => {
      await api.post("/api/v1/admin/reg-quiz/update", {
        id: r.id,
        enabled: !r.enabled,
      });
      await load();
    });
  }

  function doDelete(id: number) {
    void run(async () => {
      await api.post("/api/v1/admin/reg-quiz/delete", { ids: [id] });
      await load();
    }, t.rqDeleted);
  }

  const st = data?.stats;
  const rate = st ? Math.round((st.pass_rate ?? 0) * 100) : 0;

  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="brand-button"
            disabled={modalBusy}
            onClick={openNew}
          >
            {t.rqNew}
          </button>
          <button
            type="button"
            className="brand-button"
            disabled={modalBusy}
            onClick={openImport}
          >
            {t.rqImport}
          </button>
        </div>

        <section className="brand-panel p-4">
          {st && (
            <p className="mb-3 text-xs text-sub">
              {fmt(t.rqStats, {
                total: data?.total ?? 0,
                days: st.days,
                attempts: st.attempts,
                rate,
              })}
            </p>
          )}
          <table className="nexus-table">
            <thead>
              <tr>
                <th scope="col" className="colhead">
                  {t.rqColId}
                </th>
                <th scope="col" className="colhead">
                  {t.rqColCategory}
                </th>
                <th scope="col" className="colhead">
                  {t.rqColQuestion}
                </th>
                <th scope="col" className="colhead">
                  {t.rqColAnswer}
                </th>
                <th scope="col" className="colhead">
                  {t.rqColEnabled}
                </th>
                <th scope="col" className="colhead text-right">
                  {dict.cmgmt.colActions}
                </th>
              </tr>
            </thead>
            <tbody>
              {(data?.items ?? []).map((r) => (
                <tr key={r.id}>
                  <td className="num">{r.id}</td>
                  <td>{r.category}</td>
                  <td className="max-w-[360px]">{r.question}</td>
                  <td>{(r.options ?? [])[r.answer_index] ?? "—"}</td>
                  <td>{r.enabled ? t.rqOn : t.rqOff}</td>
                  <td className="whitespace-nowrap text-right">
                    <button
                      type="button"
                      className="cmgmt-act cmgmt-act--ok"
                      onClick={() => startEdit(r)}
                    >
                      {t.rqEditBtn}
                    </button>
                    <button
                      type="button"
                      className="cmgmt-act"
                      onClick={() => toggle(r)}
                    >
                      {r.enabled ? t.rqOff : t.rqOn}
                    </button>
                    <button
                      type="button"
                      className="cmgmt-act cmgmt-act--danger"
                      onClick={() => doDelete(r.id)}
                    >
                      {dict.cmgmt.btnDelete}
                    </button>
                  </td>
                </tr>
              ))}
              {data !== null && (data.items ?? []).length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="py-6 text-center text-sub"
                  >
                    {t.rqEmpty}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={
          editRow === null
            ? t.rqNew
            : fmt(t.rqEditTitle, { id: editRow.id })
        }
      >
        <RegQuizForm
          editRow={editRow}
          flash={flash}
          onDone={afterWrite}
          onCancel={closeForm}
          onBusy={markModalBusy}
        />
      </Modal>

      <Modal
        open={importOpen}
        onClose={closeImport}
        title={t.rqImport}
      >
        <RegQuizImport
          flash={flash}
          onDone={afterImport}
          onCancel={closeImport}
          onBusy={markModalBusy}
        />
      </Modal>
    </>
  );
}
