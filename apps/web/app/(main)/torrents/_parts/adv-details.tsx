"use client";

import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { withParam } from "./torrents-utils";
import { TorrentsAdvGroups, type AdvGroupsCtx } from "./torrents-adv-groups";
import { TorrentsAdvGroupsTail } from "./torrents-adv-groups-tail";
import { AdvCollapseButton } from "./adv-collapse-button";

/** 仅传选项数据，首次展开才渲染数百个控件。此后收起不卸载，草稿仍可提交。 */
export function AdvDetails({ open, fields, hidden, resetHref }: {
  open: boolean;
  fields: Omit<AdvGroupsCtx, "dict" | "withParam">;
  hidden: [string, string | undefined][];
  resetHref: string;
}) {
  const { dict } = useI18n();
  const t = dict.torrents2;
  const [loaded, setLoaded] = useState(open);
  const ctx = { ...fields, dict, withParam };
  return (
    <details id="tsb-adv" className="tsb-adv tsb-adv--gear" open={open}
      onToggle={e => { if (e.currentTarget.open) setLoaded(true); }}>
      <summary className="tsb-adv__summary" tabIndex={-1}>
        {t.advanced}
      </summary>
      {hidden.map(([name, value]) => (!loaded || name === "grade_id") && (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {loaded && (
        <div className="tsb-adv__body">
          <div className="tsb-adv__head">
            <p className="tsb-adv__hint">{t.advHint}</p>
            <AdvCollapseButton label={t.advCollapse} />
          </div>
          <TorrentsAdvGroups {...ctx} />
          <TorrentsAdvGroupsTail {...ctx} />
          <div className="tsb-actions">
            <a href={resetHref} className="tsb-reset">{t.advReset}</a>
            <button type="submit" className="brand-button">{t.advApply}</button>
          </div>
        </div>
      )}
    </details>
  );
}
