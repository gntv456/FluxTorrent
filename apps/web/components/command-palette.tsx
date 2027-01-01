"use client";

/**
 * FluxTorrent · 导航命令面板（参考 HHanClub ⌘K 命令面板，2026-12-12）
 *
 * 与 GlobalSearch 的分工（刻意不重复）：
 *  - GlobalSearch：搜「内容」——种子 / 论坛主题，走接口，命中即跳详情。
 *  - CommandPalette：搜「入口」——页面导航 + 功能跳转，纯本地过滤，零请求。
 * 两者在顶栏并存：放大镜=内容搜索，⌘K=快速导航（命令面板）。
 *
 * 设计要点（对标来源的可用性细节）：
 *  - Ctrl/⌘+K 唤起；Esc 关闭；↑↓ 选择；↵ 打开；每次打开聚焦输入框。
 *  - 关键词匹配见 command-palette-core.ts（空格分词多词 AND）。
 *  - 分组展示（一级 / 子级 / 分组），键盘选中项自动 scrollIntoView。
 *  - 焦点陷阱：Tab 在面板内循环，关闭后焦点回触发元素。
 *  - 无障碍：role=dialog / role=listbox / aria-activedescendant。
 *  - 手机从放大镜进入，触屏滚动不会触发跳转。
 *
 * 数据来源：layout.tsx 已构建好的 NavItem[]（primary/groups），此处只做
 * 扁平化与过滤，不引入新的请求或全局状态。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { Icon } from "@/components/icons";
import { CommandGlyph } from "@/components/command-glyph";
import {
  flattenSections,
  searchPalette,
  type PaletteRow,
  type PaletteSection,
} from "@/components/command-palette-core";
import {
  usePaletteFocus,
  usePaletteKeys,
  usePaletteToggle,
} from "@/components/command-palette-keys";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";

export type {
  PaletteItem,
  PaletteSection,
} from "@/components/command-palette-core";

/** 触发按钮上的键位提示：两种键都能唤起，只按平台换显示 */
function pickTriggerHint(isMac: boolean, ctrl: string, mac: string): string {
  return isMac ? mac : ctrl;
}

export function CommandPalette({
  sections,
  openLabel,
  placeholder,
  emptyText,
  hintNavigate,
  hintOpen,
  hintClose,
  triggerHint,
  triggerHintMac,
}: {
  /** 已按站点配置构建的分组导航（primary 作为第一组，groups 顺延） */
  sections: PaletteSection[];
  /** 触发按钮可访问名 */
  openLabel: string;
  placeholder: string;
  emptyText: string;
  hintNavigate: string;
  hintOpen: string;
  hintClose: string;
  /** 顶栏触发按钮上的键位提示文字，如 "Ctrl K" */
  triggerHint: string;
  /** Mac 上的键位提示文字，如 "⌘ K"（缺省回落到 triggerHint） */
  triggerHintMac?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  // 面板 portal 到 body（同 Modal）：触发钮在顶栏里，而顶栏带 backdrop-filter（玻璃磨砂），
  // 它会成为 position:fixed 的包含块——遮罩被截成顶栏那么高的一小块，面板从中溢出，
  // 「点面板外关闭」落空（2026-12-21 弹层扫描实测：遮罩 1440×124，点 (200,800) 关不掉）。
  // SSR 期没有 document：挂载闸与 Modal 同款，不用 typeof document 判（首帧不一致）。
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // 键位提示按平台换字。不能在模块作用域读 navigator：服务端求值恒为
  // false、Mac 客户端为 true，首屏就会水合不一致。挂载后再取。
  const [isMac, setIsMac] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const originRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform));
  }, []);

  const rows = useMemo<PaletteRow[]>(
    () => flattenSections(sections),
    [sections],
  );

  const filtered = useMemo(() => searchPalette(rows, q), [rows, q]);
  const count = filtered.length;

  // Ctrl/⌘+K 全局唤起
  const toggle = useCallback((origin?: HTMLElement) => {
    originRef.current = origin ?? null;
    setOpen((v) => !v);
  }, []);
  usePaletteToggle(toggle);

  // 打开时清空 + 聚焦；滚动锁走仓库统一的计数版（弹层可叠开）
  useEffect(() => {
    if (!open) return;
    setQ("");
    setActive(0);
  }, [open]);
  usePaletteFocus(open, inputRef);
  useBodyScrollLock(open);

  const close = useCallback(() => {
    setOpen(false);
    (originRef.current ?? btnRef.current)?.focus();
    originRef.current = null;
  }, []);

  const go = useCallback(
    (row?: PaletteRow) => {
      const target = row ?? filtered[active];
      if (!target) return;
      setOpen(false);
      router.push(target.href);
    },
    [filtered, active, router],
  );

  // 面板内键盘：↑↓/回车/Esc/Tab 焦点陷阱
  usePaletteKeys({
    open,
    onMove: useCallback(
      (delta: 1 | -1) =>
        setActive((i) => (count ? (i + delta + count) % count : 0)),
      [count],
    ),
    onPick: go,
    onClose: close,
    onTrapTab: useCallback(() => inputRef.current?.focus(), []),
  });

  // 选中项滚动可见
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-idx="${active}"]`,
    );
    el?.scrollIntoView?.({ block: "nearest" });
  }, [active, open, filtered]);

  // 结果变化时把选中项夹回有效范围
  useEffect(() => {
    setActive((i) => Math.min(i, Math.max(0, count - 1)));
  }, [count]);

  const activeId = filtered[active] ? `cp-opt-${active}` : undefined;
  const shownHint = pickTriggerHint(
    isMac,
    triggerHint,
    triggerHintMac ?? triggerHint,
  );

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="cp-trigger"
        aria-label={openLabel}
        title={`${openLabel} (${shownHint})`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => toggle()}
      >
        {/* ⌘ 而非放大镜：左边紧挨着内容搜索的放大镜，同图标并排分不出（2026-12-25） */}
        <CommandGlyph size={18} />
        <span className="cp-trigger__hint" aria-hidden="true">
          {shownHint}
        </span>
      </button>

      {open &&
        mounted &&
        createPortal(
          <div
            className="cp-overlay"
            role="presentation"
            onMouseDown={(e) => {
              // 点遮罩关闭（点在面板外）
              if (e.target === e.currentTarget) close();
            }}
          >
            <div
              className="cp-panel"
              role="dialog"
              aria-modal="true"
              aria-label={openLabel}
              tabIndex={-1}
            >
              <div className="cp-input-row">
                <Icon name="search" size={18} className="cp-input-icon" />
                <input
                  ref={inputRef}
                  className="cp-input"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setActive(0);
                  }}
                  placeholder={placeholder}
                  aria-label={placeholder}
                  role="combobox"
                  aria-expanded={count > 0}
                  aria-controls={count ? "cp-list" : undefined}
                  aria-activedescendant={activeId}
                  aria-autocomplete="list"
                  autoComplete="off"
                  spellCheck={false}
                />
                <button
                  type="button"
                  className="cp-close"
                  aria-label={hintClose}
                  onClick={close}
                >
                  <Icon name="close" size={16} />
                </button>
              </div>

              {count === 0 ? (
                <div className="cp-empty" role="status">{emptyText}</div>
              ) : (
                <ul
                  id="cp-list"
                  className="cp-list"
                  role="listbox"
                  aria-label={openLabel}
                  ref={listRef}
                >
                  {filtered.map((row, i) => {
                    const showSection =
                      i === 0 || filtered[i - 1].section !== row.section;
                    const optCls = `cp-opt${i === active ? " is-active" : ""}`;
                    return (
                      <li key={row.href} role="presentation">
                        {showSection && (
                          <div className="cp-section" role="presentation">
                            {row.section}
                          </div>
                        )}
                        <div
                          id={`cp-opt-${i}`}
                          data-idx={i}
                          role="option"
                          aria-selected={i === active}
                          className={optCls}
                          onMouseEnter={() => setActive(i)}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => go(row)}
                        >
                          <span className="cp-opt__label">{row.label}</span>
                          {row.hint && (
                            <span className="cp-opt__hint">{row.hint}</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="cp-footer" aria-hidden="true">
                <span>
                  <kbd>↑</kbd>
                  <kbd>↓</kbd> {hintNavigate}
                </span>
                <span>
                  <kbd>↵</kbd> {hintOpen}
                </span>
                <span>
                  <kbd>Esc</kbd> {hintClose}
                </span>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
