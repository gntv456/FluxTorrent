"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** 浮层离场动画：open 变 false 后不立刻卸载，先挂「关闭中」标记等动画播完。
 *
 *  背景：仓库里的浮层多是 `{open ? <节点/> : null}` 条件渲染——节点在关闭
 *  那一帧就被移除，CSS 写不了离场（动效检查报「弹层关闭时直接消失」）。
 *  本 hook 把「是否渲染」与「是否打开」拆成两个状态：
 *    - mounted：节点还在 DOM 里
 *    - closing：open 已是 false，但离场动画还没播完
 *
 *  用法：
 *    const { mounted, closing, onExit } = usePresence(open, 240);
 *    return mounted ? <div data-closing={closing || undefined}
 *      onAnimationEnd={onExit}>…</div> : null;
 *  CSS：[data-closing] 写离场关键帧；正常打开时照常播入场。
 *
 *  时序上必须处理的三件事（漏一个就会「关不掉」或「开着开着消失」）：
 *  1. 关闭后立刻重开：取消等待中的卸载定时器；
 *  2. prefers-reduced-motion：动画时长被全局归零，animationend 可能不触发，
 *     所以固定保留超时兜底卸载，绝不依赖 animationend；
 *  3. 卸载只认「关闭中」那一次：onExit 提前卸载后 effect 会重跑，不能把
 *     节点重新挂回去（首版就栽在这里，测试「提前卸载」用例抓出来的）。
 *
 *  超时取 240ms 的依据：离场动画 --motion-fast 120ms，加上点击到动画开始的
 *  React 提交延迟（无头 Chrome 实测约 30ms）共约 150ms。兜底必须明显晚于
 *  它——首版取 160ms 时两者只差 10ms，慢设备上兜底会先砍节点、截断离场。 */
export function usePresence(open: boolean, timeoutMs = 240) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  // 关闭流程「已经在进行」的标记：跨 effect 重跑保持，不靠闭包里的旧状态
  const closingRef = useRef(false);
  const timer = useRef<number | null>(null);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const unmount = useCallback(() => {
    stopTimer();
    closingRef.current = false;
    setMounted(false);
    setClosing(false);
  }, [stopTimer]);

  useEffect(() => {
    if (open) {
      // 打开 / 重开：节点必须在，且不在关闭中
      stopTimer();
      closingRef.current = false;
      setMounted(true);
      setClosing(false);
      return;
    }
    if (!mounted || closingRef.current) return;
    // 关闭：进入关闭中，超时后卸载（兜底）
    closingRef.current = true;
    setClosing(true);
    timer.current = window.setTimeout(unmount, timeoutMs);
    return stopTimer;
  }, [open, mounted, timeoutMs, stopTimer, unmount]);

  useEffect(() => stopTimer, [stopTimer]); // 组件卸载时清定时器

  // 动画先播完就提前卸载（超时仍作兜底）
  const onExit = useCallback(
    (e: { target: EventTarget | null; currentTarget: EventTarget | null }) => {
      if (e.target !== e.currentTarget) return; // 忽略子元素冒泡上来的 animationend
      if (closingRef.current) unmount();
    },
    [unmount],
  );

  return { mounted, closing, onExit };
}
