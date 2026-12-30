"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError } from "@/lib/api-client";
import { useI18n, apiErrorMessage } from "@/i18n/client";
import { toast } from "@/components/ui/toast";
import { Modal } from "@/components/modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TorrentInsertRow } from "@/components/forum-torrent-insert";
import { appendVideoBlock } from "@/lib/forum-video";

/** 论坛回帖与帖子级管理操作（从 forum-composer.tsx 按域拆出）：
 *  ReplyBox 回帖、TopicModActions 主题管理（版主）、PostActions 帖子编辑/删除。
 *  发新主题（含悬赏/投票/抽奖）见 forum-composer.tsx。 */

/** 主题管理操作（版主/postmanage）——置顶/锁定/移动/删主题/公告/官窑/技术贴 */
export function TopicModActions({
  topicId,
  sticky,
  locked,
  digest,
  notice,
  official,
  tech,
  forums,
}: {
  topicId: number;
  sticky: boolean;
  locked: boolean;
  digest: boolean;
  /** 公告（0396） */
  notice: boolean;
  /** 官窑 / 技术贴（0572）：版主专属 */
  official: boolean;
  tech: boolean;
  forums: { id: number; name: string }[];
}) {
  const router = useRouter();
  const { dict } = useI18n();
  const [busy, setBusy] = useState(false);
  const [moveTo, setMoveTo] = useState("");
  // W-24：删主题二次确认 window.confirm → ConfirmDialog（danger 口径）
  const [askDel, setAskDel] = useState(false);

  async function manage(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      await api.post(`/api/v1/forums/topics/${topicId}/manage`, payload);
      toast.success(dict.review.modDone);
      router.refresh();
    } catch (e) {
      toast.error(apiErrorMessage(dict, e));
    } finally {
      setBusy(false);
    }
  }

  async function del() {
    setBusy(true);
    try {
      await api.del(`/api/v1/forums/topics/${topicId}`);
      router.push("/forums");
    } catch (e) {
      setBusy(false);
      toast.error(apiErrorMessage(dict, e));
    }
  }

  const btn =
    "min-h-11 rounded-full border border-line px-3 text-xs font-bold text-sub active:scale-[0.97] disabled:opacity-50";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        className={btn}
        disabled={busy}
        onClick={() => manage({ sticky: !sticky })}
      >
        {sticky ? dict.forums.unsticky : dict.forums.sticky}
      </button>
      <button
        className={btn}
        disabled={busy}
        onClick={() => manage({ locked: !locked })}
      >
        {locked ? dict.forums.unlock : dict.forums.locked}
      </button>
      <button
        className={btn}
        disabled={busy}
        onClick={() => manage({ digest: !digest })}
      >
        {digest ? dict.forums.undigest : dict.forums.digest}
      </button>
      <button
        className={btn}
        disabled={busy}
        onClick={() => manage({ notice: !notice })}
      >
        {notice ? dict.forums.unnotice : dict.forums.notice}
      </button>
      <button
        className={btn}
        disabled={busy}
        onClick={() => manage({ official: !official })}
      >
        {official ? dict.forums.unofficial : dict.forums.markOfficial}
      </button>
      <button
        className={btn}
        disabled={busy}
        onClick={() => manage({ tech: !tech })}
      >
        {tech ? dict.forums.untech : dict.forums.markTech}
      </button>
      <select
        aria-label={dict.forums.moveTo}
        value={moveTo}
        onChange={(e) => setMoveTo(e.target.value)}
        className="min-h-11 rounded-full border border-line bg-cloud px-3 text-xs outline-none focus:border-sky"
      >
        <option value="">{dict.forums.moveTo}</option>
        {forums.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </select>
      {moveTo && (
        <button
          className={btn}
          disabled={busy}
          onClick={() => manage({ move_to_forum_id: Number(moveTo) })}
        >
          {dict.forums.confirmMove}
        </button>
      )}
      <button
        className="min-h-11 rounded-full border border-line px-3 text-xs font-bold text-[var(--danger-text)] disabled:opacity-50"
        disabled={busy}
        onClick={() => setAskDel(true)}
      >
        {dict.forums.delTopic}
      </button>
      <ConfirmDialog
        open={askDel}
        onClose={() => setAskDel(false)}
        onConfirm={() => {
          setAskDel(false);
          void del();
        }}
        tone="danger"
        title={dict.forums.delTopic}
        message={dict.forums.delTopicConfirm}
        busy={busy}
      />
    </div>
  );
}

/** 帖子操作：作者本人可编辑；版主/postmanage 可编辑+删他人帖（编辑自动 PM 通知） */
export function PostActions({
  postId,
  canMod,
  isSelf,
  initialBody,
}: {
  postId: number;
  canMod: boolean;
  isSelf: boolean;
  initialBody?: string;
}) {
  const { dict } = useI18n();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(initialBody ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // W-24：删帖二次确认 window.confirm → ConfirmDialog（danger 口径）
  const [askDel, setAskDel] = useState(false);

  if (!canMod && !isSelf) return null;

  // 降噪改版（2026-12-03）：小号静音钮（文本保留，去胶囊描边与加粗），
  // 悬停才显色——与 post-row QUIET 口径一致，不再抢正文视线。
  // 文字色 text-sub 而非 text-sub/70（2026-12-18 HIG 对比度审查）：七成透明
  // 压 94% 白卡只有 2.9:1，低于 4.5；与楼层底条的时间/等级同为次级色。
  const btn =
    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full " +
    "border border-transparent px-1.5 text-xs text-sub transition " +
    "hover:border-line hover:bg-[var(--surface-sunken)] " +
    "hover:text-[var(--tone-brand)] active:scale-[0.97] disabled:opacity-50";

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await api.put(`/api/v1/forums/posts/${postId}`, { body: body.trim() });
      setEditing(false);
      router.refresh();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : dict.common.networkError);
    } finally {
      setBusy(false);
    }
  }

  async function del() {
    setBusy(true);
    try {
      await api.del(`/api/v1/forums/posts/${postId}`);
      router.refresh();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : dict.common.networkError);
      setBusy(false);
    }
  }

  // 编辑改覆盖式弹窗（与种子编辑 TorrentManage 同口径）：
  // 不再内联展开挤动楼层布局；display:contents 让按钮融入楼层操作行
  return (
    <div className="contents">
      <button className={btn} onClick={() => setEditing(true)}>
        {dict.forums.edit}
      </button>
      {canMod && !isSelf && (
        <button
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-transparent px-1.5 text-xs text-sub transition hover:border-line hover:bg-[var(--surface-sunken)] hover:text-[var(--danger-text)] disabled:opacity-50"
          disabled={busy}
          onClick={() => setAskDel(true)}
        >
          {dict.forums.del}
        </button>
      )}
      <ConfirmDialog
        open={askDel}
        onClose={() => setAskDel(false)}
        onConfirm={() => {
          setAskDel(false);
          void del();
        }}
        tone="danger"
        title={dict.forums.del}
        message={dict.forums.delPostConfirm}
        busy={busy}
      />
      {msg && <span className="text-xs text-[var(--danger-text)]">{msg}</span>}
      <Modal
        open={editing}
        onClose={() => setEditing(false)}
        title={dict.forums.postEditTitle}
      >
        <div className="flex w-full flex-col gap-2">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={10}
            maxLength={5000}
            autoFocus
            className="min-h-[160px] rounded-[var(--r-sm)] border border-line bg-cloud px-3 py-2 text-sm outline-none focus:border-sky"
          />
          {/* 引用种子：搜索选择后插入 !torrent(id) 独立行（渲染为摘要卡） */}
          <TorrentInsertRow
            onInsert={(text) => setBody((b) => appendVideoBlock(b, text))}
          />
          {msg && (
            <p role="alert" className="text-xs text-[var(--danger-text)]">
              {msg}
            </p>
          )}
          <div className="flex gap-2">
            <button
              className="min-h-11 rounded-full bg-sky px-3 text-xs font-bold text-[var(--text-on-accent)] disabled:opacity-50"
              disabled={busy}
              onClick={save}
            >
              {dict.common.save}
            </button>
            <button className={btn} onClick={() => setEditing(false)}>
              {dict.common.cancel}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
