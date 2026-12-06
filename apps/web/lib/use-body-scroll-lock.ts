"use client";

import { useEffect } from "react";

/** 弹层打开期间锁 body 滚动（手机版审计 2026-12-06）。
 *
 *  用计数而不是「关闭就恢复原值」：弹层可以叠开（搜索弹窗里再开确认框），
 *  先关的那一层若把 overflow 复原，外层弹窗的锁就没了。最后一层关闭才解除。
 *
 *  与仓库里其余手写滚动锁（bottom-sheet / confirm-dialog / image-lightbox /
 *  torrent-head-more / torrents-mobile-search）混用是安全的：手写那类各自
 *  记住「进入前的值」并在关闭时恢复，所以最终态由它们兜底；本 hook 在
 *  它们之后进入时记到的 prev 会是 "hidden"，只影响「两者同时开着」的
 *  中间态——那时 body 本来就该锁着。新增弹层请用本 hook，存量不动。
 *
 *  用法：useBodyScrollLock(open); */
let locks = 0;
let prev = "";

export function useBodyScrollLock(open: boolean) {
  useEffect(() => {
    if (!open) return;
    if (locks === 0) {
      prev = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    locks += 1;
    return () => {
      locks -= 1;
      if (locks === 0) document.body.style.overflow = prev;
    };
  }, [open]);
}
