/** 管理组私信视图状态组（IA v2.2 从 staff-box.tsx 拆出守 300 行门禁）：
 *  站内 staff→staff 短讯列表 / 展开态 / 回复态 / 发信动作。
 *  自带加载：只在 pm 视图挂载时才拉 /messages/staff（此前四个视图都拉）。 */
import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { MessageRow } from "@/components/staff-box-shared";

export function useStaffPm(netErr: string, loadFail: string) {
  const [rows, setRows] = useState<MessageRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [replyTo, setReplyTo] = useState<MessageRow | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  function load() {
    api
      .get<MessageRow[]>("/api/v1/messages/staff")
      .then((r) => { setRows(r); setErr(null); })
      .catch((e) =>
        setErr(e instanceof ApiError ? e.message : loadFail),
      );
  }

  async function sendReply(sentOk: string) {
    if (!replyTo || !replyBody.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.post("/api/v1/messages", {
        to: replyTo.counterpart ?? "root",
        subject: /^re:/i.test(replyTo.subject)
          ? replyTo.subject
          : `Re: ${replyTo.subject}`,
        body: replyBody.trim(),
      });
      setReplyTo(null);
      setReplyBody("");
      setMsg(sentOk);
      load();
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : netErr);
    } finally {
      setBusy(false);
    }
  }

  return {
    rows, err, load, msg, busy,
    openId, setOpenId,
    replyTo, setReplyTo,
    replyBody, setReplyBody,
    sendReply,
  };
}
