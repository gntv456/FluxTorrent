"use client";

/**
 * 维度管理·维度字典与分类归属子面板（从 components/admin-sections.tsx
 * 按域拆出）：维度字典 CRUD 与分类归属模式/自动过审开关表。
 * 数据与动作回调留在父组件注入。
 */

import { api } from "@/lib/api-client";
import type {
  CategoryRow,
  DictRow,
  ModeRow,
  SectionAction,
  SectionKindMeta,
} from "./admin-sections-shared";
import {
  FIELD_INPUT_CLS,
  MODE_SELECT_CLS,
  SELECT_FIELD_CLS,
} from "./admin-sections-shared";
import { useI18n } from "@/i18n/client";
import { useConfirm, AskDialog } from "@/components/ui/use-confirm";

interface DictPanelProps {
  kind: string;
  setKind: (v: string) => void;
  kinds: SectionKindMeta[];
  dicts: DictRow[];
  dName: string;
  setDName: (v: string) => void;
  dSort: number;
  setDSort: (v: number) => void;
  busy: boolean;
  act: SectionAction;
}

/** 维度字典 */
export function SectionDictPanel(props: DictPanelProps) {
  const { kind, setKind, kinds, dicts, dName, setDName, dSort, setDSort } =
    props;
  const { busy, act } = props;
  const at = useI18n().dict.adminSections;
  // P2 清偿：字典改名走 ConfirmDialog 输入槽（window.prompt 退役）
  const ask = useConfirm();
  return (
    <section className="brand-panel p-4">
      <h2 className="mb-2 text-base font-bold">{at.dictTitle}</h2>
      <div className="mb-2 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs">
          {at.fKind}
          <select
            value={kind}
            disabled={busy || !kind}
            aria-label={at.fKind}
            onChange={(e) => setKind(e.target.value)}
            className={SELECT_FIELD_CLS}
          >
            {kinds.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <input
          disabled={busy || !kind}
          aria-label={at.phName}
          value={dName}
          onChange={(e) => setDName(e.target.value)}
          placeholder={at.phName}
          className={`w-36 ${FIELD_INPUT_CLS}`}
        />
        <input
          type="number"
          disabled={busy || !kind}
          aria-label={at.phSort}
          value={dSort}
          onChange={(e) => setDSort(Number(e.target.value))}
          placeholder={at.phSort}
          className={`w-20 ${FIELD_INPUT_CLS}`}
        />
        <button
          disabled={busy || !kind || !dName.trim()}
          className="brand-button"
          onClick={() =>
            act(async () => {
              await api.post("/api/v1/admin/section-dict", {
                kind,
                name: dName,
                sort: dSort,
              });
              setDName("");
            }, at.added)
          }
        >
          {at.add}
        </button>
      </div>
      <table className="nexus-table text-xs">
        <thead>
          <tr>
            <th scope="col" className="colhead">{at.thId}</th>
            <th scope="col" className="colhead">{at.thName}</th>
            <th scope="col" className="colhead">{at.thSort}</th>
            <th scope="col" className="colhead text-right">{at.thAction}</th>
          </tr>
        </thead>
        <tbody>
          {dicts.map((d) => (
            <tr key={d.id}>
              <td className="num">{d.id}</td>
              <td>{d.name}</td>
              <td className="num">{d.sort}</td>
              <td className="text-right">
                <button
                  className="cmgmt-act"
                  disabled={busy}
                  onClick={() => {
                    ask.open({
                      title: at.rename,
                      label: at.renamePrompt,
                      initial: d.name,
                      run: (nn) => {
                        const name = nn.trim();
                        if (!name) throw new Error(at.renamePrompt);
                        if (name === d.name) return;
                        return act(
                          () => api.put(
                            `/api/v1/admin/section-dict/${d.id}`,
                            { kind, name, sort: d.sort, mode_id: d.mode_id },
                          ),
                          at.saved, true,
                        );
                      },
                    });
                  }}
                >
                  {at.rename}
                </button>
                <button
                  className="cmgmt-act cmgmt-act--danger"
                  disabled={busy}
                  onClick={() => ask.open({
                    title: `${at.del} · ${d.name}`,
                    tone: "danger",
                    run: () => act(
                      () =>
                        api.del(
                          `/api/v1/admin/section-dict/${d.id}?kind=${kind}`,
                        ),
                      at.deleted, true,
                    ),
                  })}
                >
                  {at.del}
                </button>
              </td>
            </tr>
          ))}
          {dicts.length === 0 && (
            <tr>
              <td colSpan={4} className="py-6 text-center text-sub">
                {at.empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <AskDialog {...ask} />
    </section>
  );
}

interface CatsPanelProps {
  cats: CategoryRow[];
  modes: ModeRow[];
  busy: boolean;
  act: SectionAction;
}

/** 分类归属模式 / 自动过审 */
export function SectionCatsPanel({ cats, modes, busy, act }: CatsPanelProps) {
  const { dict } = useI18n();
  const at = dict.adminSections;
  return (
    <section className="brand-panel p-4">
      <h2 className="mb-2 text-base font-bold">{at.catsTitle}</h2>
      <p className="mb-3 text-xs text-sub">{at.catsHint}</p>
      <table className="nexus-table text-xs">
        <thead>
          <tr>
            <th scope="col" className="colhead">{at.thId}</th>
            <th scope="col" className="colhead">{at.thCats}</th>
            <th scope="col" className="colhead">{at.thTorrents}</th>
            <th scope="col" className="colhead">{at.thMode}</th>
            <th scope="col" className="colhead">{at.thAuto}</th>
          </tr>
        </thead>
        <tbody>
          {cats.map((c) => (
            <tr key={c.id}>
              <td className="num">{c.id}</td>
              <td className="font-bold">{c.name}</td>
              <td className="num">{c.torrents}</td>
              <td>
                <select
                  aria-label={`${at.thMode} · ${c.name}`}
                  value={c.mode_id ?? 0}
                  disabled={busy}
                  className={MODE_SELECT_CLS}
                  onChange={(e) =>
                    act(
                      () =>
                        api.put(`/api/v1/admin/categories/${c.id}/flags`, {
                          mode_id: Number(e.target.value),
                        }),
                      at.saved,
                    )
                  }
                >
                  <option value={0}>{dict.adminTagdict.optAllModes}</option>
                  {modes.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </td>
              <td className="text-center">
                <label className="ux-check-cell">
                <input
                  type="checkbox"
                  aria-label={`${at.thAuto} · ${c.name}`}
                  disabled={busy}
                  checked={Boolean(c.auto_approve)}
                  onChange={(e) =>
                    act(
                      () =>
                        api.put(`/api/v1/admin/categories/${c.id}/flags`, {
                          auto_approve: e.target.checked,
                        }),
                      e.target.checked ? at.autoOn : at.autoOff,
                    )
                  }
                />
                </label>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
