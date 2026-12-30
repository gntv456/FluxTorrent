"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { SectionKindsPanel } from "./admin-sections-kinds";
import { api, ApiError } from "@/lib/api-client";
import { AskDialog, useConfirm } from "@/components/ui/use-confirm";
import { AdminReadStatus } from "./admin-read";
import { SectionCatsPanel, SectionDictPanel } from "./admin-sections-dict";
import type {
  CategoryRow,
  DictRow,
  ModeRow,
  SectionKindMeta,
} from "./admin-sections-shared";
import { FIELD_INPUT_CLS, visibleKinds } from "./admin-sections-shared";

/** 第八轮 P3-12：维度管理（同类站 Section 组口径）
 *  分类模式（维度开关 + 归属分类 + 自动过审）+ 七维字典 CRUD。
 *  字典/分类归属拆至 ./admin-sections-dict.tsx；
 *  类型与常量拆至 ./admin-sections-shared.ts。 */

export function AdminSections() {
  const { dict } = useI18n();
  const at = dict.adminSections;
  const [modes, setModes] = useState<ModeRow[]>([]);
  const [kind, setKind] = useState("codec");
  const [kinds, setKinds] = useState<SectionKindMeta[]>([]);
  const [dicts, setDicts] = useState<DictRow[]>([]);
  const [cats, setCats] = useState<CategoryRow[]>([]);
  const [newMode, setNewMode] = useState("");
  const [newKind, setNewKind] = useState("");
  const [newKindLabel, setNewKindLabel] = useState("");
  const [dName, setDName] = useState("");
  const [dSort, setDSort] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [read, setRead] = useState<"pending" | "ready" | "failed">("pending");
  const [busy, setBusy] = useState(false);
  const loadSeq = useRef(0);
  const lock = useRef(false);
  const ask = useConfirm();

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setRead("pending");
    try {
      // 管理口含停用维度。全量字典一次取齐，切换时同步过滤，避免旧行错写。
      const [m, rows, c, k] = await Promise.all([
        api.get<ModeRow[]>("/api/v1/admin/section-modes"),
        api.get<DictRow[]>("/api/v1/admin/section-dict"),
        api.get<CategoryRow[]>("/api/v1/admin/categories"),
        api.get<SectionKindMeta[]>("/api/v1/admin/section-kinds"),
      ]);
      if (seq !== loadSeq.current) return;
      if (![m, rows, c, k].every(Array.isArray)) throw new Error();
      setModes(m);
      setDicts(rows);
      setCats(c);
      setKinds(k);
      setKind(prev => k.some(x => x.kind === prev) ? prev : k[0]?.kind ?? "");
      setRead("ready");
    } catch {
      if (seq === loadSeq.current) setRead("failed");
    }
  }, []);
  useEffect(() => {
    void load();
    return () => { loadSeq.current++; };
  }, [load]);
  useEffect(() => {
    setDName("");
    setDSort(0);
  }, [kind]);

  async function act(fn: () => Promise<unknown>, okMsg: string, modal = false) {
    if (lock.current || read !== "ready") return false;
    lock.current = true;
    setMsg(null);
    setProblem(null);
    setBusy(true);
    try {
      await fn();
      setMsg(okMsg);
      await load();
      return true;
    } catch (e) {
      const text = e instanceof ApiError ? e.message : at.opFail;
      if (modal) throw new Error(text);
      setProblem(text);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  if (read === "failed" || (read === "pending" && !busy)) {
    return <>
      {msg && <p role="status">{msg}</p>}
      <AdminReadStatus failed={read === "failed"} retry={load} />
    </>;
  }

  return (
    <>
      {problem && <p className="p-3 text-sm" role="alert">{problem}</p>}
      {msg && (
        <p role="status" className="bg-[var(--tone-brand-soft)] p-3 text-sm">
          {msg}
        </p>
      )}
      <SectionKindsPanel
        kinds={kinds}
        newKind={newKind}
        setNewKind={setNewKind}
        newKindLabel={newKindLabel}
        setNewKindLabel={setNewKindLabel}
        busy={busy}
        act={act}
      />
      <div className="flex flex-col gap-3">
        {/* 分类模式（B2：可见维度走 mode_kinds 关联表，旧 7 列退为兼容镜像）
            —— 勾选态来自 visible_kinds；自建维度也能在这里纳入管辖 */}
        <section className="brand-panel p-4">
          <h2 className="mb-2 text-base font-bold">{at.modesTitle}</h2>
          <p className="mb-3 text-xs text-sub">{at.modesHint}</p>
          <div className="flex flex-wrap items-end gap-2">
            <input
              disabled={busy}
              aria-label={at.phMode}
              value={newMode}
              onChange={(e) => setNewMode(e.target.value)}
              placeholder={at.phMode}
              className={`w-40 ${FIELD_INPUT_CLS}`}
            />
            <button
              disabled={busy || !newMode.trim()}
              className="brand-button"
              onClick={() =>
                act(async () => {
                  await api.post("/api/v1/admin/section-modes", {
                    name: newMode,
                  });
                  setNewMode("");
                }, at.modeCreated)
              }
            >
              {at.createMode}
            </button>
          </div>
          <table className="nexus-table mt-3 text-xs">
            <thead>
              <tr>
                <th scope="col" className="colhead">
                  ID
                </th>
                <th scope="col" className="colhead">
                  {at.thName}
                </th>
                <th scope="col" className="colhead">
                  {at.thVisibleKinds}
                </th>
                <th scope="col" className="colhead">
                  {at.thCategories}
                </th>
                <th scope="col" className="colhead text-right">
                  {at.thAction}
                </th>
              </tr>
            </thead>
            <tbody>
              {modes.map((m) => {
                const shownSet = visibleKinds(m, kinds);
                return (
                  <tr key={m.id}>
                    <td className="num">{m.id}</td>
                    <td className="font-bold">{m.name}</td>
                    <td>
                      <div className="flex flex-wrap gap-x-2 gap-y-1">
                        {kinds.map((k) => (
                          <label
                            key={k.kind}
                            className="flex items-center gap-1"
                          >
                            <input
                              type="checkbox"
                              aria-label={`${m.name} · ${k.label}`}
                              checked={shownSet.has(k.kind)}
                              disabled={busy}
                              onChange={(e) => {
                                const next = new Set(shownSet);
                                if (e.target.checked) next.add(k.kind);
                                else next.delete(k.kind);
                                act(
                                  () =>
                                    api.put(
                                      `/api/v1/admin/section-modes/${m.id}`,
                                      {
                                        name: m.name,
                                        visible_kinds: [...next],
                                      },
                                    ),
                                  at.saved,
                                );
                              }}
                            />
                            <span className="whitespace-nowrap">{k.label}</span>
                          </label>
                        ))}
                      </div>
                    </td>
                    <td className="num">{m.categories}</td>
                    <td className="text-right">
                      {m.id !== 1 && (
                        <button
                          className="cmgmt-act cmgmt-act--danger"
                          disabled={busy}
                          onClick={() => ask.open({
                            title: `${at.del} · ${m.name}`,
                            message: `${at.thCategories}：${m.categories}`,
                            tone: "danger",
                            run: () => act(
                              () => api.del(
                                `/api/v1/admin/section-modes/${m.id}`,
                              ), at.modeDeleted, true,
                            ),
                          })}
                        >
                          {at.del}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        {/* 维度管理（0085：站方自定义质量维度，NP 自定义 Section 口径） */}

        {/* 维度字典（拆至 ./admin-sections-dict.tsx） */}
        <SectionDictPanel
          kind={kind}
          setKind={setKind}
          kinds={kinds}
          dicts={dicts.filter(row => row.kind === kind)}
          dName={dName}
          setDName={setDName}
          dSort={dSort}
          setDSort={setDSort}
          busy={busy}
          act={act}
        />

        {/* 分类归属/自动过审（拆至 ./admin-sections-dict.tsx） */}
        <SectionCatsPanel cats={cats} modes={modes} busy={busy} act={act} />
      </div>
      <AskDialog {...ask} />
    </>
  );
}
