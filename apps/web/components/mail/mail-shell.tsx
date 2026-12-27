"use client";

/** 信箱壳：三栏（窄屏推入阅读）；写操作经 useMailActions。 */

import { useMemo, useState } from "react";
import { useI18n } from "@/i18n/client";
import { useMediaQuery } from "@/lib/hooks/use-media";
import { MailSidebar, navCount } from "./mail-sidebar";
import { MailList } from "./mail-list";
import { MailRead } from "./mail-read";
import { AlertFilters } from "./mail-alert-filters";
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

/** `isStaff` 为 RSC class 兜底；/me/badges 返回后以真实权限为准。 */
export function MailShell({ isStaff = null }: { isStaff?: boolean | null }) {
  const { dict } = useI18n();
  const t = dict.mail;
  const narrow = useMediaQuery("(max-width: 1023px)", false);
  const st = useMailState(narrow, isStaff);
  const report = useReportCompose();
  const [tick, setTick] = useState(0);
  const act = useMailActions({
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

  const changed = () => {
    setTick((x) => x + 1);
    st.reloadQuiet();
  };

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

  const sel = useMailSelection({
    view: st.view,
    boxId: st.boxId,
    search: st.search,
    inboxFilter: `${st.inboxFilter}:${st.alertState}:${st.alertCat}`,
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
      else if (st.view === "sent") st.reload();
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

  const { unreadN, unreadIds } = unreadOf(st.raw, isPmView(st.view));
  const unreadForToolbar =
    st.view === "notices" || (st.view === "pm" && threadView)
      ? Math.max(unreadN, navCount(st.view, st.badges))
      : unreadN;
  const markMode = st.view === "notices" ? "notices"
    : st.view === "pm" && threadView ? "pm" : "selected";
  const markLabel = markMode === "notices" ? t.markAllNoticesRead
    : markMode === "pm" ? t.markAllPmRead : t.markSelectedRead;
  const emptyText =
    st.view === "tickets"
      ? t.emptyTickets
      : st.view === "replies"
        ? t.emptyReplies
        : st.view === "sent"
          ? t.emptySent
          : t.emptyList;
  const countLabel =
    countLabelOf(t, st.view, st.count, st.inboxFilter, st.alertState);
  const inboxTabs =
    st.view === "inbox" ? (
      <InboxTabs value={st.inboxFilter} onChange={st.setInboxFilter} />
    ) : st.view === "alerts" ? (
      <AlertFilters state={st.alertState} cat={st.alertCat}
        facets={st.raw?.kind === "staff" ? st.raw.alertFacets : undefined} />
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
              markAllLabel={markLabel}
              busy={act.busy}
              canSelect={sel.canSelect}
              selectMode={sel.selectMode}
              onCompose={() => setCompose({ kind: "new" })}
              onMarkAll={() => act.markAllRead(unreadIds, markMode)}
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
        onClose={() => { if (!act.busy) setCompose(null); }}
        onSend={send}
      />
      <NewTicketModal
        open={newTicket}
        busy={act.busy}
        onClose={() => { if (!act.busy) setNewTicket(false); }}
        onSubmit={createTicket}
      />
      <ReportModal
        key={`${report.open}:${report.preset.type}:${report.preset.id}`}
        open={report.open}
        busy={act.busy}
        preset={report.preset}
        onClose={() => { if (!act.busy) report.close(); }}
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
