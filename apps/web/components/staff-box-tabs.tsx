"use client";

import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import type { StaffBoxView } from "@/lib/staffbox-view";

/** 管理组信箱四页签条（IA v2.2，从 staff-box.tsx 拆出守 300 行门禁）。
 *
 *  术语表（四视图各自只有一个名字，四语字典同键）：
 *    desk   = 咨询工作台（用户来信，permission IS NULL）
 *    alerts = 系统告警（permission 非空，只读留档）
 *    ticket = 工单（同一批来信按四态流转）
 *    pm     = 管理组私信
 *  页签数字口径 = 该列表接口的 X-Total-Count（同过滤条件全表 count），
 *  不是 rows.length；未知（未加载/加载失败）不显示。告警页签在缺省
 *  「只看待处理」下带数字；系统告警的顶栏红点走 /me/badges.staff.alerts。 */
export function StaffBoxTabs({
  view,
  counts,
  labels,
  onChange,
}: {
  view: StaffBoxView;
  /** 页签右上角数字；undefined = 不显示 */
  counts: Partial<Record<StaffBoxView, number | null | undefined>>;
  labels: Record<StaffBoxView, string>;
  onChange: (v: StaffBoxView) => void;
}) {
  const { dict } = useI18n();
  const order: StaffBoxView[] = ["desk", "alerts", "ticket", "pm"];
  const on =
    "border-[var(--compat-orange)] " +
    "bg-[linear-gradient(135deg,var(--compat-fill-a),var(--compat-on-fill))] " +
    "text-[var(--text-on-accent)]";
  const off = "border-[var(--compat-line)] bg-[var(--row-veil-soft)] text-ink";
  const num = "num ml-1 rounded-full bg-[var(--row-veil-soft)] px-1.5 text-xs";
  return (
    <div className="flex flex-wrap items-center gap-2">
      {order.map((k) => {
        const n = counts[k];
        const showNum = typeof n === "number";
        return (
          <button
            key={k}
            type="button"
            onClick={() => onChange(k)}
            aria-current={view === k ? "true" : undefined}
            data-view={k}
            className={`min-h-[44px] rounded-[10px] border px-4 text-sm
              font-bold ${view === k ? on : off}`}
          >
            {labels[k]}
            {showNum && (
              <span
                className={num}
                aria-label={fmt(dict.common.totalItems, { n })}
              >
                {n > 99 ? "99+" : n}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
