"use client";

/**
 * 举报弹窗（IA v2.6，2026-12-23）：举报的「提交」是写给管理组的一句话，
 * 与新建工单同构——从独立页 /reports 收进信箱。类型 + 对象 ID + 理由 →
 * POST /reports（8 次/分钟、理由 1–500 字由后端判）。
 *
 * 深链预填：种子页等处带 ?compose=report&report=torrent&rid=52481 进来，
 * 用户不用手填数字 ID（旧页最大的流失点，PM2-2）。
 */

import { useCallback, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Modal } from "@/components/modal";
import { api, ApiError } from "@/lib/api-client";
import { toast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/client";

/** 与后端 reports_http.rs 的 allowed 同一份（改一处要同步另一处） */
export const REPORT_TYPES = [
  "torrent",
  "comment",
  "user",
  "subtitle",
  "forum",
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export function isReportType(s: string | null | undefined): s is ReportType {
  return (REPORT_TYPES as readonly string[]).includes(s ?? "");
}

/** 纯函数：URL 查询串 → 举报弹窗的预填（非法值一律不预填） */
export function reportPreset(q: URLSearchParams | null) {
  const type = q?.get("report");
  const id = q?.get("rid") ?? "";
  return {
    open: q?.get("compose") === "report",
    preset: {
      type: isReportType(type) ? type : "torrent",
      id: /^\d{1,18}$/.test(id) ? id : "",
    },
  };
}

/**
 * 举报弹窗的 URL 状态：`?compose=report&report=<type>&rid=<id>`。
 * 深链入口（种子页「举报」/ 旧 /reports 转发）带着参数进来即开；关闭时
 * 只摘掉这三个参数，其余（视图 / 选中行 / 搜索）原样保留。
 */
export function useReportCompose() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const locationRef = useRef({ pathname, sp });
  locationRef.current = { pathname, sp };
  const { open, preset } = reportPreset(sp);
  const go = useCallback(
    (patch: Record<string, string | null>) => {
      const cur = locationRef.current;
      const q = new URLSearchParams(cur.sp);
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) q.delete(k);
        else q.set(k, v);
      }
      const s = q.toString();
      router.replace(
        `${cur.pathname}${s ? `?${s}` : ""}`,
        { scroll: false },
      );
    },
    [router],
  );
  return {
    open,
    preset,
    close: () => go({ compose: null, report: null, rid: null }),
    /** 工具条旗钮：带不带预填都走同一条 URL（刷新 / 分享可复现） */
    show: (p: { type: ReportType; id: string } = { type: "torrent", id: "" }) =>
      go({ compose: "report", report: p.type, rid: p.id || null }),
  };
}

export function ReportModal({
  open,
  busy,
  preset,
  onClose,
  onSubmit,
}: {
  open: boolean;
  busy: boolean;
  /** 深链预填（类型 + 对象 ID）；每条 key-remount 重置 */
  preset: { type: ReportType; id: string };
  onClose: () => void;
  /** 返回 true = 已提交（父层关弹窗） */
  onSubmit: (type: ReportType, id: number, reason: string) => Promise<boolean>;
}) {
  const { dict } = useI18n();
  const u = dict.usertools;
  const [type, setType] = useState<ReportType>(preset.type);
  const [id, setId] = useState(preset.id);
  const [reason, setReason] = useState("");
  const ready = /^\d+$/.test(id) && reason.trim().length > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    await onSubmit(type, Number(id), reason.trim());
  }

  const label = (k: ReportType) =>
    k === "torrent" ? u.rtTorrent
      : k === "user" ? u.rtUser
        : k === "comment" ? u.rtComment
          : k === "subtitle" ? u.rtSubtitle
            : u.rtForum;

  return (
    <Modal open={open} onClose={onClose} title={dict.reportbox.formTitle}>
      <form className="mail__compose" onSubmit={(e) => void submit(e)}>
        <label>
          {u.reportType}
          <select
            value={type}
            disabled={busy}
            onChange={(e) => setType(e.target.value as ReportType)}
          >
            {REPORT_TYPES.map((k) => (
              <option key={k} value={k}>{label(k)}</option>
            ))}
          </select>
        </label>
        <label>
          {u.reportId}
          <input
            value={id}
            inputMode="numeric"
            onChange={(e) => setId(e.target.value.replace(/\D/g, ""))}
            required
          />
        </label>
        <label>
          {u.reportReason}
          <textarea
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
            required
          />
        </label>
        <div className="mail__compose-foot">
          <button
            type="button"
            className="mail__btn"
            disabled={busy}
            onClick={onClose}
          >
            {dict.common.cancel}
          </button>
          <button
            type="submit"
            className="mail__btn mail__btn--pri"
            disabled={busy || !ready}
          >
            {u.reportSubmit}
          </button>
        </div>
      </form>
    </Modal>
  );
}
