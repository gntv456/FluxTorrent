"use client";

import { useEffect, useRef, useState } from "react";
import { MarkdownRenderer } from "@/components/forum-markdown";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { VideoInsertRow } from "@/components/forum-video-insert";
import { TorrentInsertRow } from "@/components/forum-torrent-insert";
import { appendVideoBlock } from "@/lib/forum-video";
import { Modal } from "@/components/modal";
import { EditorToolbar } from "@/components/editor-toolbar";
import { TagPicker } from "@/components/forum-tag-picker";
/** 论坛发主题组件群（从 forum-composer.tsx 按域拆出）：
 *  发帖选标签 TagPicker + 发主题 TopicComposer（悬赏/投票/抽奖三型，
 *  0124/0125/0126）。视频插入行在 forum-video-insert.tsx；回帖/管理操作
 *  见 forum-post-actions.tsx。 */

/** 可发帖版块精简项（GET /forums 过滤 can_create 后再用分区分组） */
type CreatableBoard = {
  id: number;
  name: string;
  can_create?: boolean;
  category_id?: number | null;
  category_name?: string | null;
};

/** 版块按分区 optgroup：有分区名的进组，其余落「未分组」；
 *  分组按出现顺序稳定（/forums 本身按 sort 返回）。 */
function boardGroups(boards: CreatableBoard[], ungrouped: string) {
  const groups: { key: string; name: string; items: CreatableBoard[] }[] = [];
  const byKey = new Map<string, (typeof groups)[number]>();
  for (const b of boards) {
    const key = b.category_id != null && b.category_name
      ? `cat-${b.category_id}` : "cat-none";
    let g = byKey.get(key);
    if (!g) {
      g = { key, name: b.category_name ?? ungrouped, items: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    g.items.push(b);
  }
  return groups;
}

/** 发主题弹窗：forumId 传=版块页入口（锁定版块）；不传=全局入口
 *  （弹窗内先选版块）。对接 POST /forums/topics */

const INP =
  "min-h-[44px] w-full rounded-[var(--r-sm)] border border-line bg-cloud " +
  "px-3 text-sm outline-none focus:border-sky";
const INP_SM =
  "min-h-11 rounded-[var(--r-sm)] border border-line bg-cloud " +
  "px-3 text-sm outline-none focus:border-sky";
const BTN_GHOST =
  "self-start rounded-full border border-line px-3 py-1 text-xs " +
  "font-bold text-sub hover:border-sky hover:text-sky";
const BTN_SUBMIT =
  "min-h-[44px] rounded-full bg-sky px-5 text-sm font-bold " +
  "text-[var(--text-on-accent)] active:scale-[0.97] disabled:opacity-50";
const INP_W =
  "min-h-[44px] rounded-[var(--r-sm)] border border-line bg-cloud " +
  "px-3 text-sm outline-none focus:border-sky";
const BTN_CANCEL =
  "min-h-11 rounded-full border border-line px-5 text-sm " +
  "text-sub active:scale-[0.97]";

export function TopicComposer({
  forumId,
  autoOpen = false,
}: {
  forumId?: number;
  /** 独立发帖页（/forums/new）：挂载即打开发帖弹窗，省掉"再点一次" */
  autoOpen?: boolean;
}) {
  const { dict } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<number | null>(forumId ?? null);
  // null 等待加载；[] 是没有可发帖版块的终态，不能反复重查。
  const [boards, setBoards] = useState<CreatableBoard[] | null | "error">(null);
  const target = forumId ?? (Array.isArray(boards) &&
    boards.some(b => b.id === picked) ? picked : null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [tags, setTags] = useState<number[]>([]);
  // 悬赏（0124）：选了金额即 bounty 类型；金额空 = 普通帖
  const [bounty, setBounty] = useState("");
  // 投票（0125）：填了 ≥2 个选项即 poll 类型
  const [pollOpts, setPollOpts] = useState(["", ""]);
  // 抽奖（0126）：填了名额+奖金即 lottery 类型
  const [lotWinners, setLotWinners] = useState("");
  const [lotPrize, setLotPrize] = useState("");
  const [lotTicket, setLotTicket] = useState("0");
  const [lotHours, setLotHours] = useState("24");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 编辑器 tab（图1 口径）：write 正文 / live 实时预览 / done 静态预览
  const [tab, setTab] = useState<"write" | "live" | "done">("write");

  // 独立发帖页：挂载即打开（/forum/new 的 CTA 直达意图）
  useEffect(() => {
    if (autoOpen) setOpen(true);
  }, [autoOpen]);

  // 全局入口：首次打开弹窗时拉一次可发帖版块（/forums 已带 can_create）
  useEffect(() => {
    if (forumId != null || !open || boards !== null) return;
    let alive = true;
    api.get<{ forums: CreatableBoard[] }>("/api/v1/forums")
      .then((r) => {
        if (alive) setBoards((r?.forums ?? []).filter((f) => f.can_create));
      })
      .catch(() => { if (alive) setBoards("error"); });
    return () => { alive = false; };
  }, [open, forumId, boards]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !target || !title.trim() || !body.trim()) return;
    setBusy(true);
    setMsg(null);
    const bountyNum = Math.floor(Number(bounty));
    const opts = pollOpts.map((s) => s.trim()).filter(Boolean);
    const lw = Math.floor(Number(lotWinners));
    const lp = Math.floor(Number(lotPrize));
    const lt = Math.floor(Number(lotTicket) || 0);
    const lh = Math.floor(Number(lotHours) || 24);
    const isLottery =
      Number.isFinite(lw) && lw > 0 && Number.isFinite(lp) && lp > 0;
    try {
      const r = await api.post<{ topic_id: number }>("/api/v1/forums/topics", {
        forum_id: target,
        title: title.trim(),
        body: body.trim(),
        tags,
        ...(Number.isFinite(bountyNum) && bountyNum > 0
          ? { topic_type: "bounty", bounty_spark: bountyNum }
          : {}),
        ...(opts.length >= 2 ? { topic_type: "poll", poll_options: opts } : {}),
        ...(isLottery
          ? {
              topic_type: "lottery",
              lottery_winners: lw,
              lottery_prize: lp,
              lottery_ticket: lt,
              lottery_hours: lh,
            }
          : {}),
      });
      router.push(`/forums/topic/${r.topic_id}`);
    } catch (err) {
      // 后端校验消息（如敏感词提示「内容包含敏感词…」）比字典的通用 1002 文案更有用，优先透传
      setMsg(
        err instanceof ApiError && err.message
          ? err.message
          : dict.common.networkError,
      );
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          forumId != null
            ? "min-h-[44px] self-start rounded-full bg-[var(--accent-surface)] px-5 text-sm font-bold text-[var(--accent-on)] active:scale-[0.97]"
            : "brand-button"
        }
      >
        {dict.forums.newTopic}
      </button>
    );
  }

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={dict.forums.newTopic}
      size="lg"
    >
      {/* 两列（机窝口径）：左=标题+正文编辑器；右=发布设置（节点/标签/
          类型挂件）+提交。≤900px 单列堆叠。 */}
      <form onSubmit={submit} className="tp-comp">
        {/* ── 左列 ── */}
        <div className="tp-comp__main">
          <label className="flex flex-col gap-1">
            <span className="text-sm text-sub">{dict.forums.topicTitle}</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={120}
              className={INP}
            />
          </label>
          {/* 编辑器卡（图1 形态）：tab 行（正文/实时预览/预览）+ 字数 +
              编辑区（write）或渲染区（live/done 共用预览样式） */}
          <div className="tp-edcard">
            <div className="tp-edcard__tabs">
              {(
                [
                  ["write", dict.forums2.edWrite],
                  ["live", dict.forums2.edLive],
                  ["done", dict.forums2.edDone],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k} type="button"
                  className={"tp-edcard__tab" + (tab === k ? " is-on" : "")}
                  aria-pressed={tab === k}
                  onClick={() => setTab(k)}
                >
                  {label}
                </button>
              ))}
              <span className="tp-edcard__count num">{body.length} / 5000</span>
            </div>
            {tab === "write" ? (
              <textarea
                ref={bodyRef}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                required
                rows={12} maxLength={5000}
                placeholder={dict.forums2.edPh}
                aria-label={dict.forums2.edWrite}
                className="tp-edcard__area"
              />
            ) : (
              /* 实时/静态预览共用渲染区；空正文给占位提示 */
              <div className="tp-edcard__prev">
                {body.trim() ? (
                  <MarkdownRenderer source={body} />
                ) : (
                  <p className="tp-edcard__empty">{dict.forums2.edEmpty}</p>
                )}
              </div>
            )}
            {tab === "write" && (
              <EditorToolbar areaRef={bodyRef} onChange={(t) => setBody(t)}>
                <VideoInsertRow
                  onInsert={(t) => setBody((b) => appendVideoBlock(b, t))} />
                <TorrentInsertRow
                  onInsert={(t) => setBody((b) => appendVideoBlock(b, t))} />
              </EditorToolbar>
            )}
          </div>
        </div>

        {/* ── 右列：发布设置 ── */}
        <div className="tp-comp__side">
          <section className="side-card">
            <h2 className="side-card__title">{dict.forums2.edSettings}</h2>
            {forumId == null && (boards === "error" ? (
              <div role="alert">
                {dict.common.loadFailed}{" "}
                <button type="button" className={BTN_CANCEL}
                  onClick={() => setBoards(null)}>{dict.common.retry}</button>
              </div>
            ) : boards === null || !boards.length ? (
              <p role="status">{boards === null
                ? dict.common.loading : dict.forums2.noBoard}</p>
            ) : (
              <label className="flex flex-col gap-1">
                <span className="text-sm">{dict.forums2.pickBoard}</span>
                <select
                  value={target ?? ""}
                  onChange={(e) => setPicked(Number(e.target.value))}
                  required className={INP}
                >
                  <option value="" disabled>{dict.forums2.pickBoardPh}</option>
                  {boardGroups(boards, dict.forums.uncategorized).map((g) => (
                    <optgroup key={g.key} label={g.name}>
                      {g.items.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            ))}
            <TagPicker
              selected={tags}
              onToggle={(id) => setTags((ts) => ts.includes(id)
                ? ts.filter((x) => x !== id) : [...ts, id])}
            />
            {/* 悬赏（0124）：填金额即悬赏帖（冻结立扣）；留空=普通帖 */}
            <label className="flex flex-col gap-1">
              <span className="text-sm text-sub">
                {dict.forums.bountyLabel}</span>
              <input
                type="number"
                min={0}
                max={1000000}
            value={bounty}
            onChange={(e) => setBounty(e.target.value)}
            placeholder={dict.forums.bountyPh}
                className={INP}
              />
            </label>
            {/* 投票（0125）：≥2 个非空选项即投票帖；选项发帖后定死 */}
            <div className="flex flex-col gap-1">
              <span className="text-sm text-sub">{dict.forums.pollLabel}</span>
              <div className="flex flex-col gap-1">
                {pollOpts.map((v, i) => (
                  <input
                    key={i}
                    value={v}
                    onChange={(e) =>
                      setPollOpts((os) =>
                        os.map((x, j) => (j === i ? e.target.value : x)),
                      )
                    }
                    maxLength={60}
                    placeholder={`${dict.forums.pollOption} ${i + 1}`}
                    className={INP_SM}
                  />
                ))}
                {pollOpts.length < 10 && (
                  <button
                    type="button"
                    onClick={() => setPollOpts((os) => [...os, ""])}
                    className={BTN_GHOST}
                  >
                    + {dict.forums.pollAddOption}
                  </button>
                )}
              </div>
            </div>
            {/* 抽奖（0126）：名额+奖金即抽奖帖（池冻结）；票价 0=免费。
                aria-label：placeholder 输入后即消失，读屏也读不到字段名 */}
            <div className="flex flex-col gap-1">
              <span className="text-sm text-sub">{dict.forums.lotLabel}</span>
              <div className="flex flex-wrap gap-2">
            <input
              type="number" min={1} max={100}
              value={lotWinners}
              onChange={(e) => setLotWinners(e.target.value)}
              placeholder={dict.forums.lotWinners}
              aria-label={dict.forums.lotWinners}
              className={`${INP} w-28`}
            />
            <input
              type="number" min={1} max={100000}
              value={lotPrize}
              onChange={(e) => setLotPrize(e.target.value)}
              placeholder={dict.forums.lotPrize}
              aria-label={dict.forums.lotPrize}
              className={`${INP} w-32`}
            />
            <input
              type="number" min={0} max={10000}
              value={lotTicket}
              onChange={(e) => setLotTicket(e.target.value)}
              placeholder={dict.forums.lotTicket}
              aria-label={dict.forums.lotTicket}
              className={`${INP} w-32`}
            />
            <input
              type="number" min={1} max={720}
              value={lotHours}
              onChange={(e) => setLotHours(e.target.value)}
              placeholder={dict.forums.lotHours}
              aria-label={dict.forums.lotHours}
              className={INP_SM}
            />
          </div>
            </div>
            {msg && (
              <p role="alert" className="text-sm text-[var(--danger-text)]">{msg}</p>
            )}
            <div className="flex flex-col gap-2">
              <button type="submit" className={BTN_SUBMIT}
                disabled={busy || !target || !title.trim() || !body.trim()}>
                {busy ? dict.forums.posting : dict.forums.submitTopic}
              </button>
              <button
                type="button" onClick={() => setOpen(false)}
                className={BTN_CANCEL}
              >
                {dict.forums.cancel}
              </button>
            </div>
          </section>
        </div>
      </form>
    </Modal>
  );
}
