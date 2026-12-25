"use client";

import { useI18n } from "@/i18n/client";
import { BTN_SM_BOLD, INPUT_CLOUD } from "@/lib/ui-classes";

/** 新建 / 编辑 Tracker URL 的草稿结构（与 admin-trackers 共用）。 */
export interface TrackerDraft {
  id: number | null;
  f: {
    url: string;
    is_default: boolean;
    enabled: boolean;
    priority: string;
  };
}

export function blankTrackerDraft(): TrackerDraft {
  return {
    id: null,
    f: { url: "", is_default: false, enabled: true, priority: "0" },
  };
}

/** Tracker URL 表单：从 admin-trackers.tsx 拆出，在 Modal 内渲染。 */
export function TrackerForm(props: {
  edit: TrackerDraft;
  setEdit: React.Dispatch<
    React.SetStateAction<TrackerDraft>
  >;
  save: () => void;
  busy: boolean;
  /** 保存失败提示：必须画在弹窗里，且不能跟成功 flash 共用定时器。 */
  error: string | null;
  onCancel: () => void;
}) {
  const { edit, setEdit, save, busy, error, onCancel } = props;
  const { dict } = useI18n();
  const at = dict.adminTrackers;
  return (
    <div className="cmgmt-form">
      <p className="text-xs text-sub">{at.hint}</p>
      {error && (
        <p
          role="alert"
          className="rounded-[var(--r-md)] bg-sky-soft p-3 text-sm text-ink"
        >
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-1 flex-col gap-1 text-xs">
          URL
          <input
            value={edit.f.url}
            onChange={(e) =>
              setEdit({ ...edit, f: { ...edit.f, url: e.target.value } })
            }
            placeholder="https://tracker.example.com/announce"
            className={INPUT_CLOUD}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          {at.fPriority}
          <input
            type="number"
            value={edit.f.priority}
            onChange={(e) =>
              setEdit({ ...edit, f: { ...edit.f, priority: e.target.value } })
            }
            className={`${INPUT_CLOUD} w-20`}
          />
        </label>
        <label className="flex items-center gap-1 pb-2 text-xs">
          <input
            type="checkbox"
            checked={edit.f.is_default}
            onChange={(e) =>
              setEdit({
                ...edit,
                f: { ...edit.f, is_default: e.target.checked },
              })
            }
          />
          {at.isDefault}
        </label>
        <label className="flex items-center gap-1 pb-2 text-xs">
          <input
            type="checkbox"
            checked={edit.f.enabled}
            onChange={(e) =>
              setEdit({
                ...edit,
                f: { ...edit.f, enabled: e.target.checked },
              })
            }
          />
          {at.enabled}
        </label>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          className="brand-button"
          disabled={busy || !edit.f.url.trim()}
          onClick={save}
        >
          {at.save}
        </button>
        <button type="button" className={BTN_SM_BOLD}
          disabled={busy} onClick={onCancel}>
          {at.cancel}
        </button>
      </div>
    </div>
  );
}
