"use client";

/**
 * 信箱写操作（2026-12-23 重设计）：私信的标已读 / 删除 / 移动 / 全部已读，
 * 写信 / 回复 / 转发，新建工单。全部 toast 反馈；批量删除的二次确认
 * 留在渲染区（ConfirmDialog danger），这里只执行。
 *
 * 置已读只改内存里那一行、不重拉列表——旧消息中心的教训：重拉会让
 * 整表塌成骨架，展开的正文闪断。删除/移动后要重拉（行序会变）。
 */

import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { toast } from "@/components/ui/toast";
import type { PmRow } from "./types";
import type { ReportType } from "./mail-report";

export type ComposeMode =
  | { kind: "new" }
  | { kind: "reply"; of: PmRow }
  | { kind: "forward"; of: PmRow };

/** 「全部已读」三类语义：主私信全清 / 通知全清 / 仅所选 id。 */
export type MarkReadMode = "pm" | "notices" | "selected";

/** 回复 / 转发时的收件人与主题前缀（Re:/Fw: 不重复叠加） */
export function prefill(mode: ComposeMode): { to: string; subject: string } {
  if (mode.kind === "new") return { to: "", subject: "" };
  const pfx = mode.kind === "reply" ? "Re" : "Fw";
  const dup = new RegExp(`^${pfx}:`, "i").test(mode.of.subject);
  return {
    to: mode.kind === "reply" ? (mode.of.counterpart ?? "") : "",
    subject: dup ? mode.of.subject : `${pfx}: ${mode.of.subject}`,
  };
}

/** 写操作失败统一出口：字典文案 + request_id 芯片。
 *  三处阅读窗格与 useMailActions 共用这一支（R4：不裸调 toast.error）。 */
export function toastMailError(
  dict: ReturnType<typeof useI18n>["dict"],
  e: unknown,
): void {
  const ae = e instanceof ApiError ? e : undefined;
  toast.error(
    ae ? apiErrorMessage(dict, ae) : dict.common.networkError,
    { requestId: ae?.requestId },
  );
}

export function useMailActions({
  onReload,
  onBadges,
}: {
  /** 删除 / 移动 / 发信后重拉列表 */
  onReload: () => void;
  /** 角标刷新（置已读后未读数要跟上） */
  onBadges: () => void;
}) {
  const { dict } = useI18n();
  const t = dict.mail;
  const [busy, setBusy] = useState(false);

  const toastError = (e: unknown) => toastMailError(dict, e);

  const markRead = (id: number, onRead: () => void) => {
    void api.post("/api/v1/messages/markread", { ids: [id] }).then(() => {
      onRead();
      onBadges();
    }).catch(toastError);
  };

  /** 通知/主私信按类别清；文件夹/搜索只清传入的可见 id。 */
  const markAllRead = (ids: number[], mode: MarkReadMode = "selected") => {
    const payload = mode === "notices"
      ? { all: true, notices: true }
      : mode === "pm"
        ? { all: true }
        : ids.length ? { ids } : null;
    if (payload === null) return;
    const okMsg = mode === "notices"
      ? t.markAllNoticesReadOk
      : mode === "pm" ? t.markAllPmReadOk : t.markSelectedReadOk;
    void api
      .post("/api/v1/messages/markread", payload)
      .then(() => {
        toast.success(okMsg);
        onReload();
        onBadges();
      })
      .catch(toastError);
  };

  async function bulk(
    action: "delete" | "move",
    ids: number[],
    folder?: number | null,
  ): Promise<boolean> {
    if (ids.length === 0) return false;
    let ok = false;
    setBusy(true);
    try {
      const r = await api.post<Record<string, number>>(
        `/api/v1/messages/${action}`,
        {
          ids,
          ...(action === "move" ? { folder: folder ?? null } : {}),
        },
      );
      const n = action === "delete" ? r?.deleted ?? ids.length : ids.length;
      // 后端对不存在 / 已被自己删过的 id 只回 {deleted: 0}，不报错。
      // 这时不弹成功（「已删除 0 封」是假成功），也不弹错误——没删掉的行
      // 靠下面的 onReload 重拉留在列表里。
      if (action !== "delete" || n > 0) {
        toast.success(
          action === "delete"
            ? t.deleteOk.replace("{n}", String(n))
            : t.moveTo,
        );
      }
      onReload();
      onBadges();
      ok = true;
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
    return ok;
  }

  /** 返回 Promise：会话视图删一条后要等删除落库再刷时间线（useThread），
   *  否则时间线重拉抢在 DELETE 前、被删的消息还在。 */
  const remove = (ids: number[]) => bulk("delete", ids);
  const move = (ids: number[], folder: number | null) =>
    void bulk("move", ids, folder);

  /** 员工批量动作：mark（推进到已答复待确认）/ delete（物理删除） */
  async function staffAction(action: "mark" | "delete", ids: number[]) {
    if (ids.length === 0) return;
    setBusy(true);
    try {
      const r = await api.post<Record<string, number>>(
        `/api/v1/staffmessages/${action}`,
        { ids },
      );
      const n = r?.marked ?? r?.deleted ?? ids.length;
      toast.success(
        action === "mark"
          ? t.markedOk.replace("{n}", String(n))
          : t.deleteOk.replace("{n}", String(n)),
      );
      onReload();
      onBadges();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  /** 系统告警批量归档（看过了 = alert_state→1，不删记录） */
  async function staffArchive(ids: number[]) {
    if (ids.length === 0) return;
    setBusy(true);
    try {
      const r = await api.post<{ archived: number }>(
        "/api/v1/staffmessages/alerts/archive",
        { ids },
      );
      const n = r?.archived ?? ids.length;
      if (n > 0) toast.success(t.archiveOk.replace("{n}", String(n)));
      onReload();
      onBadges();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  async function send(
    to: string,
    subject: string,
    body: string,
    mode: ComposeMode,
  ) {
    setBusy(true);
    try {
      await api.post("/api/v1/messages", {
        to: to.trim(),
        subject: subject.trim(),
        body: body.trim(),
        ...(mode.kind === "reply" ? { reply_to: mode.of.id } : {}),
        ...(mode.kind === "forward" ? { forward_of: mode.of.id } : {}),
      });
      toast.success(dict.messages.sentOk);
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createTicket(subject: string, body: string) {
    setBusy(true);
    try {
      await api.post("/api/v1/contactstaff", { subject, body });
      toast.success(t.createOk);
      onReload();
      onBadges();
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** 提交举报（IA v2.6：从 /reports 收进信箱）。后端 8 次/分钟、理由
   *  1–500 字；成功 toast 用 usertools.reportOk（与旧页同口径） */
  async function submitReport(
    type: ReportType,
    id: number,
    reason: string,
  ) {
    setBusy(true);
    try {
      await api.post("/api/v1/reports", {
        ref_type: type,
        ref_id: id,
        reason,
      });
      toast.success(dict.usertools.reportOk);
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return {
    busy, markRead, markAllRead, remove, move, send, createTicket,
    staffAction, staffArchive, submitReport,
  };
}
