"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { api, ApiError } from "@/lib/api-client";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { useConfirm, AskDialog } from "@/components/ui/use-confirm";
// C 批：StaffTools 改从 admin-tool-switch 的 lazy 壳取（同文件 renderTool
// 的 STAFF_TOOL_TABS 分支与这里共用一份分割件），避免 35+ 工具面板全量
// 进 admin 路由入口（W-33 同法）。
import { AdminShell } from "@/components/admin-shell";
import type { ToolTab } from "@/components/staff-tools";
import { useReviewQueue } from "./_parts/use-review-queue";
import { AdminOverviewPanel } from "./_parts/admin-overview-panel";
import { AppealsPanel, ReviewsPanel } from "./_parts/admin-queue-panels";
import { BatchReviewDetail } from "./_parts/review-batch-detail";
import { useReviewFlow } from "./_parts/use-review-flow";
import { AuditListPanel, CheatersPanel } from "./_parts/admin-tool-panels";
import {
  renderSimpleTool,
  STAFF_TOOL_TABS,
  StaffToolsLazy as StaffTools,
} from "./_parts/admin-tool-switch";
import {
  type AppealRow,
  type AuditRow,
  type CheaterRow,
  type Overview,
  type StatsData,
} from "./_parts/admin-shared";
import { useAdminTool } from "./_parts/use-admin-tool";
import { AdminAccess,
  useAdminDirectory } from "@/components/use-admin-directory";
import { AdminReadStatus, useAdminRead } from "@/components/admin-read";
import { ADMIN_MSG } from "@/lib/ui-classes";

/** ApiError → dict.errors[code] ?? message，否则 actionFailed */
function errText(
  e: unknown,
  a: Record<string, string>,
  dict: ReturnType<typeof useI18n>["dict"],
): string {
  return e instanceof ApiError
    ? (apiErrorMessage(dict, e))
    : a.actionFailed;
}

/**
 * 管理后台（staffpanel + 管理系统）。
 *
 * 信息架构：按职能（section）分组 → 左侧常驻导航 → 内容区渲染对应工具。
 * 旧的「权限桶分组 + 四行药丸带 + 三组卡片网格」已移除，避免同一功能多处入口。
 * 总览/队列/工具面板拆至 ./_parts/（300 行门禁）。
 */
export default function AdminPage() {
  const { dict } = useI18n();
  const a = dict.admin as unknown as Record<string, string>;
  const directory = useAdminDirectory();
  const { entries, role, classId, can } = directory;
  const { tool, handleTool } = useAdminTool(entries);
  const home = tool === "overview";
  const read = (name: string, visible = true) =>
    visible && can(name) ? `/api/v1/admin/${name}` : null;
  const summary = useAdminRead<Overview>(read("overview"));
  const ov = summary.value;
  const appeals = useAdminRead<AppealRow[]>(read("appeals"));
  const audit = useAdminRead<AuditRow[]>(
    read("audit", home || tool === "audit"),
  );
  const stats = useAdminRead<StatsData>(read("stats", home));
  const mail = useAdminRead<{
    staff: { alerts: number; staffbox: number } | null;
  }>(can("staff-inbox") ? "/api/v1/me/badges" : null);
  const [scan, setScan] = useState(false);
  const cheaters = useAdminRead<CheaterRow[]>(read("cheaters", scan));
  const rq = useReviewQueue(tool === "reviews" && can("reviews"),
    directory.permissions.includes("settings.manage"));
  const ask = useConfirm();
  const rvf = useReviewFlow({
    doDecide, ask, reasonId: rq.reasonId,
    rejectTitle: a.reject, rejectLabel: a.rejectReason,
    required: a.reasonRequired, postponed: rq.status === 4,
  });
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { setMsg(null); }, [tool]);
  const load = summary.retry;
  async function doDecide(torrentId: number, approve: boolean, reason: string) {
    const useDict = !approve && rq.reasonId !== null;
    try {
      await api.post("/api/v1/admin/reviews/decide", {
        torrent_id: torrentId,
        approve,
        reason,
        ...(useDict ? { deny_reason_id: rq.reasonId } : {}),
      });
      setMsg(
        approve
          ? fmt(a.approved, { id: torrentId })
          : fmt(a.rejected, { id: torrentId }),
      );
      load();
      void rq.reload();
    } catch (e) {
      if (!approve && !useDict) throw new Error(errText(e, a, dict));
      setMsg(errText(e, a, dict));
    }
  }

  /** 0306：暂缓（证据不足挂起）——后端 /admin/reviews/postpone 早已就绪，此前无 UI 入口。
   *  P2 清偿：暂缓理由采集走 ConfirmDialog 输入槽（prompt 退役）。 */
  function postpone(torrentId: number) {
    ask.open({
      title: a.postpone ?? a.reject,
      label: a.postponeReason ?? "postpone-reason",
      confirmLabel: a.postpone,
      run: (reason) => doPostpone(torrentId, reason),
    });
  }

  async function doPostpone(torrentId: number, reason: string) {
    try {
      await api.post("/api/v1/admin/reviews/postpone", {
        torrent_id: torrentId,
        reason,
      });
      setMsg(fmt(a.postponed, { id: torrentId }));
      load();
      void rq.reload();
    } catch (e) {
      throw new Error(errText(e, a, dict));
    }
  }

  /** 0306：暂缓恢复（4→0）。钩子内部已切回待审视图并重拉队列，
   *  这里只补反馈文案与总览徽章。 */
  async function doResume(torrentId: number) {
    try {
      if (await rq.resume(torrentId)) {
        setMsg(fmt(a.resumed, { id: torrentId }));
        load();
      }
    } catch (e) {
      setMsg(errText(e, a, dict));
    }
  }

  /** 0306：批量裁决本页待审（自审条目后端逐条跳过并在回执里说明原因）。
   *  P2 清偿：拒因 prompt + 批量 confirm 收编为一个状态机。 */
  function batchDecide(ids: number[], approve: boolean) {
    const useDict = !approve && rq.reasonId !== null;
    const items = rq.items.filter((x) => ids.includes(x.id));
    const batchDetail = (
      <BatchReviewDetail items={items} onOpen={rvf.open} label={a.queueOpen} />
    );
    if (approve || useDict) {
      ask.open({
        title: approve ? a.approve : a.reject,
        message: fmt(a.batchConfirm, {
          n: ids.length,
          verdict: approve ? a.approve : a.reject,
        }),
        tone: "danger",
        confirmLabel: approve ? a.approve : a.reject,
        detail: batchDetail,
        run: () => doBatch(ids, approve, ""),
      });
      return;
    }
    ask.open({
      title: a.reject,
      message: fmt(a.batchConfirm, {
        n: ids.length,
        verdict: approve ? a.approve : a.reject,
      }),
      tone: "danger",
      label: a.rejectReason,
      confirmLabel: a.reject,
      detail: batchDetail,
      run: (reason) => {
        if (!reason.trim()) throw new Error(a.reasonRequired);
        return doBatch(ids, approve, reason.trim());
      },
    });
  }

  async function doBatch(ids: number[], approve: boolean, reason: string) {
    const useDict = !approve && rq.reasonId !== null;
    try {
      const r = await api.post<{
        handled: number;
        requested: number;
        skipped: { id: number; why: string }[];
      }>("/api/v1/admin/reviews/batch", {
        torrent_ids: ids,
        approve,
        reason,
        ...(useDict ? { deny_reason_id: rq.reasonId } : {}),
      });
      setMsg(
        fmt(a.batchDone, {
          n: r.handled,
          skipped: r.skipped?.length ?? 0,
        }),
      );
      load();
      void rq.reload();
    } catch (e) {
      throw new Error(errText(e, a, dict));
    }
  }

  /** 申诉处理（P2 清偿）：批注走输入槽，受理时的「是否联动解封」同框问清、一次
   *  提交。旧写法先提交 accept(unban=false) 再弹第二个框，而后端 CAS 是
   *  `WHERE status='open'`（appeals.rs:231）⇒ 第二次必被拒「已处理」，解封做不成。 */
  function handleAppeal(id: number, accept: boolean) {
    if (accept) {
      ask.open({
        title: a.appealAccept,
        label: a.appealAcceptNote ?? "accept-note",
        tone: "danger",
        check: {
          label: a.appealUnbanConfirm ?? "unban-confirm",
          initial: false,
        },
        confirmLabel: a.appealAccept,
        run: (note, unban) => doAppeal(id, true, note.trim(), unban),
      });
      return;
    }
    ask.open({
      title: a.appealReject,
      label: a.appealRejectNote ?? "reject-reason",
      confirmLabel: a.appealReject,
      run: (note) => {
        if (!note.trim()) throw new Error(a.reasonRequired);
        return doAppeal(id, false, note.trim(), false);
      },
    });
  }

  async function doAppeal(
    id: number,
    accept: boolean,
    note: string,
    unban: boolean,
  ) {
    try {
      const r = await api.post<{ handled: number; unbanned: boolean }>(
        "/api/v1/admin/appeals/handle",
        {
          appeal_id: id,
          accept,
          note,
          unban,
        },
      );
      setMsg(
        fmt(a.appealHandled, { id }) +
          (r.unbanned ? ` · ${a.appealUnbanned ?? "unbanned"}` : ""),
      );
      appeals.retry();
    } catch (e) {
      throw new Error(errText(e, a, dict));
    }
  }

  const badges: Record<string, number> = {
    reviews: ov?.pending_reviews ?? 0,
    reports: ov?.open_reports ?? 0,
    appeals: appeals.value?.filter(x => x.status === "open").length ?? 0,
    "staff-inbox": mail.value?.staff?.staffbox ?? 0,
    "staff-alerts": mail.value?.staff?.alerts ?? 0,
  };
  const unavailable = (
    <div className="brand-panel flex flex-wrap items-center gap-3 p-4">
      <p role="status">{a.toolUnavailable}</p>
      <button className="ui-btn ui-btn--secondary"
        onClick={() => handleTool("overview")}>{a.backToAdmin}</button>
    </div>
  );
  function renderTool() {
    if (directory.error === "network") {
      return <AdminReadStatus failed retry={directory.retry} />;
    }
    if (!tool || !directory.ready) {
      return <p role="status" aria-busy>{dict.common.loading}</p>;
    }
    if (!home && !can(tool)) return unavailable;
    switch (tool) {
      case "overview":
        return (
          <>
            {[
              [summary, a.queueTitle], [appeals, a.pendingAppeals],
              [stats, a.siteTitle], [audit, a.recentActions],
              [mail, dict.mail.inbox],
            ].map(([res, label]) => typeof res !== "string" && res?.failed && (
              <AdminReadStatus key={String(label)} failed retry={res.retry}
                label={String(label)} />
            ))}
            <AdminOverviewPanel ov={ov ?? null} stats={stats.value ?? null}
              classId={classId} entries={entries} badges={badges}
              audit={audit.value}
              hasAppeals={!!appeals.value} hasMail={!!mail.value?.staff}
              onOpen={handleTool} />
          </>
        );

      case "reviews":
        return (
          <ReviewsPanel
            reviews={rq.items}
            total={rq.total}
            offset={rq.offset}
            onPage={rq.setPage}
            denyReasons={rq.reasons}
            denyReasonId={rq.reasonId}
            onDenyReason={rq.setReasonId}
            onDetail={rvf.open}
            onPostpone={postpone}
            onBatch={batchDecide}
            onResume={doResume}
            status={rq.status}
            onStatus={rq.setStatus}
            loading={rq.loading}
            failed={rq.failed}
            onRetry={() => void rq.reload()}
          />
        );

      case "appeals":
        return appeals.value
          ? <AppealsPanel appeals={appeals.value} onHandle={handleAppeal} />
          : <AdminReadStatus {...appeals} />;

      case "cheaters":
        return scan && !cheaters.value ? <AdminReadStatus {...cheaters} /> : (
          <CheatersPanel cheaters={cheaters.value}
            onScan={() => scan ? cheaters.retry() : setScan(true)} />
        );

      case "audit":
        return audit.value ? <AuditListPanel audit={audit.value} />
          : <AdminReadStatus {...audit} />;

      default: {
        const simple = renderSimpleTool(tool, a, dict);
        if (simple !== undefined) return simple;
        if (STAFF_TOOL_TABS.includes(tool as ToolTab)) {
          return <StaffTools initialTab={tool as ToolTab} />;
        }
        return unavailable;
      }
    }
  }

  return (
    <AdminShell
      entries={entries}
      tool={tool}
      onTool={handleTool}
      badges={badges}
      role={role}
      classId={classId}
      specialist={directory.specialist}
    >
      {directory.error === "denied" ? (
        <div className="ux-admin-denied" role="alert">
          <Icon name="shield" size={36} className="ux-admin-denied__icon" />
          <p className="ux-admin-denied__title">{dict.uxOpt.needStaff}</p>
          <p className="ux-admin-denied__hint">{a.needAdminHint}</p>
          <Link href="/" className="ux-admin-denied__home">
            <Icon name="home" size={16} />
            {dict.uxOpt.backHome}
          </Link>
        </div>
      ) : (
        <>
          {msg && <p role="status" className={ADMIN_MSG}>{msg}</p>}
          <AdminAccess.Provider value={directory.permissions}>
            {renderTool()}
          </AdminAccess.Provider>
        </>
      )}
      <AskDialog {...ask} />
      {rvf.dialog}
    </AdminShell>
  );
}
