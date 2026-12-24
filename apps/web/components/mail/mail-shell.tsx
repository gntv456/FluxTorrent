"use client";

/**
 * 信箱页面壳（2026-12-23 重设计）：一个路由 /mail，三栏分栏视图。
 *
 * 侧栏 + 列表 + 阅读窗格都从 useMailState 取数据；写操作集中在
 * useMailActions；弹窗（写信 / 新建工单 / 删除确认）在这里开合。
 * 窄屏（<1024）阅读时列表与侧栏隐藏，返回钮清掉 ?id=。
 */

import { useMemo, useState } from "react";
import { useI18n } from "@/i18n/client";
import { useMediaQuery } from "@/lib/hooks/use-media";
import { MailSidebar, navCount } from "./mail-sidebar";
import { MailList } from "./mail-list";
import { MailRead } from "./mail-read";
import { ComposeModal } from "./mail-compose";
import { NewTicketModal } from "./mail-new-ticket";
import { MailDeleteConfirms } from "./mail-confirms";
import { ReportModal, useReportCompose } from "./mail-report";
import { useMailActions, type ComposeMode } from "./mail-actions";
import { useMailState } from "./use-mail-state";
import { useMailSelection } from "./use-mail-selection";
import {
  InboxTabs,
  MailBulkBar,
  NewTicketAction,
  Toolbar,
} from "./mail-controls";
import { useTicketNotes, useThread } from "./use-mail-fetch";
import {
  countLabelOf,
  pmToList,
  staffToList,
  threadsToList,
  ticketsToList,
  unreadOf,
} from "./rows";
import type { TextOf } from "./rows";
import { noticeText } from "@/lib/notice-text";
import { isPmView, type ListRow, type PmRow } from "./types";

/** `isStaff` 由 RSC 从 /me 的 class_id 算好传入（首帧就有身份，不等
 *  /me/badges 往返）；null = 服务端没取到，hook 内部回落到 badges 推断。 */
export function MailShell({ isStaff = null }: { isStaff?: boolean | null }) {
  const { dict } = useI18n();
  const t = dict.mail;
  const narrow = useMediaQuery("(max-width: 1023px)", false);
  const st = useMailState(narrow, isStaff);
  const report = useReportCompose();
  const [tick, setTick] = useState(0);
  const act = useMailActions({
    // quiet：写操作后重拉不清空 raw，阅读窗格不卸载（否则回复草稿丢失）
    onReload: st.reloadQuiet,
    onBadges: st.refreshBadges,
  });
  const [compose, setCompose] = useState<ComposeMode | null>(null);
  const [newTicket, setNewTicket] = useState(false);
  const [askDelete, setAskDelete] = useState<number | null>(null);
  const notes = useTicketNotes(
    st.view === "tickets" ? st.selectedId : null,
    false,
    tick,
  );
  const threadMsgs = useThread(
    st.view === "replies" || (isPmView(st.view) && st.raw?.kind === "threads")
      ? st.selectedId
      : null,
    tick,
    st.view === "replies",
  );

  // 行摊平是纯函数：原始行变了才重算。系统通知按 kind 现取译文
  const textOf = useMemo<TextOf>(
    () => (m, part) => noticeText(dict.messages, m, part),
    [dict],
  );
  const rows = useMemo<ListRow[] | null>(() => {
    const r = st.raw;
    if (!r) return null;
    if (r.kind === "pm") return pmToList(r.rows, t.sysSender, textOf);
    if (r.kind === "tickets") return ticketsToList(r.rows);
    if (r.kind === "threads") {
      return threadsToList(r.rows, t.sysSender, st.view);
    }
    return staffToList(r.rows, t.unassigned);
  }, [st.raw, st.view, t, textOf]);

  /** 写操作后：重拉列表 + 重拉时间线（tick 变化触发按需 hook） */
  const changed = () => {
    setTick((x) => x + 1);
    st.reloadQuiet();
  };

  // 置已读后本地改那一行 + 刷角标（不重拉列表，正文不闪断）
  const markRead = (m: PmRow) => {
    act.markRead(m.id, () => {
      const clear = (x: PmRow) => x.id === m.id ? { ...x, unread: false } : x;
      st.patchRaw((r) =>
        r?.kind === "pm" ? { ...r, rows: r.rows.map(clear) } : r,
      );
    });
  };

  const doDelete = () => {
    if (askDelete === null) return;
    const id = askDelete;
    setAskDelete(null);
    if (st.raw?.kind === "threads") {
      // 会话里删一条：等删除落库后再刷时间线（列表由 bulk 的 onReload 刷）。
      void act.remove([id]).then((ok) => ok && setTick((x) => x + 1));
      return;
    }
    void act.remove([id]).then((ok) => {
      if (!ok) return;
      st.selectRow(null);
      st.patchRaw((r) =>
        r?.kind === "pm" ? { ...r, rows: r.rows.filter((x) => x.id != id) } : r,
      );
    });
  };
  const threadView = st.raw?.kind === "threads";

  // 选择模式（设计样图 d2）：勾选 + 批量动作全在 use-mail-selection
  const sel = useMailSelection({
    view: st.view,
    boxId: st.boxId,
    search: st.search,
    inboxFilter: st.inboxFilter,
    threadView,
    rowIds: (rows ?? []).map((r) => r.id),
    act,
  });

  const send = async (to: string, subject: string, body: string) => {
    const mode = compose;
    if (!mode) return false;
    const ok = await act.send(to, subject, body, mode);
    if (ok) {
      setCompose(null);
      if (mode.kind === "reply") st.reload();
      else st.selectView("sent");
    }
    return ok;
  };

  const createTicket = async (subject: string, body: string) => {
    const ok = await act.createTicket(subject, body);
    if (ok) {
      setNewTicket(false);
      st.selectView("tickets");
    }
    return ok;
  };

  const { unreadN, unreadIds } = unreadOf(st.raw, st.count, isPmView(st.view));
  const unreadForToolbar =
    st.view === "notices" || (st.view === "pm" && threadView)
      ? Math.max(unreadN, navCount(st.view, st.badges))
      : unreadN;
  const emptyText =
    st.view === "tickets"
      ? t.emptyTickets
      : st.view === "replies"
        ? t.emptyReplies
        : st.view === "sent"
          ? t.emptySent
          : t.emptyList;
  // 标题旁的计数带单位（样图「5 待答复」「1 待确认」「3 未读」）
  const countLabel = countLabelOf(t, st.view, st.count, st.inboxFilter);
  const inboxTabs =
    st.view === "inbox" ? (
      <InboxTabs value={st.inboxFilter} onChange={st.setInboxFilter} />
    ) : undefined;

  return (
    <>
      <h1 className="sr-only">{t.title}</h1>
      <div
        className={`mail${
          narrow && st.selectedId !== null ? " mail--reading" : ""
        }`}
      >
        <nav className="mail__side" aria-label={t.title}>
          <MailSidebar
            view={st.view}
            isStaff={st.isStaff}
            badges={st.badges}
            boxes={st.boxes}
            boxId={st.boxId}
            onSelectView={st.selectView}
            onSelectBox={st.selectBox}
          />
        </nav>
        <MailList
          view={st.view}
          rows={rows}
          countLabel={countLabel}
          loading={st.loading}
          error={st.error}
          search={st.search}
          onSearch={st.setSearch}
          selectedId={st.selectedId}
          onSelect={(id) => st.selectRow(id)}
          onRetry={st.reload}
          tabs={inboxTabs}
          selectMode={sel.selectMode && sel.canSelect}
          selectedIds={sel.selected}
          onToggleSelect={sel.toggleSelect}
          bulkBar={
            <MailBulkBar
              view={st.view}
              selectedN={sel.selected.length}
              allSelected={sel.allSelected}
              busy={act.busy}
              boxes={st.boxes}
              onSelectAll={sel.toggleAll}
              onMarkRead={sel.bulkMarkRead}
              onMove={sel.bulkMove}
              onDelete={sel.bulkDelete}
              onArchive={sel.bulkArchive}
            />
          }
          actions={
            <Toolbar
              view={st.view}
              unreadN={unreadForToolbar}
              busy={act.busy}
              canSelect={sel.canSelect}
              selectMode={sel.selectMode}
              onCompose={() => setCompose({ kind: "new" })}
              onMarkAll={() => act.markAllRead(
                unreadIds, st.view === "notices",
              )}
              onNewTicket={() => setNewTicket(true)}
              onReport={() => report.show()}
              onToggleSelect={sel.toggleSelectMode}
            />
          }
          emptyText={emptyText}
          emptyAction={
            st.view === "tickets" ? (
              <NewTicketAction onClick={() => setNewTicket(true)} />
            ) : undefined
          }
        />
        <MailRead
          view={st.view}
          raw={st.raw}
          selectedId={st.selectedId}
          systemTitle={t.sysSender}
          textOf={textOf}
          notes={notes}
          threadMsgs={threadMsgs}
          onRead={markRead}
          onThreadRead={st.markThreadRead}
          onBack={() => st.selectRow(null)}
          onReply={(m) => setCompose({ kind: "reply", of: m })}
          onForward={(m) => setCompose({ kind: "forward", of: m })}
          onDelete={(id) => setAskDelete(id)}
          onChanged={changed}
        />
      </div>
      <ComposeModal
        mode={compose}
        busy={act.busy}
        onClose={() => setCompose(null)}
        onSend={send}
      />
      <NewTicketModal
        open={newTicket}
        busy={act.busy}
        onClose={() => setNewTicket(false)}
        onSubmit={createTicket}
      />
      <ReportModal
        key={`${report.open}:${report.preset.type}:${report.preset.id}`}
        open={report.open}
        busy={act.busy}
        preset={report.preset}
        onClose={report.close}
        onSubmit={async (type, id, reason) => {
          const ok = await act.submitReport(type, id, reason);
          if (ok) report.close();
          return ok;
        }}
      />
      <MailDeleteConfirms
        askDelete={askDelete}
        bulkOpen={sel.askBulkDelete}
        bulkN={sel.selected.length}
        busy={act.busy}
        onCancelSingle={() => setAskDelete(null)}
        onConfirmSingle={doDelete}
        onCloseBulk={sel.closeAskBulkDelete}
        onConfirmBulk={sel.doBulkDelete}
      />
    </>
  );
}
