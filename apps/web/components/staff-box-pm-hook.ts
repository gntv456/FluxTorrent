/** 管理组私信视图状态组（IA v2.2 从 staff-box.tsx 拆出守 300 行门禁）：
 *  站内 staff→staff 短讯列表 / 展开态 / 回复态 / 发信动作。
 *  自带加载：只在 pm 视图挂载时才拉 /messages/staff。
 *
 *  IA v2.4（2026-12-23 站长反馈「有没有回复也不知道」）：列表改按**会话**
 *  聚合（`?view=threads`）——一行 = 我与某位成员的往来，带未读数与
 *  `needs_reply`；展开才拉该会话的消息（`?with=uid`）。回复带
 *  `reply_to`（此前不传，后端无从知道这是回复）。 */
import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { PmThread, PmThreadMsg } from "@/components/staff-box-shared";

/** 回复目标 = 被回复的那条消息 + 会话对方（接收人按对方算，不按消息的 receiver） */
type ReplyTarget = PmThreadMsg & {
  other_id: number;
  other_name: string | null;
};

export function useStaffPm(netErr: string, loadFail: string) {
  const [threads, setThreads] = useState<PmThread[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  /** 展开中的会话（对方 uid）→ 该会话的消息（null = 还在拉） */
  const [openWith, setOpenWith] = useState<number | null>(null);
  const [msgs, setMsgs] = useState<PmThreadMsg[] | null>(null);
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  function load() {
    api
      .get<PmThread[]>("/api/v1/messages/staff?view=threads")
      .then((r) => { setThreads(r); setErr(null); })
      .catch((e) =>
        setErr(e instanceof ApiError ? e.message : loadFail),
      );
  }

  /** 展开/收起一个会话；首次展开拉该会话的消息，并把对方发来的未读标已读 */
  function toggle(uid: number) {
    if (openWith === uid) { setOpenWith(null); setReplyTo(null); return; }
    setOpenWith(uid);
    setMsgs(null);
    setReplyTo(null);
    api
      .get<PmThreadMsg[]>(`/api/v1/messages/staff?with=${uid}`)
      .then((r) => {
        setMsgs(r);
        // 对方发来、我还没读的 → 标已读；会话列表的未读数同步清零
        const unreadIds = r
          .filter((m) => !m.from_me && (m.unread ?? !m.read_at))
          .map((m) => m.id);
        if (unreadIds.length > 0) {
          api
            .post("/api/v1/messages/markread", { ids: unreadIds })
            .catch(() => {});
          setThreads((prev) =>
            prev
              ? prev.map((t) =>
                  t.other_id === uid ? { ...t, unread: 0 } : t,
                )
              : prev,
          );
        }
      })
      .catch(() => setMsgs([]));
  }

  /** 对某条消息回复：`otherId` 是会话对方的 uid（别用消息的 sender_name
   *  ——对着自己发的那条点回复时会变成发给自己） */
  function startReply(
    otherId: number,
    otherName: string | null,
    m: PmThreadMsg,
  ) {
    setReplyTo({ ...m, other_id: otherId, other_name: otherName });
  }

  async function sendReply(sentOk: string) {
    if (!replyTo || !replyBody.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.post("/api/v1/messages", {
        to: replyTo.other_name ?? "",
        subject: /^re:/i.test(replyTo.subject)
          ? replyTo.subject
          : `Re: ${replyTo.subject}`,
        body: replyBody.trim(),
        // 告诉后端这是对哪条的回复：拼 Re:/引用原文 + 可追溯
        reply_to: replyTo.id,
      });
      setReplyTo(null);
      setReplyBody("");
      setMsg(sentOk);
      load();
      // 展开中的会话同步刷出刚发的那条
      if (openWith !== null) {
        api
          .get<PmThreadMsg[]>(`/api/v1/messages/staff?with=${openWith}`)
          .then(setMsgs)
          .catch(() => {});
      }
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : netErr);
    } finally {
      setBusy(false);
    }
  }

  return {
    threads, err, load, msg, busy,
    openWith, msgs, toggle,
    replyTo, startReply, cancelReply: () => setReplyTo(null),
    replyBody, setReplyBody,
    sendReply,
  };
}
