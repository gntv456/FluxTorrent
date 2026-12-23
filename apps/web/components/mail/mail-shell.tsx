"use client";

/**
 * 信箱页面壳（2026-12-23 重设计）：一个路由 /mail，三栏分栏视图。
 *
 * 侧栏 + 列表 + 阅读窗格都从 useMailState 取数据；写操作集中在
 * useMailActions；弹窗（写信 / 新建工单 / 删除确认）在这里开合。
 * 窄屏（<1024）阅读时列表与侧栏隐藏，返回钮清掉 ?id=。
 */

import { useMemo, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useI18n } from "@/i18n/client";
import { useMediaQuery } from "@/lib/hooks/use-media";
import { MailSidebar } from "./mail-sidebar";
import { MailList } from "./mail-list";
import { MailRead } from "./mail-read";
import { ComposeModal } from "./mail-compose";
import { NewTicketModal } from "./mail-new-ticket";
import { useMailActions, type ComposeMode } from "./mail-actions";
import { useMailState } from "./use-mail-state";
import { useMailSelection } from "./use-mail-selection";
import { InboxTabs, MailBulkBar, Toolbar } from "./mail-controls";
import { useTicketNotes, useThread } from "./use-mail-fetch";
import { pmToList, staffToList, threadsToList, ticketsToList } from "./rows";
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
  const [tick, setTick] = useState(0);
  const act = useMailActions({
    onReload: st.reload,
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
    st.view === "replies" ? st.selectedId : null,
    tick,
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
    if (r.kind === "threads") return threadsToList(r.rows, t.sysSender);
    return staffToList(r.rows, t.unassigned);
  }, [st.raw, t, textOf]);

  /** 写操作后：重拉列表 + 重拉时间线（tick 变化触发按需 hook） */
  const changed = () => {
    setTick((x) => x + 1);
    st.reload();
  };

  // 置已读后本地改那一行 + 刷角标（不重拉列表，正文不闪断）
  const markRead = (m: PmRow) => {
    const clear = (x: PmRow) => (x.id === m.id ? { ...x, unread: false } : x);
    st.patchRaw((r) =>
      r?.kind === "pm" ? { ...r, rows: r.rows.map(clear) } : r,
    );
    act.markRead(m.id);
  };

  const doDelete = () => {
    if (askDelete === null) return;
    const id = askDelete;
    setAskDelete(null);
    st.patchRaw((r) =>
      r?.kind === "pm" ? { ...r, rows: r.rows.filter((x) => x.id !== id) } : r,
    );
    st.selectRow(null);
    void act.remove([id]);
  };

  // 选择模式（设计样图 d2）：勾选 + 批量动作全在 use-mail-selection
  const sel = useMailSelection({
    view: st.view,
    boxId: st.boxId,
    search: st.search,
    inboxFilter: st.inboxFilter,
    rowIds: (rows ?? []).map((r) => r.id),
    act,
  });

  const send = async (to: string, subject: string, body: string) => {
    const mode = compose;
    if (!mode) return false;
    const ok = await act.send(to, subject, body, mode);
    if (ok) {
      setCompose(null);
      st.selectView(mode.kind === "reply" ? st.view : "sent");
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

  const unreadIds =
    isPmView(st.view) && st.raw?.kind === "pm"
      ? st.raw.rows.filter((m) => m.unread).map((m) => m.id)
      : [];
  const emptyText =
    st.view === "tickets"
      ? t.emptyTickets
      : st.view === "replies"
        ? t.emptyReplies
        : t.emptyList;
  // 标题旁的计数带单位（样图「5 待答复」「1 待确认」「3 未读」）
  const countLabel = (() => {
    if (st.count === null || st.count === 0) return null;
    const n = String(st.count);
    if (st.view === "pm" || st.view === "notices" || st.view === "replies")
      return t.unreadCount.replace("{n}", n);
    if (st.view === "tickets") return t.confirmCount.replace("{n}", n);
    if (st.view === "inbox") {
      const tpl =
        st.inboxFilter === "open"
          ? t.pendingCount
          : st.inboxFilter === "2"
            ? t.confirmCount
            : t.closedCount;
      return tpl.replace("{n}", n);
    }
    return t.unhandledCount.replace("{n}", n);
  })();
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
              unreadN={unreadIds.length}
              busy={act.busy}
              canSelect={sel.canSelect}
              selectMode={sel.selectMode}
              onCompose={() => setCompose({ kind: "new" })}
              onMarkAll={() => act.markAllRead(unreadIds)}
              onNewTicket={() => setNewTicket(true)}
              onToggleSelect={sel.toggleSelectMode}
            />
          }
          emptyText={emptyText}
          emptyAction={
            st.view === "tickets" ? (
              <button
                type="button"
                className="mail__btn mail__btn--pri"
                onClick={() => setNewTicket(true)}
              >
                {t.emptyTicketsAction}
              </button>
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
      <ConfirmDialog
        open={askDelete !== null}
        onClose={() => setAskDelete(null)}
        onConfirm={doDelete}
        tone="danger"
        title={t.delete}
        message={t.deleteSelConfirm.replace("{n}", "1")}
        busy={act.busy}
      />
      <ConfirmDialog
        open={sel.askBulkDelete}
        onClose={sel.closeAskBulkDelete}
        onConfirm={sel.doBulkDelete}
        tone="danger"
        title={t.deleteSelTitle}
        message={t.deleteSelConfirm.replace("{n}", String(sel.selected.length))}
        busy={act.busy}
      />
    </>
  );
}
