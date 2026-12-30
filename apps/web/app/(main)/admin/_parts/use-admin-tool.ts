"use client";

import { useCallback, useEffect, useState } from "react";
import type { PanelEntry } from "@/components/admin-shell";
import { LEGACY_TOOL } from "./legacy-tool";

function current() {
  const raw = new URLSearchParams(window.location.search).get("tool");
  if (!raw) return "overview";
  return Object.hasOwn(LEGACY_TOOL, raw) ? LEGACY_TOOL[raw]! : raw;
}

export function useAdminTool(entries: PanelEntry[]) {
  const [tool, setTool] = useState("");
  useEffect(() => {
    const read = () => setTool(current());
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);
  useEffect(() => {
    const e = entries.find(x => x.tab_key === tool);
    if (e && !e.url.startsWith("/admin?tool=")) {
      window.location.replace(e.url);
    }
  }, [entries, tool]);
  const handleTool = useCallback((key: string, ev?: { detail?: number }) => {
    const e = entries.find(x => x.tab_key === key);
    if (e && !e.url.startsWith("/admin?tool=")) {
      window.location.assign(e.url);
      return;
    }
    // 再点一次当前工具 = 什么都不做（此前无条件 scrollTo(0)：侧栏点一下
    // 已选中的项，页面就被拽回顶部——站长反馈的「关闭也回顶」就是这个）。
    if (key === current()) return;
    const url = `/admin?tool=${encodeURIComponent(key)}`;
    window.history.pushState(null, "", url);
    setTool(key);
    // 鼠标点侧栏：注意力在鼠标处，不动视口、不抢焦点——此前无条件
    // scrollTo(0) + focus(h1)，长列表翻到一半点菜单就被拽回顶部
    // （2026-12-30 站长反馈）。
    // 键盘触发（detail === 0：↑↓ 在菜单项间移动后回车/空格）：焦点从被
    // 卸载的按钮上掉出来，必须交给新工具的 h1，读屏用户才知道内容换了。
    // 视口也回到标题处：html 是 scroll-behavior:smooth，刚挂载的元素上
    // focus({preventScroll}) 拦不住滚动，实测会平滑滑到 y≈154 停在半路；
    // 与其让它停在半路，不如瞬时把标题送到顶。
    if (ev && ev.detail !== 0) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    requestAnimationFrame(() => {
      const h = document.querySelector<HTMLElement>(".pghd h1");
      if (h) {
        h.tabIndex = -1;
        h.focus({ preventScroll: true });
      }
    });
  }, [entries]);
  return { tool, handleTool };
}
