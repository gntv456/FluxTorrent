"use client";

/**
 * 信箱状态（2026-12-23 重设计）：URL `?v=` 是视图唯一事实源，选中行
 * `?id=`。一个 hook 管七种视图的加载——侧栏 / 列表 / 阅读窗格三块都从
 * 它取数据，不各写一套请求。
 *
 * 并发守卫沿用 message-center 的 seqRef 手法：慢响应后到不覆盖新响应。
 * 写操作后只改内存里那一行（patchRaw），不重拉——重拉会让整表塌成骨架。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api-client";
import {
  isPmView,
  isStaffFromBadges,
  resolveIsStaff,
  resolveView,
  toMailView,
  type Badges,
  type MailView,
  type PmBox,
  type PmRow,
  type StaffRow,
  type ThreadRow,
  type TicketRow,
} from "./types";
import { isAlertPending, sentThreads } from "./rows";
import { patchMailParams } from "./mail-url";
import {
  fetchAllMessagePages,
  fetchAllStaffPages,
  fetchAllThreads,
} from "./fetch-all";

/** 列表每页条数（手机 30 / 桌面 100，沿用旧页口径） */
const PAGE = { mobile: 30, desktop: 100 };

/** 列表当前页的原始行（阅读窗格按 id 从这里取，不另发请求） */
export type RawRows =
  | { kind: "pm"; rows: PmRow[] }
  | { kind: "tickets"; rows: TicketRow[] }
  | { kind: "staff"; rows: StaffRow[] }
  | { kind: "threads"; rows: ThreadRow[] }
  | null;

/** 员工「用户来信」的子筛选：待答复(0+1) / 待确认(2) / 已关闭(3) */
export type InboxFilter = "open" | "2" | "3";

export interface MailState {
  view: MailView;
  /** 员工视角（class_id ≥ 90 ⇔ badges.staff !== null，与头像工具行同一枚开关） */
  isStaff: boolean;
  badges: Badges | null;
  boxes: PmBox[];
  boxId: number | null;
  search: string;
  selectedId: number | null;
  raw: RawRows;
  /** 列表标题旁的计数（未读 / 待答复 / 待确认，按视图取） */
  count: number | null;
  /** 员工「用户来信」子筛选（URL `?f=`，缺省 open=待答复） */
  inboxFilter: InboxFilter;
  setInboxFilter: (f: InboxFilter) => void;
  loading: boolean;
  error: string | null;
  selectView: (v: MailView) => void;
  selectBox: (id: number | null) => void;
  setSearch: (q: string) => void;
  selectRow: (id: number | null) => void;
  reload: () => void;
  /** 重拉但不清空旧 raw：阅读窗格不卸载，员工答复草稿不会被刷没 */
  reloadQuiet: () => void;
  refreshBadges: () => void;
  /** 本地改行（置已读 / 删一行），不发请求不重拉 */
  patchRaw: (fn: (r: RawRows) => RawRows) => void;
  /** 会话消息置已读成功后，同步列表与角标 */
  markThreadRead: (thread: ThreadRow, readN: number) => void;
}

export function useMailState(
  compact: boolean,
  staffProp: boolean | null,
): MailState {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [boxes, setBoxes] = useState<PmBox[]>([]);
  const [badges, setBadges] = useState<Badges | null>(null);
  const [raw, setRaw] = useState<RawRows>(null);
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);
  const badgeSeq = useRef(0);
  const quietRef = useRef(false);
  const loadRef = useRef<() => void>(() => {});
  const locationRef = useRef({ pathname, sp });
  locationRef.current = { pathname, sp };
  const pageSize = compact ? PAGE.mobile : PAGE.desktop;

  const rawView = toMailView(sp.get("v"));
  const boxId = sp.get("box") ? Number(sp.get("box")) : null;
  const search = sp.get("q") ?? "";
  const selectedId = sp.get("id") ? Number(sp.get("id")) : null;
  const fRaw = sp.get("f");
  const inboxFilter: InboxFilter =
    fRaw === "2" ? "2" : fRaw === "3" ? "3" : "open";
  // 身份：/me/badges 的权限结果为准（含用户级覆盖）；首帧/未知才用 RSC
  // 传入的 class_id 兜底。
  const badgeStaff = isStaffFromBadges(badges);
  const staffIdentity = badgeStaff ?? staffProp;
  const isStaff = resolveIsStaff(badgeStaff, staffProp);
  // 员工专属视图对会员回落（见 types.ts resolveView）
  const view = resolveView(rawView, staffIdentity);

  const go = useCallback(
    (patch: Record<string, string | null>) => {
      const cur = locationRef.current;
      router.replace(`${cur.pathname}${patchMailParams(cur.sp, patch)}`, {
        scroll: false,
      });
    },
    [router],
  );
  const selectView = useCallback(
    (v: MailView) => go({ v, id: null, box: null, q: null, f: null }),
    [go],
  );
  const setInboxFilter = useCallback(
    (f: InboxFilter) => go({ f: f === "open" ? null : f, id: null }),
    [go],
  );
  const selectBox = useCallback(
    (id: number | null) =>
      go({ v: "pm", box: id === null ? null : String(id), id: null }),
    [go],
  );
  const setSearch = useCallback((q: string) => go({ q, id: null }), [go]);
  const selectRow = useCallback(
    (id: number | null) => go({ id: id === null ? null : String(id) }),
    [go],
  );

  const refreshBadges = useCallback(() => {
    const seq = ++badgeSeq.current;
    void api.get<Badges>("/api/v1/me/badges").then((b) => {
      if (seq === badgeSeq.current) setBadges(b);
    }).catch(() => {});
  }, []);

  const markThreadRead = useCallback((thread: ThreadRow, readN: number) => {
    const remaining = Math.max(0, thread.unread - readN);
    setRaw((r) => r?.kind === "threads" ? {
      ...r,
      rows: r.rows.map((t) =>
        t.other_id === thread.other_id && t.last_id === thread.last_id
          ? { ...t, unread: Math.min(t.unread, remaining) }
          : t,
      ),
    } : r);
    refreshBadges();
  }, [refreshBadges]);

  const load = useCallback(() => {
    const seq = ++seqRef.current;
    const quiet = quietRef.current;
    quietRef.current = false;
    if (!quiet) setRaw(null);
    setError(null);
    const qs = new URLSearchParams({ limit: String(pageSize) });
    let req: Promise<unknown>;
    if (view === "pm" || view === "notices") {
      // 私信主列表 = 会话（按对方聚合，IA v2.5）；进文件夹 / 搜索是信件维度，
      // 仍走单封列表（一个文件夹里可能有来自多个人的信，按人聚合反而找不到）
      if (view === "pm" && boxId === null && !search.trim()) {
        req = fetchAllThreads("/api/v1/messages/threads").then((rows) => {
            if (seq !== seqRef.current) return;
            setRaw({ kind: "threads", rows });
            setCount(rows.reduce((n, t) => n + t.unread, 0));
          });
      } else {
        if (view === "notices") qs.set("is_system", "true");
        else if (boxId !== null) qs.set("box_id", String(boxId));
        else qs.set("is_system", "false");
        if (search.trim()) qs.set("search", search.trim());
        const path = "/api/v1/messages/inbox";
        req = fetchAllMessagePages(`${path}?${qs}`).then((items) => {
          if (seq !== seqRef.current) return;
          setRaw({ kind: "pm", rows: items });
        });
      }
    } else if (view === "sent") {
      // 已发送也是会话：按对方聚合，展开看我发过的和对方回的
      req = fetchAllThreads("/api/v1/messages/threads", {
        sent_only: "true",
      }).then((rows) => {
          if (seq !== seqRef.current) return;
          // 在服务端截断前筛选；客户端过滤兼容旧 API。
          setRaw({ kind: "threads", rows: sentThreads(rows) });
          setCount(null);
        });
    } else if (view === "tickets") {
      req = api
        .get<TicketRow[]>("/api/v1/me/staffmessages")
        .then((rows) => {
          if (seq !== seqRef.current) return;
          setRaw({ kind: "tickets", rows });
          setCount(rows.filter((r) => r.ticket_status === 2).length);
        });
    } else if (view === "replies") {
      req = fetchAllThreads("/api/v1/messages/staff", {
        view: "threads",
      }).then((rows) => {
        if (seq !== seqRef.current) return;
        setRaw({ kind: "threads", rows });
        setCount(rows.filter((t) => t.needs_reply).length);
      });
    } else if (view === "alerts") {
      req = fetchAllStaffPages("/api/v1/staffmessages?alerts=1").then(
        (rows) => {
          if (seq !== seqRef.current) return;
          setRaw({ kind: "staff", rows });
          setCount(rows.filter((r) => isAlertPending(r)).length);
        },
      );
    } else {
      // 员工「用户来信」：按子筛选走 open(=0+1) / status=2 / status=3；
      // 缺省 open=待答复（与旧 staffbox 的「待答」缺省同口径）
      const sq = new URLSearchParams();
      if (inboxFilter === "open") sq.set("open", "1");
      else sq.set("status", inboxFilter);
      req = fetchAllStaffPages(`/api/v1/staffmessages?${sq}`).then((rows) => {
        if (seq !== seqRef.current) return;
        setRaw({ kind: "staff", rows });
        setCount(rows.length);
      });
    }
    req.catch((e: unknown) => {
      if (seq !== seqRef.current) return;
      setError(e instanceof Error ? e.message : String(e));
    });
  }, [view, boxId, search, pageSize, inboxFilter]);
  // 异步写操作完成时调用的永远是“当前视图”的加载器，而非发起时旧闭包。
  loadRef.current = load;

  const reloadQuiet = useCallback(() => {
    quietRef.current = true;
    loadRef.current();
  }, []);

  const reload = useCallback(() => {
    loadRef.current();
  }, []);

  // 角标 / 文件夹：进页面与每次列表刷新后刷一次（写操作后计数要跟上）
  useEffect(() => {
    refreshBadges();
    if (isPmView(view)) {
      api
        .get<PmBox[]>("/api/v1/messages/boxes")
        .then(setBoxes)
        .catch(() => setBoxes([]));
    }
  }, [view, raw, refreshBadges]);

  useEffect(() => {
    load();
  }, [load]);

  let listCount = count;
  if (raw?.kind === "pm") {
    const current = raw.rows.filter((m) => m.unread).length;
    listCount = view === "notices"
      ? badges?.notices_unread ?? current : current;
  } else if (view === "pm" && raw?.kind === "threads") {
    listCount = raw.rows.reduce((n, t) => n + t.unread, 0);
  }
  return {
    view, isStaff, badges, boxes, boxId, search, selectedId, raw,
    count: listCount,
    inboxFilter, setInboxFilter,
    loading: raw === null && error === null,
    error,
    selectView, selectBox, setSearch, selectRow,
    reload,
    reloadQuiet,
    refreshBadges,
    patchRaw: setRaw,
    markThreadRead,
  };
}
