"use client";

import { useI18n } from "@/i18n/client";
import { fmtBytes, type Detail } from "./admin-user-detail-shared";

/** 管理操作·危险区追加的两个钮：清空上传量 / 清空下载量
 *  （2026-12-23 站长反馈；从 admin-user-detail-actions.tsx 拆出守 300 行）。
 *  自己声明需要的三个 prop（与调用方的 props 结构兼容即可），
 *  调用处一行展开。
 *  值已是 0 时禁用——没有可清的东西，按钮不该可点。 */
export function ClearTrafficButtons({
  d,
  busy,
  onClearTraffic,
  dangerCls,
}: {
  d: Detail;
  busy: boolean;
  onClearTraffic: (w: "up" | "down") => void;
  /** 与同区其它危险钮同一枚类名（调用方传 DANGER_BTN_CLS） */
  dangerCls: string;
}) {
  const u = useI18n().dict.userDetail;
  const { uploaded, downloaded } = d;
  const amount = (n: number) =>
    n > 0 ? <span className="num ml-1 opacity-70">{fmtBytes(n)}</span> : null;
  return (
    <>
      <button
        type="button"
        disabled={busy || uploaded <= 0}
        onClick={() => onClearTraffic("up")}
        title={u.clearTrafficTitle}
        className={dangerCls}
      >
        {u.btnClearUp}
        {amount(uploaded)}
      </button>
      <button
        type="button"
        disabled={busy || downloaded <= 0}
        onClick={() => onClearTraffic("down")}
        title={u.clearTrafficTitle}
        className={dangerCls}
      >
        {u.btnClearDown}
        {amount(downloaded)}
      </button>
    </>
  );
}
