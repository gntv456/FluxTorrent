"use client";

import { BTN_SM_BOLD as PLAIN_BTN_CLS, INPUT_CLOUD } from "@/lib/ui-classes";
import { useI18n } from "@/i18n/client";
import { PenaltyMenuEdit } from "./admin-tasks-penalty-form";
import { EMPTY, kindList, periodList } from "./admin-tasks-shared";
import { MetricMenuEdit } from "./admin-tasks-metric-form";

const inp = INPUT_CLOUD;

/** 任务新建/编辑表单（从 admin-tasks.tsx 按域拆出；现由 Modal 承载，
 *  标题与外壳交给弹窗，这里只保留 `.cmgmt-form` 字段区）。 */
export function TasksForm(props: {
  edit: { id: number | null; f: typeof EMPTY };
  setEdit: React.Dispatch<
    React.SetStateAction<{ id: number | null; f: typeof EMPTY }>
  >;
  save: () => void;
  busy: boolean;
  /** 保存失败等提示：必须画在弹窗里，页面上的 flash 在遮罩后面看不见。 */
  msg: string | null;
  /** 取消 / 关闭：由父组件收起弹窗并重置草稿。 */
  onCancel: () => void;
}) {
  const { edit, setEdit, save, busy, msg, onCancel } = props;
  const { dict } = useI18n();
  const t = dict.adminTasks;
  const isExam = edit.f.kind !== "task";
  return (
    <div className="cmgmt-form">
      <p className="mb-2 text-xs text-sub">{t.metricHint}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs">
          {t.fldKind}
          <select
            value={edit.f.kind}
            onChange={(e) =>
              setEdit({ ...edit, f: { ...edit.f, kind: e.target.value } })
            }
            className={inp}
          >
            {kindList(t.kinds).map((k) => (
              <option key={k.v} value={k.v}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs">
          {t.fldName}
          <input
            value={edit.f.name}
            onChange={(e) =>
              setEdit({ ...edit, f: { ...edit.f, name: e.target.value } })
            }
            className={`${inp} w-36`}
          />
        </label>
        <div className="flex flex-col gap-1 text-xs">
          {t.fldMetric}
          <MetricMenuEdit edit={edit} setEdit={setEdit} />
        </div>
        <label className="flex flex-col gap-1 text-xs">
          {t.fldStart}
          <input
            type="datetime-local"
            value={edit.f.starts_at}
            onChange={(e) =>
              setEdit({
                ...edit,
                f: { ...edit.f, starts_at: e.target.value },
              })
            }
            className={inp}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          {t.fldEnd}
          <input
            type="datetime-local"
            value={edit.f.ends_at}
            onChange={(e) =>
              setEdit({ ...edit, f: { ...edit.f, ends_at: e.target.value } })
            }
            className={inp}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          {t.fldTargetClass}
          <input
            type="number"
            value={edit.f.target_class}
            onChange={(e) =>
              setEdit({
                ...edit,
                f: { ...edit.f, target_class: e.target.value },
              })
            }
            className={`${inp} w-20`}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          {t.fldReward}
          <input
            type="number"
            value={edit.f.reward}
            onChange={(e) =>
              setEdit({ ...edit, f: { ...edit.f, reward: e.target.value } })
            }
            className={`${inp} w-24`}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          {t.fldPenalty}
          <input
            type="number"
            value={edit.f.penalty}
            onChange={(e) =>
              setEdit({ ...edit, f: { ...edit.f, penalty: e.target.value } })
            }
            className={`${inp} w-24`}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          {t.fldClaimLimit}
          <input
            type="number"
            value={edit.f.claim_limit}
            onChange={(e) =>
              setEdit({
                ...edit,
                f: { ...edit.f, claim_limit: e.target.value },
              })
            }
            placeholder={t.claimLimitPh}
            className={`${inp} w-20`}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          {t.fldSubtitle}
          <input
            value={edit.f.subtitle}
            onChange={(e) =>
              setEdit({ ...edit, f: { ...edit.f, subtitle: e.target.value } })
            }
            placeholder={t.subtitlePh}
            className={`${inp} w-56`}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          {t.fldFee}
          <input
            type="number"
            value={edit.f.fee}
            onChange={(e) =>
              setEdit({ ...edit, f: { ...edit.f, fee: e.target.value } })
            }
            className={`${inp} w-24`}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          {t.fldQuota}
          <input
            type="number"
            value={edit.f.quota_total}
            onChange={(e) =>
              setEdit({
                ...edit,
                f: { ...edit.f, quota_total: e.target.value },
              })
            }
            className={`${inp} w-20`}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          {t.fldSort}
          <input
            type="number"
            value={edit.f.sort}
            onChange={(e) =>
              setEdit({ ...edit, f: { ...edit.f, sort: e.target.value } })
            }
            className={`${inp} w-20`}
          />
        </label>
        {isExam && (
          <>
            <label className="flex flex-col gap-1 text-xs">
              {t.fldPeriod}
              <select
                value={edit.f.period}
                onChange={(e) =>
                  setEdit({
                    ...edit,
                    f: { ...edit.f, period: e.target.value },
                  })
                }
                className={inp}
              >
                {periodList(t.periods).map((p) => (
                  <option key={p.v} value={p.v}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {t.fldDuration}
              <input
                type="number"
                value={edit.f.duration_days}
                onChange={(e) =>
                  setEdit({
                    ...edit,
                    f: { ...edit.f, duration_days: e.target.value },
                  })
                }
                className={`${inp} w-24`}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {t.fldTier}
              <input
                value={edit.f.tier}
                onChange={(e) =>
                  setEdit({ ...edit, f: { ...edit.f, tier: e.target.value } })
                }
                placeholder={t.tierPh}
                className={`${inp} w-28`}
              />
            </label>
            <label className="flex items-center gap-1 pb-2 text-xs">
              <input
                type="checkbox"
                checked={edit.f.auto_assign}
                onChange={(e) =>
                  setEdit({
                    ...edit,
                    f: { ...edit.f, auto_assign: e.target.checked },
                  })
                }
              />
              {t.fldAutoAssign}
            </label>
          </>
        )}
        {msg && (
          <p
            role="alert"
            className="w-full rounded-[var(--r-md)] bg-[var(--sky-soft)]
                       p-3 text-sm text-[var(--ink)]"
          >
            {msg}
          </p>
        )}
        <button
          type="button"
          className="brand-button"
          disabled={busy || !edit.f.name.trim()}
          onClick={save}
        >
          {t.saveBtn}
        </button>
        <button
          type="button"
          className={PLAIN_BTN_CLS}
          disabled={busy}
          onClick={onCancel}
        >
          {t.cancelBtn}
        </button>
      </div>

      {/* 0397 处置菜单：考核（kind≠task）未达标时的惩罚组合编辑器
          （拆至 admin-tasks-penalty-form.tsx 守 300 行门禁） */}
      {isExam && <PenaltyMenuEdit edit={edit} setEdit={setEdit} />}
    </div>
  );
}
