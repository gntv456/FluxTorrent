import type { ReactNode } from "react";

/** 页面头原语（S2 模板化 · 2026-10-16）
 *
 *  统一各页面手写的 `.pghd` 三层结构
 *  （眉标 eyebrow + 主标题 h1 + 副标题 / 右侧槽）。调用方只提供内容，
 *  结构与排版由原语决定，新增页面不再逐页复制这段 JSX。
 *  副标题与 h1 同列堆叠（样图 § pg-head：`.desc` 在 `<h1>` 之下）——
 *  2026-10-18 收口：此前它是 flex 的第三栏，画在标题右侧，35 个页头一起
 *  与样图错位。games/fun、games/odds（裸 Link 右槽）结构特殊，暂留原样。
 *
 *  样式见 app/styles/ui.css「页面模板：PageHeader」段（.pghd /
 *  .pg-eyebrow / .sub / .aside，2026-10-16 自 layout.css 迁入，类名不变）。
 *
 *  纯展示组件（无 hook），刻意不加 "use client"：RSC 与 Client 组件里都能
 *  直接用（同 Badge / Icon 口径）。
 *
 *  用法：
 *    <PageHeader eyebrow="Bank" title={dict.bank.title}
 *      sub={dict.bank.subtitle} />
 *    <PageHeader eyebrow="Medals" title={dict.medals.title}
 *      aside={<span className="pill">…</span>} />
 */
export function PageHeader({
  eyebrow,
  title,
  sub,
  aside,
}: {
  /** 眉标或路径；末段与标题相同时只展示上级 */
  eyebrow?: string;
  /** 主标题：渲染为页面唯一 h1 */
  title: ReactNode;
  /** 副标题：弱化小字，可省 */
  sub?: ReactNode;
  /** 右侧槽：药丸 / 操作链接等，可省 */
  aside?: ReactNode;
}) {
  const parts = eyebrow?.trim().split(" / ");
  if (parts && typeof title === "string" && parts.at(-1) === title.trim()) {
    parts.pop();
  }
  const context = parts?.join(" / ");
  return (
    <div className="pghd">
      <div>
        {context ? <div className="pg-eyebrow">{context}</div> : null}
        <h1 className="font-display text-2xl">{title}</h1>
        {sub ? <span className="sub">{sub}</span> : null}
      </div>
      {aside ? <div className="aside">{aside}</div> : null}
    </div>
  );
}
