"use client";

/**
 * /mail 系统告警筛选条（IA v2.1）：状态页签 + 分类 chips。
 * 状态/分类写回 URL（state / cat）；服务端 facets 给分类计数。
 * 复用 staffbox 字典词，不改四语字典；i18n 门禁要求组件零硬编码中文。
 */

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useI18n } from "@/i18n/client";
import { patchMailParams } from "./mail-url";
import {
  ALERT_CATS,
  ALERT_STATES,
  type AlertCat,
  type AlertStateFilter,
} from "./alerts-filter";

export function AlertFilters({
  state,
  cat,
  facets = {},
}: {
  state: AlertStateFilter;
  cat: AlertCat | "";
  facets?: Record<string, number>;
}) {
  const { dict } = useI18n();
  const t = dict.staffbox;
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const go = (patch: Record<string, string | null>) =>
    router.replace(`${pathname}${patchMailParams(sp, patch)}`, {
      scroll: false,
    });
  const stateLabel = (s: AlertStateFilter) =>
    s === "0" ? t.alertsPending : s === "1" ? t.archived : t.allAlerts;
  const setState = (s: AlertStateFilter) =>
    go({
      state: s === "0" ? null : s,
      cat: cat || null,
      answered: null,
      legacy: null,
      id: null,
    });
  const setCat = (c: AlertCat | "") =>
    go({
      cat: c || null,
      state: state === "0" ? null : state,
      answered: null,
      legacy: null,
      id: null,
    });
  const cats = ALERT_CATS.filter((c) => (facets[c] ?? 0) > 0);
  return (
    <>
      <div className="mail__tabs" role="group">
        {ALERT_STATES.map((s) => (
          <button
            key={s}
            type="button"
            className="mail__tab"
            data-alert-state={s}
            aria-pressed={state === s}
            onClick={() => setState(s)}
          >
            {stateLabel(s)}
          </button>
        ))}
      </div>
      {cats.length > 0 && (
        <div className="mail__tabs" role="group">
          <button
            type="button"
            className="mail__tab"
            aria-pressed={cat === ""}
            aria-label={`${t.alertTab} ${t.allCats}`}
            onClick={() => setCat("")}
          >
            {t.allCats}
          </button>
          {cats.map((c) => {
            const n = facets[c] ?? 0;
            return (
              <button
                key={c}
                type="button"
                className="mail__tab"
                data-cat={c}
                aria-pressed={cat === c}
                onClick={() => setCat(cat === c ? "" : c)}
              >
                {t.cats[c]} ({n > 99 ? "99+" : n})
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
