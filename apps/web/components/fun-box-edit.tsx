"use client";

import { BTN_SM_BOLD } from "@/lib/ui-classes";
import { useI18n } from "@/i18n/client";

/** 趣味盒前台·编辑表单（2026-12-03 从 fun-box.tsx 拆出，行数门禁 300）：
 *  标题 + 正文 + 配图外链（0543），覆盖式渲染在当前条目卡内。 */

export interface FunEditState {
  id: number;
  title: string;
  body: string;
  image_url: string;
}

const CANCEL_BTN = BTN_SM_BOLD;

export function FunEditForm({
  editing,
  setEditing,
  saveEdit,
  busy,
}: {
  editing: FunEditState;
  setEditing: React.Dispatch<React.SetStateAction<FunEditState | null>>;
  saveEdit: () => void;
  busy: boolean;
}) {
  const dict = useI18n().dict;
  const t = dict.funbox;
  return (
    <div className="cmgmt-form">
      <label>
        {t.fldTitle}
        <input
          value={editing.title}
          onChange={(e) => setEditing({ ...editing, title: e.target.value })}
        />
      </label>
      <label>
        {t.fldBody}
        <textarea
          rows={4}
          value={editing.body}
          onChange={(e) => setEditing({ ...editing, body: e.target.value })}
        />
      </label>
      <label>
        {t.fldImage}
        <input
          value={editing.image_url}
          onChange={(e) =>
            setEditing({ ...editing, image_url: e.target.value })
          }
          placeholder="https://…"
        />
      </label>
      <div className="flex gap-2">
        <button
          type="button"
          className="brand-button"
          onClick={saveEdit}
          disabled={busy}
        >
          {t.save}
        </button>
        <button
          type="button"
          className={CANCEL_BTN}
          onClick={() => setEditing(null)}
        >
          {dict.cmgmt.btnCancel}
        </button>
      </div>
    </div>
  );
}
