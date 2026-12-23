"use client";

import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import type { StaffBoxView } from "@/lib/staffbox-view";

/** 管理组信箱三页签条（IA v2.3，从 staff-box.tsx 拆出守 300 行门禁）。
 *
 *  术语表（三视图各自只有一个名字，四语字典同键）：
 *    desk   = 用户来信（permission IS NULL；IA v2.3 起含答复 + 工单流转）
 *    alerts = 系统告警（permission 非空，只读留档）
 *    pm     = 管理组私信
 *  页签数字口径 = 该列表接口的 X-Total-Count（同过滤条件全表 count），
 *  不是 rows.length；未知（未加载/加载失败）不显示。
 *    desk   = 待答复数（子筛选「待答复」的 total；= /me/badges.staff.staffbox）
 *    alerts = 待处理告警数（与顶栏红点同源 /me/badges.staff.alerts） */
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
  const order: StaffBoxView[] = ["desk", "alerts", "pm"];
  const on =
    "border-[var(--compat-orange)] " +
    "bg-[linear-gradient(135deg,var(--compat-fill-a),var(--compat-on-fill))] " +
    "text-[var(--text-on-accent)]";
  const off = "border-[var(--compat-line)] bg-[var(--row-veil-soft)] text-ink";
  // 数字胶囊底是浅色（--row-veil-soft），字色必须自己定：选中页签的按钮是
  // 反白字（--text-on-accent），数字若继承就是白底白字——dev.21 的缺省页签
  // 「咨询工作台」数字一直显示成空白圆点（2026-12-23 本地 1440 截图抓到）。
  const num =
    "num ml-1 rounded-full bg-[var(--row-veil-soft)] px-1.5 text-xs " +
    "text-ink data-[on=true]:text-[var(--compat-orange-dark)]";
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
            data-on={view === k ? "true" : undefined}
            className={`min-h-[44px] rounded-[10px] border px-4 text-sm
              font-bold ${view === k ? on : off}`}
          >
            {labels[k]}
            {showNum && (
              <span
                className={num}
                data-on={view === k ? "true" : undefined}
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
