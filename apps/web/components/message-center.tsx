"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, pagedGet } from "@/lib/api-client";
import { useI18n, apiErrorMessage } from "@/i18n/client";
import { useDebounced } from "@/lib/hooks/use-debounced";
import { toast } from "@/components/ui/toast";
import {
  MessageTable,
  type MessageRow,
  type PmBox,
} from "@/components/message-center-table";
import { MessageCards } from "@/components/message-center-cards";
import { ComposeForm, BoxManager } from "@/components/message-center-compose";
import { useMessageCompose } from "@/components/message-center-compose-hook";
import { useMessageActions } from "@/components/message-center-actions";
import {
  ToolbarSwitcher,
  BulkBar,
} from "@/components/message-center-toolbar";
import { StatePanel } from "@/components/ui/state-panel";
import { SkeletonRows } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Pager } from "@/components/ui/pager";
import { useIsCompact } from "@/lib/hooks/use-media";

// 站内消息中心（messages.php 全功能口径）：收件箱/发件箱/自建文件夹 ·
// 搜索 · 未读筛选 · 批量已读/删除/移动 · 回复（Re:+引用）/转发 · 文件夹管理。
// 反馈协议（W-10/W-23）：写操作统一 toast；批量删除走 ConfirmDialog danger。

/** 每页条数：窄屏 20（卡片一屏多；此前一次拉 100 条，角标与列表对不上，
 *  接口早支持 limit/offset 却没用）；桌面不分页一次 100 条是既有行为。 */
const PAGE_MOBILE = 20;
const PAGE_DESKTOP = 100;

export function MessageCenter() {
  const { dict } = useI18n();
  // 深链参数一次读齐：userbar 的 ?box=sent、通知中心的 ?unread=true
  const params = typeof window === "undefined"
    ? null
    : new URLSearchParams(window.location.search);
  const [box, setBox] = useState<"inbox" | "sent">(
    () => (params?.get("box") === "sent" ? "sent" : "inbox"));
  const [folder, setFolder] = useState<number | null>(null); // null=主收件箱
  const [rows, setRows] = useState<MessageRow[] | null>(null);
  const [boxes, setBoxes] = useState<PmBox[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [searchDraft, setSearch] = useState("");
  const search = useDebounced(searchDraft, 400);
  const [onlyUnread, setOnlyUnread] = useState(
    () => params?.get("unread") === "true");
  const [err, setErr] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState<number | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [boxManage, setBoxManage] = useState(false);
  const [newBoxName, setNewBoxName] = useState("");
  // 批量删除二次确认（W-23：window.confirm → ConfirmDialog danger）
  const [askBulkDelete, setAskBulkDelete] = useState(false);
  // 窄屏「⋯」面板（只看未读 + 批量操作）
  const [moreOpen, setMoreOpen] = useState(false);
  const t = dict.messages;

  const compact = useIsCompact();
  const pageSize = compact ? PAGE_MOBILE : PAGE_DESKTOP;
  // 并发守卫：窄屏（20/页）与桌面（100/页）两条请求会重叠，慢响应后到
  // 会把窄屏那页覆盖成 100 条（页高翻三倍）。用序号只认最后一次。
  const listSeqRef = useRef(0);
  const load = useCallback(() => {
    const seq = ++listSeqRef.current;
    setRows(null);
    setErr(null);
    setSelected([]);
    const qs = new URLSearchParams();
    if (folder !== null && box === "inbox") qs.set("box_id", String(folder));
    if (search.trim()) qs.set("search", search.trim());
    if (onlyUnread && box === "inbox") qs.set("unread", "true");
    qs.set("limit", String(pageSize));
    qs.set("offset", String((page - 1) * pageSize));
    pagedGet<MessageRow>(`/api/v1/messages/${box}?${qs.toString()}`)
      .then((r) => {
        if (seq !== listSeqRef.current) return;
        setRows(r.items);
        setTotal(r.total);
      })
      .catch((e) => {
        if (seq !== listSeqRef.current) return;
        setErr(apiErrorMessage(dict, e) || dict.common.loadFailed);
      });
    api
      .get<PmBox[]>("/api/v1/messages/boxes")
      .then(setBoxes)
      .catch((e) => {
        setBoxes([]);
        toast.error(dict.common.loadFailed, {
          requestId: e instanceof ApiError ? e.requestId : undefined,
        });
      });
  }, [box, folder, search, onlyUnread, page, pageSize, dict]);

  useEffect(() => {
    load();
  }, [load]);

  const act = useMessageActions({
    load,
    selected,
    setAskBulkDelete,
    onBoxSaved: () => {
      setNewBoxName("");
      setBoxManage(false);
    },
  });

  const compose = useMessageCompose(() => {
    setBox("sent");
    setPage(1);
    load();
  });

  /** 打开详情即置已读（短路同条重复打开） */
  function openMsg(m: MessageRow) {
    if (openId === m.id) return setOpenId(null);
    setOpenId(m.id);
    if (box !== "inbox" || !m.unread) return;
    // 只本地更新那一行的未读态：此前 markread 成功后调 load() 会
    // setRows(null) ⇒ 整表塌成骨架再弹回，展开的正文闪断，且勾选被清空。
    setRows((prev) =>
      prev
        ? prev.map((x) => (x.id === m.id ? { ...x, unread: false } : x))
        : prev,
    );
    api
      .post("/api/v1/messages/markread", { ids: [m.id] })
      .catch((e) => toast.error(apiErrorMessage(dict, e)));
  }

  const pages = total === null ? 1 : Math.max(1, Math.ceil(total / pageSize));
  const bulkBar =
    rows && rows.length > 0 ? (
      <BulkBar
        t={t}
        box={box}
        boxes={boxes}
        selected={selected}
        allSelected={selected.length === rows.length}
        onToggleAll={(on) =>
          setSelected(on ? rows.map((r) => r.id) : [])
        }
        busy={act.busy}
        onMarkRead={() => void act.bulk("markread")}
        onMove={(f) => void act.bulk("move", f)}
        onDelete={() => setAskBulkDelete(true)}
      />
    ) : null;
  /** 回复/转发：先收起已展开的详情，再进写信态 */
  const startReply = (m: MessageRow, mode: "reply" | "forward") => {
    setOpenId(null);
    compose.startFrom(m, mode);
  };
  /** 换信箱/文件夹/筛选 ⇒ 回到第一页（否则会停在一个不存在的页码上） */
  const backToFirst = () => setPage(1);

  return (
    <section className="flex flex-col gap-3">
      {/* 切换 + 写信 + 搜索/筛选 */}
      <ToolbarSwitcher
        t={t}
        box={box}
        folder={folder}
        boxes={boxes}
        search={search}
        setSearch={(v) => { setSearch(v); backToFirst(); }}
        onlyUnread={onlyUnread}
        setOnlyUnread={(v) => { setOnlyUnread(v); backToFirst(); }}
        onShowInbox={() => {
          setBox("inbox");
          setFolder(null);
          setOpenId(null);
          backToFirst();
        }}
        onShowFolder={(id) => {
          setBox("inbox");
          setFolder(id);
          setOpenId(null);
          backToFirst();
        }}
        onShowSent={() => {
          setBox("sent");
          setOpenId(null);
          backToFirst();
        }}
        onToggleManage={() => setBoxManage((v) => !v)}
        managing={boxManage}
        onCompose={compose.open}
        moreOpen={moreOpen}
        onToggleMore={() => setMoreOpen((v) => !v)}
        bulk={bulkBar}
      />
      {/* 文件夹管理（建/改名/删除=清空名） */}
      {boxManage && (
        <BoxManager
          t={t}
          boxes={boxes}
          newBoxName={newBoxName}
          setNewBoxName={setNewBoxName}
          busy={act.busy}
          onUpsert={(id, name) => void act.upsertBox(id, name)}
        />
      )}

      {compose.composing && (
        <ComposeForm
          t={t}
          replyTo={compose.replyTo}
          forwardOf={compose.forwardOf}
          to={compose.to}
          setTo={compose.setTo}
          subject={compose.subject}
          setSubject={compose.setSubject}
          body={compose.body}
          setBody={compose.setBody}
          busy={compose.busy}
          onSend={compose.send}
          onCancel={() => compose.setComposing(false)}
        />
      )}

      {/* 批量操作条：桌面常驻，窄屏进工具条的「⋯」面板（同一份内容） */}
      <div className={moreOpen ? "block sm:hidden" : "hidden sm:block"}>
        {bulkBar}
      </div>

      {/* 批量删除二次确认（W-16/W-23：danger 口径，遮罩不可点关） */}
      <ConfirmDialog
        open={askBulkDelete}
        onClose={() => setAskBulkDelete(false)}
        onConfirm={() => {
          setAskBulkDelete(false);
          void act.bulk("delete");
        }}
        tone="danger"
        title={t.deleteSelTitle}
        message={t.deleteSelConfirm.replace("{n}", String(selected.length))}
        busy={act.busy}
      />
      {/* 四态路由（W-03 试点）：StatePanel 调度四态 */}
      <StatePanel
        loading={!err && rows === null}
        error={err}
        empty={!err && rows !== null && rows.length === 0}
        emptyTitle={t.empty}
        onRetry={load}
        loadingFallback={<SkeletonRows rows={8} />}
      >
        {rows && rows.length > 0 && (
          <>
            {/* 桌面：六列表格 */}
            <div className="hidden sm:block">
              <MessageTable
                box={box}
                rows={rows}
                selected={selected}
                onToggle={(id, on) =>
                  setSelected((s) =>
                    on ? [...s, id] : s.filter((x) => x !== id),
                  )
                }
                openId={openId}
                onOpen={openMsg}
                onReply={(m) => startReply(m, "reply")}
                onForward={(m) => startReply(m, "forward")}
              />
            </div>
            {/* 手机：卡片（发件人/时间回到第一层） */}
            <MessageCards
              box={box}
              rows={rows}
              openId={openId}
              onOpen={openMsg}
              onReply={(m) => startReply(m, "reply")}
              onForward={(m) => startReply(m, "forward")}
            />
            {pages > 1 && (
              <Pager
                page={page}
                pages={pages}
                total={total ?? undefined}
                onStep={(p) => {
                  setOpenId(null);
                  setPage(p);
                }}
              />
            )}
          </>
        )}
      </StatePanel>
    </section>
  );
}
