"use client";

/**
 * 拯救区「我的复活任务」折叠岛（2026-11-29 随页面换资源库同款骨架拆出）：
 * 点开才拉 /resurrections/mine；RSC 壳零取数。
 */
import { useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { BTN_XS_GHOST } from "@/lib/ui-classes";
import {
  ResurrectionMine,
  type MineRow,
} from "@/components/resurrection-mine";

export function ResMineLazy() {
  const { dict } = useI18n();
  const t = dict.resurrect;
  const [mine, setMine] = useState<MineRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const load = () => {
    api
      .get<MineRow[]>("/api/v1/resurrections/mine")
      .then(setMine)
      .catch(() => setMine([]));
  };
  return (
    <div className="px-4 pb-3">
      <button
        type="button"
        className={BTN_XS_GHOST}
        onClick={() => {
          setOpen((v) => !v);
          if (!open) load();
        }}
      >
        {t.mine}
      </button>
      {open && <ResurrectionMine mine={mine} />}
    </div>
  );
}
