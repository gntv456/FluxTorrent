"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api-client";
import { useI18n, apiErrorMessage } from "@/i18n/client";
import { toast } from "@/components/ui/toast";

/** 回帖置顶 + 主题已解决（0542）：
 *  PostPinToggle 楼层操作行里的「置顶/取消置顶」；
 *  TopicSolvedToggle 详情头「已解决」切换（楼主或版主可见）。
 *  两键都走乐观刷新（router.refresh），失败 toast 回滚由刷新兜底。 */

const QUIET_BTN =
  "inline-flex min-h-11 items-center gap-1 rounded-full border " +
  "border-line px-2.5 text-xs text-sub transition " +
  "hover:text-[var(--tone-brand)] active:scale-[0.97] disabled:opacity-50";

/** 楼层置顶切换（楼主/版主；首楼不渲染——page 侧已过滤） */
export function PostPinToggle({
  postId,
  pinned,
  canPin,
}: {
  postId: number;
  pinned: boolean;
  canPin: boolean;
}) {
  const router = useRouter();
  const { dict } = useI18n();
  const [busy, setBusy] = useState(false);
  if (!canPin) return null;
  const d = dict.forumsPin;

  async function toggle() {
    if (busy) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/forums/posts/${postId}/pin`, {
        pinned: !pinned,
      });
      toast.success(pinned ? d.unpinned : d.pinned);
      router.refresh();
    } catch (e) {
      const rid = e instanceof ApiError ? e.requestId : undefined;
      toast.error(apiErrorMessage(dict, e), { requestId: rid });
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      title={pinned ? d.unpinTitle : d.pinTitle}
      aria-pressed={pinned}
      className={QUIET_BTN}
    >
      <span aria-hidden="true">📌</span>
      <span className="hidden sm:inline">
        {pinned ? d.unpin : d.pin}
      </span>
    </button>
  );
}

/** 主题「已解决」切换（楼主/版主；头部徽章旁的小钮） */
export function TopicSolvedToggle({
  topicId,
  solved,
}: {
  topicId: number;
  solved: boolean;
}) {
  const router = useRouter();
  const { dict } = useI18n();
  const [busy, setBusy] = useState(false);
  const d = dict.forumsPin;

  async function toggle() {
    if (busy) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/forums/topics/${topicId}/manage`, {
        solved: !solved,
      });
      toast.success(solved ? d.unsolvedDone : d.solvedDone);
      router.refresh();
    } catch (e) {
      const rid = e instanceof ApiError ? e.requestId : undefined;
      toast.error(apiErrorMessage(dict, e), { requestId: rid });
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      title={solved ? d.unsolvedTitle : d.solvedTitle}
      aria-pressed={solved}
      className={QUIET_BTN}
    >
      <span aria-hidden="true">{solved ? "🔄" : "✅"}</span>
      {solved ? d.markUnsolved : d.markSolved}
    </button>
  );
}
