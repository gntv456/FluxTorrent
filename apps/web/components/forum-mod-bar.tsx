"use client";

import { useState } from "react";
import type { BoardBrief } from "@fluxtorrent/domain-types";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { useConfirm, AskDialog } from "@/components/ui/use-confirm";

/** 版块页「版主模式」批量工具栏。
 *
 *  对应 `POST /forums/topics/manage-batch`：一次提交一组主题的同一类改动。
 *  权限口径与单主题一致（逐个校验涉及版块的 can_mod，无权整体 403），
 *  所以这里不做"部分成功"的乐观提示——失败就整批失败并如实报错。
 *
 *  删除不在批量里（误选代价太大）：单主题删除在主题详情页的版主操作区。
 *
 *  2026-12-15 站长：「论坛板块这里好浪费空间，要主要显示帖子」。
 *  手机上九个按钮 + 一个下拉在 366px 里折成五行（≈220px），一直压在帖子
 *  上面。现在**跟着任务状态走**：没选中任何主题时只留一行（标题 · 已选数 ·
 *  「全选本页」入口），勾选了主题之后操作按钮自动全部出现——此时本来就是
 *  来干活的，占地方是应该的。桌面（md 及以上）一直全显示，与原来一样。
 *  不用额外的「展开」开关：多一个要点的按钮，不如让它在需要时自己出现。
 */

const BTN =
  "min-h-11 rounded-full border border-line bg-[var(--surface-card)] " +
  "px-3 text-xs font-bold text-sub active:scale-[0.97] " +
  "disabled:opacity-40";

const SELECT =
  "min-h-11 rounded-full border border-line bg-cloud px-3 " +
  "text-xs outline-none focus:border-sky disabled:opacity-40";

const PICKED_TAG =
  "rounded-full border border-[var(--border-strong)] " +
  "bg-[var(--surface-card)] px-2 py-0.5 text-xs " +
  "font-bold text-[var(--sky-deep)]";

/** 下拉标签带上分区名。
 *
 *  库里存在「分区与版块同名」的情况（实测有分区「资源交流」和版块「资源交流」），
 *  只显示版块名会让版主选错目标 —— 挂个分区名就区分开了。 */
function boardLabel(f: BoardBrief): string {
  return f.category_name ? `${f.name} · ${f.category_name}` : f.name;
}

export function ForumModBar({
  ids,
  pageIds,
  forums,
  onPickedAll,
  onDone,
}: {
  /** 当前选中的主题 id */
  ids: number[];
  /** 本页全部主题 id（全选用） */
  pageIds: number[];
  /** 可移动到的版块（全站，当前用户可读） */
  forums: BoardBrief[];
  onPickedAll: (ids: number[]) => void;
  onDone: () => void;
}) {
  const { dict } = useI18n();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // P2 清偿：批量挪帖确认状态机（danger）
  const ask = useConfirm();
  const empty = ids.length === 0;
  const allPicked = pageIds.length > 0 && ids.length === pageIds.length;
  /* 操作区的显示（三种状态）：
     · 桌面：壳是 contents（不产生盒子），按钮照原样平铺在外层容器里，
       布局与包装前逐像素一致；
     · 手机 + 没选中主题：hidden，整块不占位；
     · 手机 + 选中了主题：flex-wrap，并独占一整行（basis-full）从下一行
       起排，按钮在壳内自己换行。
     ⚠ 壳做盒子时不能带 w-full：外层是 flex-wrap，w-full 的项会被压到
     只剩内容宽，里面的按钮反被挤成竖排（2026-12-15 实测横向溢出 253px）。 */
  const opsShown = empty
    ? "hidden md:contents"
    : "flex flex-wrap gap-2 basis-full order-1 md:contents";

  async function run(op: Record<string, unknown>, label: string) {
    if (empty) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.post("/api/v1/forums/topics/manage-batch", {
        ids,
        ...op,
      });
      setMsg(fmt(dict.forums.modDoneTpl, { label, n: ids.length }));
      onPickedAll([]);
      onDone();
    } catch (e) {
      setMsg(
        e instanceof ApiError
          ? fmt(dict.forums.modOpFailed, { msg: e.message })
          : dict.forums.modOpRetry,
      );
    } finally {
      setBusy(false);
    }
  }

  function move(target: number) {
    if (empty) return;
    const hit = forums.find((f) => f.id === target);
    const name = hit ? boardLabel(hit) : target;
    // P2 清偿：移动版块确认（批量挪帖影响面大），window.confirm 退役
    ask.open({
      title: dict.forums.modMoveLabel,
      message: fmt(dict.forums.modMoveConfirm, {
        n: ids.length,
        name: String(name),
      }),
      tone: "danger",
      busy,
      run: () => run({ move_to_forum_id: target }, dict.forums.modMovedLabel),
    });
  }

  return (
    <div
      className={
        "mb-2 flex flex-wrap items-center gap-2 rounded-[var(--r-md)] " +
        "border border-[var(--border-strong)] bg-[var(--sky-soft)] " +
        "px-3 py-2"
      }
    >
      <span className="text-xs font-bold text-[var(--sky-deep)]">
        {dict.forums.modBarTitle}
      </span>
      <span className={PICKED_TAG}>
        {fmt(dict.forums.modPicked, { n: ids.length })}
      </span>

      {/* 操作区壳：桌面 contents（不产生盒子，布局与包装前逐像素一致）；
          手机见 opsShown 的三种状态。DOM 顺序保持原版（按钮 → 占位 →
          全选本页 → 结果提示），手机上用 order 让壳排到全选钮之后。 */}
      <span className={`items-center ${opsShown}`}>
        <span
          className="h-4 w-px bg-[var(--border-strong)]"
          aria-hidden="true"
        />

        <button
          type="button"
          className={BTN}
          disabled={busy || empty}
          onClick={() => run({ sticky: true }, dict.forums.modSticky)}
        >
          {dict.forums.modSticky}
        </button>
        <button
          type="button"
          className={BTN}
          disabled={busy || empty}
          onClick={() => run({ sticky: false }, dict.forums.modUnsticky)}
        >
          {dict.forums.modUnsticky}
        </button>
        <button
          type="button"
          className={BTN}
          disabled={busy || empty}
          onClick={() => run({ locked: true }, dict.forums.modLock)}
        >
          {dict.forums.modLock}
        </button>
        <button
          type="button"
          className={BTN}
          disabled={busy || empty}
          onClick={() => run({ locked: false }, dict.forums.modUnlock)}
        >
          {dict.forums.modUnlock}
        </button>
        <button
          type="button"
          className={BTN}
          disabled={busy || empty}
          onClick={() => run({ digest: true }, dict.forums.modDigest)}
        >
          {dict.forums.modDigest}
        </button>
        <button
          type="button"
          className={BTN}
          disabled={busy || empty}
          onClick={() => run({ digest: false }, dict.forums.modUndigest)}
        >
          {dict.forums.modUndigest}
        </button>
        <button
          type="button"
          className={BTN}
          disabled={busy || empty}
          onClick={() => run({ notice: true }, dict.forums.modNotice)}
        >
          {dict.forums.modNotice}
        </button>
        <button
          type="button"
          className={BTN}
          disabled={busy || empty}
          onClick={() => run({ notice: false }, dict.forums.modUnnotice)}
        >
          {dict.forums.modUnnotice}
        </button>

        <select
          className={SELECT}
          disabled={busy || empty}
          value=""
          onChange={(e) => {
            const t = Number(e.target.value);
            if (t) move(t);
          }}
          title={empty ? dict.forums.modPickFirst : dict.forums.modMoveTitle}
        >
          <option value="">{dict.forums.modMoveLabel}</option>
          {forums.map((f) => (
            <option key={f.id} value={f.id}>
              {boardLabel(f)}
            </option>
          ))}
        </select>

        <button
          type="button"
          className={BTN}
          disabled={busy || empty}
          onClick={() => onPickedAll([])}
        >
          {dict.forums.modClearPick}
        </button>
      </span>

      <span className="flex-1" />

      {/* 「全选本页」恒在：手机上它是进入批量操作的入口 */}
      <button
        type="button"
        className={BTN}
        disabled={pageIds.length === 0}
        onClick={() => onPickedAll(allPicked ? [] : pageIds)}
      >
        {allPicked ? dict.forums.modUnpickAll : dict.forums.modPickAll}
      </button>

      {msg && (
        <p role="status" className="order-2 w-full text-xs text-sub">
          {msg}
        </p>
      )}
      <AskDialog {...ask} />
    </div>
  );
}
