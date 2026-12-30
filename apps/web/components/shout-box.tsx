"use client";

import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { isStaffClass } from "@/lib/domain/user-class";
import { useConfirm, AskDialog } from "@/components/ui/use-confirm";
import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import { Icon } from "@/components/icons";
import { ShoutEmojiBar } from "@/components/shout-emoji";
import { ShoutCommands, type BotCommand } from "@/components/shout-commands";
import { useBotReplies } from "@/components/shout-bot";
import { ShoutRow, ShoutBotRow } from "@/components/shout-row";
import { useShoutFeed } from "@/components/shout-feed";

/** 手机抽屉和桌面共用。隐藏实例暂停轮询，消息按最新在前。 */
export function ShoutBox({ active = true }: { active?: boolean } = {}) {
  const { dict, locale } = useI18n();
  const t = dict.shoutbox;
  const tb = dict.shoutbot;
  const { items, failed, countdown, load, refreshAfterWrite } =
    useShoutFeed(active);
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  function insertEmoji(emoji: string) {
    const el = field.current;
    if (!el) return;
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? start;
    const next = text.slice(0, start) + emoji + text.slice(end);
    el.focus();
    if (next.length > el.maxLength) return;
    setText(next);
    const caret = start + emoji.length;
    requestAnimationFrame(() => el.setSelectionRange(caret, caret));
  }
  const [msg, setMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bot = useBotReplies();
  // 逐条删除按等级/本人时限判断；整板清空由管理员单独授权 fun.manage。
  const [meClass, setMeClass] = useState<number | null>(null);
  const [meId, setMeId] = useState<number | null>(null);
  const [canClear, setCanClear] = useState(false);
  const [commands, setCommands] = useState<BotCommand[]>([]);
  const ask = useConfirm();
  useEffect(() => {
    if (!active) return;
    let live = true;
    api
      .get<{ id?: number; class_id?: number }>("/api/v1/me")
      .then((m) => {
        if (!live) return;
        setMeClass(m.class_id ?? null);
        setMeId(m.id ?? null);
      })
      .catch(() => {});
    api
      .get<{ perms: string[] }>("/api/v1/me/perms")
      .then((r) => { if (live) setCanClear(r.perms.includes("fun.manage")); })
      .catch(() => { if (live) setCanClear(false); });
    api
      .get<{ commands: BotCommand[] }>("/api/v1/shoutbox/bot")
      .then((r) => { if (live) setCommands(r.commands ?? []); })
      .catch(() => {});
    return () => { live = false; };
  }, [active]);
  // 发言冷却（后端 rate_window 10s 同拍）：发送成功即起倒计时，
  // 归零前发送钮禁用——把 429 变成可见的「等 N 秒」，不再靠报错体感
  const COOLDOWN_SECS = 10;
  const [cooldown, setCooldown] = useState(0);

  // 发言冷却递减（独立于刷新轮询；active=false 的隐藏实例同样在跑——
  // 冷却是「距上次发言」的全局约束，与面板可见性无关）
  useEffect(() => {
    if (cooldown <= 0) return;
    const h = setTimeout(() => setCooldown((n) => n - 1), 1000);
    return () => clearTimeout(h);
  }, [cooldown]);

  const botHint = commands.length ? tb.commandsHint : "";

  async function send(rawArg?: string) {
    const raw = (rawArg ?? text).trim();
    if (!raw || busy) return;
    setNotice(null);
    if (cooldown > 0) {
      setMsg(t.cooldown.replace("{n}", String(cooldown)));
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      await api.post("/api/v1/shoutbox", { message: raw });
      // 只清掉本次提交的草稿。快捷命令和请求途中输入的下一条都应保留。
      if (rawArg === undefined) {
        setText((draft) => draft === text ? "" : draft);
      }
      setCooldown(COOLDOWN_SECS);
      refreshAfterWrite();
      // /命令：额外触发机器人回话，展示在本会话聊天流。
      // /me 动作（带参数）不是机器人命令，跳过。
      if (raw.startsWith("/") && !raw.startsWith("/me ")) {
        try {
          await bot.exec(raw);
        } catch (e) {
          setMsg(bot.isApiErr(e) ? e.message : tb.replyFailed);
        }
      }
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : dict.common.networkError);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number | "all") {
    setBusy(true);
    setMsg(null);
    setNotice(null);
    try {
      if (id === "all") {
        const r = await api.post<{ cleared: number }>(
          "/api/v1/shoutbox/clear",
        );
        setNotice(t.clearDone.replace("{n}", String(r.cleared)));
        bot.reset();
      } else {
        await api.post("/api/v1/shoutbox/delete", { id });
        setNotice(t.deleted);
      }
      refreshAfterWrite(id);
    } catch (e) {
      // 让确认框保持打开，原地展示失败原因并可重试。
      throw e instanceof ApiError ? e : new Error(dict.common.networkError);
    } finally {
      setBusy(false);
    }
  }

  const timeStr = (iso: string) =>
    new Date(iso).toLocaleTimeString(dateLocale(locale), {
      hour: "2-digit",
      minute: "2-digit",
    });

  const staff = isStaffClass(meClass ?? undefined);

  return (
    <section className="brand-panel shoutbox">
      <header className="brand-panel__head">
        <h2>
          <Icon
            name="messages"
            size={16}
            className="mr-1 inline align-[-3px] text-[var(--sky-text)]"
          />{" "}
          {t.title}
        </h2>
        <small className="flex items-center gap-2">
          {t.refreshIn
            ? t.refreshIn.replace("{n}", String(countdown))
            : t.note}
          {canClear && (
            <button
              type="button"
              className={
                "min-h-11 min-w-11 text-xs text-[var(--danger-text)] " +
                "underline disabled:opacity-50"
              }
              disabled={busy || (items ?? []).length === 0}
              onClick={() =>
                ask.open({
                  tone: "danger",
                  title: t.clearAsk,
                  confirmLabel: t.clear,
                  run: () => remove("all"),
                })
              }
            >
              {t.clear}
            </button>
          )}
        </small>
      </header>
      <AskDialog {...ask} />
      {failed && (
        <p className="shoutbox__msg" role="status">
          {dict.common.loadFailed}{" "}
          <button
            type="button"
            className="min-h-11 px-2 underline"
            onClick={() => void load()}
          >
            {dict.common.retry}
          </button>
        </p>
      )}
      <ul className="shoutbox__list">
        {/* 2026-12-09 排序改为「最新在上」（站长口径）：接口本身就按
            id DESC 返回（新→旧），此前这里再 reverse 一次成了旧→新。
            机器人回话只在「本会话」产生、恒为最新，所以放在列表最前；
            旧序里它追加在末尾才是「最新位」，反转后不能跟着留在末尾。 */}
        {bot.replies
          .slice()
          .reverse()
          .map((r) => (
            <ShoutBotRow
              key={`bot-${r.key}`}
              r={r}
              botName={tb.botName}
              timeStr={timeStr}
            />
          ))}
        {(items ?? []).map((s) => (
          <ShoutRow
            key={s.id}
            s={s}
            meId={meId}
            staff={staff}
            busy={busy}
            onDel={(id) => ask.open({
              tone: "danger",
              title: t.delConfirm,
              message: `${s.username ?? "?"}: ${s.message}`,
              run: () => remove(id),
            })}
            timeStr={timeStr}
          />
        ))}
        {!failed && !items?.length && bot.replies.length === 0 && (
          <li className="shoutbox__empty">
            {items === null ? dict.common.loading : t.empty}
          </li>
        )}
      </ul>
      {notice && (
        <p role="status" className="px-3 pb-2 text-sm text-sub">{notice}</p>
      )}
      {msg && <p role="status" className="shoutbox__msg">{msg}</p>}
      <form
        className="shoutbox__form"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {/* 2026-11-16：命令候选收编为「/」弹出钮（原按钮墙常驻占版面），
            与表情钮并排在输入行左端 */}
        {commands.length > 0 && (
          <ShoutCommands
            commands={commands}
            busy={busy || cooldown > 0}
            onRun={(cmd) => void send(cmd)}
            onFill={(cmd) => {
              setText((draft) =>
                draft.startsWith(cmd) ? draft : `${cmd}${draft}`,
              );
              field.current?.focus();
            }}
          />
        )}
        <ShoutEmojiBar onPick={insertEmoji} />
        <input
          ref={field}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={300}
          placeholder={botHint || t.mePlaceholder}
          aria-label={t.title}
        />
        <button
          type="submit"
          className="brand-button"
          disabled={busy || cooldown > 0 || !text.trim()}
          title={cooldownHint(cooldown, t.cooldown)}
        >
          {cooldown > 0
            ? t.cooldownShort.replace("{n}", String(cooldown))
            : t.send}
        </button>
      </form>
    </section>
  );
}

/** 冷却中发送钮的悬浮提示（抽函数守行宽） */
function cooldownHint(secs: number, tpl: string) {
  return secs > 0 ? tpl.replace("{n}", String(secs)) : undefined;
}
