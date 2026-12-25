"use client";

/**
 * 信箱选择模式（2026-12-23 重设计）：勾选状态 + 批量动作。
 * 从 mail-shell.tsx 拆出守 300 行门禁。
 *
 * 切视图 / 切文件夹 / 搜索词 / 来信子筛选变化时退出选择模式（勾的是旧列表
 * 的行）。`canSelect` 为假的视图（我的工单 / 管理组回信）不给选择钮。
 */

import { useEffect, useState } from "react";
import type { MailView } from "./types";
import type { MarkReadMode } from "./mail-actions";

/** 批量动作依赖的 act 子集（useMailActions 返回值满足） */
export interface SelectionAct {
  markAllRead: (ids: number[], mode?: MarkReadMode) => void;
  remove: (ids: number[]) => Promise<boolean>;
  move: (ids: number[], folder: number | null) => void;
  staffAction: (a: "mark" | "delete", ids: number[]) => Promise<void>;
  staffArchive: (ids: number[]) => Promise<void>;
}

export function useMailSelection({
  view,
  boxId,
  search,
  inboxFilter,
  threadView,
  rowIds,
  act,
}: {
  view: MailView;
  boxId: number | null;
  search: string;
  inboxFilter: string;
  /** 列表行是会话而非信件（IA v2.5 私信/已发送主列表）：批量动作按
   *  消息 id，会话行没有——不给选择；进文件夹 / 搜索后仍是单封列表 */
  threadView: boolean;
  rowIds: number[];
  act: SelectionAct;
}) {
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [askBulkDelete, setAskBulkDelete] = useState(false);

  useEffect(() => {
    setSelectMode(false);
    setSelected([]);
  }, [view, boxId, search, inboxFilter, threadView]);

  const canSelect =
    !threadView &&
    (view === "pm" ||
      view === "notices" ||
      view === "sent" ||
      view === "inbox" ||
      view === "alerts");
  const allSelected = rowIds.length > 0 && selected.length === rowIds.length;

  const exitSelect = () => {
    setSelectMode(false);
    setSelected([]);
  };
  const toggleSelectMode = () => {
    setSelectMode((v) => !v);
    setSelected([]);
  };
  const toggleSelect = (id: number) =>
    setSelected((s) =>
      s.includes(id) ? s.filter((x) => x !== id) : [...s, id],
    );
  const toggleAll = () => setSelected(allSelected ? [] : rowIds);

  const bulkMarkRead = () => {
    if (selected.length === 0) return;
    if (view === "inbox") void act.staffAction("mark", selected);
    else act.markAllRead(selected, "selected");
    exitSelect();
  };
  const bulkMove = (folder: number | null) => {
    act.move(selected, folder);
    exitSelect();
  };
  const bulkDelete = () => {
    if (selected.length > 0) setAskBulkDelete(true);
  };
  const doBulkDelete = () => {
    setAskBulkDelete(false);
    if (selected.length === 0) return;
    if (view === "inbox") void act.staffAction("delete", selected);
    else act.remove(selected);
    exitSelect();
  };
  const bulkArchive = () => {
    void act.staffArchive(selected);
    exitSelect();
  };

  return {
    selectMode,
    selected,
    canSelect,
    allSelected,
    toggleSelectMode,
    toggleSelect,
    toggleAll,
    exitSelect,
    bulkMarkRead,
    bulkMove,
    bulkDelete,
    doBulkDelete,
    bulkArchive,
    askBulkDelete,
    closeAskBulkDelete: () => setAskBulkDelete(false),
  };
}
