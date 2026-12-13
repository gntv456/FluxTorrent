"use client";

/** 传统级联下拉菜单（2026-11-09 站长定调）：hover 展开、子级右侧飞出。
 *
 *  形态（参考经典纯 CSS 多级下拉）：
 *    - 一级条挂在顶栏 .mainmenu 上（main-menu.tsx 渲染）；
 *    - 悬停带子级的一级 → 正下方弹第一层 ul；悬停带子级的行 →
 *      右侧飞出下一层 ul，任意层级无限嵌套（树多深展多深）；
 *    - 展开由 CSS :hover/:focus-within 驱动，JS 只同步 aria 语义、
 *      点击展开态与子层方向；
 *    - 键盘 Tab 走 focus-within 同样能展开。
 *  数据还是 lib/nav-tree 的同一棵 NavNode 树；选中点亮口径不变
 *  （active 回调注入，父链按子树命中上溯）。
 */

import Link from "next/link";
import { useRef, useState } from "react";
import { subtreeActive, type NavNode } from "@/lib/nav-tree";

type Props = {
  node: NavNode;
  /** 一级面板是否右缘对齐（最后一项挂「更多」，防 1024 出屏）。
   *  只管面板自身，不决定子层方向——子层方向见 DropRow。 */
  flip?: boolean;
  active: (href: string) => boolean;
  onNavigate: (href: string) => void;
};

/**
 * 子层方向：向右弹会超出视口右缘时才向左（打 data-side="left"，CSS 认它）。
 *
 *  按真实位置判，不按「是不是最后一项」（2026-12-13）。原先 CSS 让带
 *  nd-list--flip 的面板「所有子层向左飞」，前提是「更多」是顶栏最右一项；
 *  顶栏收纳上线后宽屏下一项不收，「更多」停在屏幕中间（1280 宽下面板
 *  右缘在 664px、右边空着 616px），子层却仍向左弹。
 *  子面板隐藏时是 visibility:hidden，但绝对定位、有真实尺寸，打开前就
 *  量得到，不会闪。直接写 DOM 属性而不走 state：hover 每行都会进来，
 *  setState 会让整棵树每行重渲染一次。
 */
function decideFlySide(li: HTMLLIElement | null) {
  const sub = li?.querySelector<HTMLElement>(":scope > .nd-list");
  if (!li || !sub) return;
  // 按「假设向右弹」算，与子面板当前朝向无关：向右弹的左缘 = 本行右缘
  // （left:100% 相对 li）。⚠ 不能读 sub 自己的 left——上一次已判成向左时
  // 它停在左边，读到的永远不出屏，会在左右之间来回翻。
  const rightEdge = li.getBoundingClientRect().right + sub.offsetWidth;
  if (rightEdge > window.innerWidth) li.setAttribute("data-side", "left");
  else li.removeAttribute("data-side");
}

/** 单行：叶子=链接直达；带子级=悬停右飞。空 href（分组名）只展开。 */
function DropRow({ node, active, onNavigate }: Props) {
  const hasKids = node.children.length > 0;
  const lit =
    active(node.href) || (hasKids && subtreeActive(node.children, active));
  const [open, setOpen] = useState(false);
  const liRef = useRef<HTMLLIElement>(null);
  const inner = (
    <>
      <span className="nd-label">{node.label}</span>
      {hasKids && <span className="nd-caret" aria-hidden>›</span>}
    </>
  );
  const cls =
    "nd-row" + (lit ? " is-lit" : "") + (hasKids ? "" : " nd-leaf");
  return (
    <li
      ref={liRef}
      className={hasKids ? "nd-has" : undefined}
      data-open={open ? "true" : undefined}
      onPointerEnter={() => {
        if (!hasKids) return;
        decideFlySide(liRef.current);
        setOpen(true);
      }}
      onPointerLeave={() => setOpen(false)}
      onFocusCapture={() => {
        if (!hasKids) return;
        decideFlySide(liRef.current);
        setOpen(true);
      }}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      {hasKids || !node.href ? (
        <button
          type="button"
          className={cls}
          aria-haspopup={hasKids || undefined}
          aria-expanded={hasKids ? open : undefined}
          // 空 href 且无子级时仅作分组标题，点击无动作
          onClick={hasKids ? () => setOpen((o) => !o) : undefined}
        >
          {inner}
        </button>
      ) : (
        <Link
          href={node.href}
          prefetch={false}
          className={cls}
          aria-current={lit ? "page" : undefined}
          data-active={lit ? "true" : undefined}
          onClick={() => onNavigate(node.href)}
        >
          {inner}
        </Link>
      )}
      {hasKids && (
        <NavDropList
          node={node}
          active={active}
          onNavigate={onNavigate}
        />
      )}
    </li>
  );
}

/** 一层 ul：一级层正下弹，子层右侧飞（放不下向左）。叶子面板自带内滚动。 */
export function NavDropList({
  node,
  active,
  onNavigate,
  flip,
}: Props) {
  const leafOnly = node.children.every((c) => c.children.length === 0);
  return (
    <ul
      className={
        "nd-list" +
        (flip ? " nd-list--flip" : "") +
        (leafOnly ? " nd-list--scroll" : "")
      }
    >
      {node.children.map((c) => (
        <DropRow
          key={c.id}
          node={c}
          active={active}
          onNavigate={onNavigate}
        />
      ))}
    </ul>
  );
}
