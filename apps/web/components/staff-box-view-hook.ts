"use client";

/** 管理组信箱视图状态 hook（IA v2.2）：URL 是唯一事实源。
 *
 *  规则住在 lib/staffbox-view.ts（纯函数、可单测）；本 hook 只做三件事：
 *  ① 挂载时读一次地址栏对齐（SSR 首帧按缺省渲染，不闪错页签）；
 *  ② 浏览器前进/后退跟回；
 *  ③ setView 时 replaceState 写回地址栏（与 useGameTab 同口径：不产生
 *     历史条目，避免用户点五次页签要按五次后退）。 */
import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_STATE,
  parseViewState,
  readLocationSearch,
  writeViewState,
  type ViewState,
} from "@/lib/staffbox-view";

export function useStaffBoxView() {
  const [state, setState] = useState<ViewState>(DEFAULT_STATE);

  useEffect(() => {
    const next = parseViewState(readLocationSearch());
    setState((cur) => (sameView(cur, next) ? cur : next));
    const onPop = () => setState(parseViewState(readLocationSearch()));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const setView = useCallback((patch: Partial<ViewState>) => {
    setState((cur) => {
      const next: ViewState = { ...cur, ...patch };
      // 切视图时子筛选回各自缺省：desk/ticket 不继承 alerts 的 all / cat
      if (patch.view && patch.view !== cur.view) {
        next.answered = "0";
        next.ticketStatus = "";
        next.cat = "";
      }
      writeViewState(next);
      return next;
    });
  }, []);

  return { state, setView };
}

function sameView(a: ViewState, b: ViewState): boolean {
  return (
    a.view === b.view
    && a.answered === b.answered
    && a.ticketStatus === b.ticketStatus
    && a.cat === b.cat
  );
}
