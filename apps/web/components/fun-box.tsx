"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import { useConfirm, AskDialog } from "@/components/ui/use-confirm";
import { FunHistory } from "./fun-box-history";
import { FunPublishForm } from "./fun-box-publish";
import { FunEditForm, type FunEditState } from "./fun-box-edit";

export interface FunItem {
  id: number;
  username: string | null;
  title: string;
  body: string | null;
  image_url?: string | null;
  status: string;
  added: string;
  fun_votes: number | null;
  dull_votes: number | null;
  my_vote: string | null;
  /** 编辑/删除 = mine || can_moderate，禁止/恢复 = 仅 can_moderate。 */
  mine?: boolean;
  can_moderate?: boolean;
}

/** 趣味盒：当前条目、历史、投票、发布与按行授权的管理操作。 */
export function FunBox({ embedded = false }: { embedded?: boolean }) {
  const { dict, locale } = useI18n();
  const t = dict.funbox;
  const [items, setItems] = useState<FunItem[] | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [pTitle, setPTitle] = useState("");
  const [pBody, setPBody] = useState("");
  const [pImage, setPImage] = useState("");
  const [editing, setEditing] = useState<FunEditState | null>(null);
  const [msg, flash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const ask = useConfirm();

  useEffect(() => {
    if (!msg) return;
    const timer = setTimeout(() => flash(null), 2500);
    return () => clearTimeout(timer);
  }, [msg]);

  // 写入与读回共用一把锁；读回失败只能重试 GET，避免重复投票或提交。
  type Write = () => Promise<void>;
  const run = useCallback(async (write?: Write, inDialog = false) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    flash(null);
    try {
      if (write) await write();
      setFailed(false);
      try {
        setItems(await api.get<FunItem[]>("/api/v1/fun/items"));
      } catch {
        setItems(null);
        setFailed(true);
      }
    } catch (e) {
      const reason = e instanceof ApiError
        ? e.message : dict.common.networkError;
      if (inDialog) throw new Error(reason);
      setError(reason);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, [dict.common.networkError]);
  useEffect(() => { void run(); }, [run]);

  const current = items?.[0]; // 最新一条为当前展示
  async function vote(funId: number, vote: "fun" | "dull") {
    await run(async () => {
      await api.post("/api/v1/fun/items/vote", { fun_id: funId, vote });
      flash(vote === "fun" ? t.votedFun : t.votedDull);
    });
  }
  async function publish() {
    if (!pTitle.trim()) return;
    await run(async () => {
      await api.post("/api/v1/fun/items", {
        title: pTitle,
        body: pBody,
        image_url: pImage,
      });
      setPTitle("");
      setPBody("");
      setPImage("");
      setPublishing(false);
      flash(t.published);
    });
  }
  async function saveEdit() {
    if (!editing || !editing.title.trim()) return;
    await run(async () => {
      await api.put(`/api/v1/fun/items/${editing.id}`, {
        title: editing.title,
        body: editing.body,
        image_url: editing.image_url,
      });
      setEditing(null);
      flash(t.updated);
    });
  }
  function remove(id: number) {
    ask.open({
      title: t.confirmDelete,
      tone: "danger",
      run: () => run(async () => {
        await api.del(`/api/v1/fun/items/${id}`);
        flash(t.deleted);
      }, true),
    });
  }
  async function setStatus(id: number, status: "banned" | "normal") {
    await run(async () => {
      await api.put(`/api/v1/fun/items/${id}/status`, { status });
      flash(status === "banned" ? t.banned : t.restored);
    });
  }

  return (
    <section
      className={
        embedded ? "brand-panel funbox" : "brand-panel funbox funbox--page"
      }
    >
      <header className="brand-panel__head">
        <h2>
          <span aria-hidden="true">🎲</span> {t.title}
        </h2>
        <button
          type="button"
          className="brand-button"
          aria-expanded={publishing}
          disabled={busy}
          onClick={() => setPublishing((v) => !v)}
        >
          {publishing ? t.closePublish : t.publish}
        </button>
      </header>

      {msg && <p role="status" className="funbox__msg">{msg}</p>}
      {error && (
        <p role="alert" className="p-3 text-sm text-[var(--danger-text)]">
          {error}
        </p>
      )}
      {failed ? (
        <p role="alert" className="funbox__empty">
          {dict.common.loadFailed}{" "}
          <button type="button" className="min-h-11 px-2 text-link underline"
            disabled={busy} onClick={() => void run()}>
            {dict.common.retry}
          </button>
        </p>
      ) : items === null && (
        <p role="status" className="funbox__empty">{dict.common.loading}</p>
      )}
      {publishing && (
        <FunPublishForm
          busy={busy}
          pTitle={pTitle}
          setPTitle={setPTitle}
          pBody={pBody}
          setPBody={setPBody}
          pImage={pImage}
          setPImage={setPImage}
          publish={publish}
        />
      )}

      {!current && items !== null && <p className="funbox__empty">{t.empty}</p>}
      {current && (
        <article className="funbox__current wrap-anywhere">
          {editing?.id === current.id ? (
            <FunEditForm
              editing={editing}
              setEditing={setEditing}
              saveEdit={saveEdit}
              busy={busy}
            />
          ) : (
            <>
              <h3>{current.title}</h3>
              {current.body && <p>{current.body}</p>}
              {current.image_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={current.image_url}
                  src={current.image_url}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="funbox__image"
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                />
              )}
              <footer className="funbox__footer">
                <span className="funbox__author">
                  {current.username ?? "—"} ·{" "}
                  {new Date(current.added).toLocaleDateString(
                    dateLocale(locale),
                  )}
                </span>
                <div className="funbox__votes">
                  {current.my_vote ? (
                    <span className="funbox__voted">
                      😂 {current.fun_votes ?? 0} · 😑 {current.dull_votes ?? 0}
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="funbox__vote funbox__vote--fun"
                        disabled={busy}
                        onClick={() => vote(current.id, "fun")}
                      >
                        😂 {t.voteFun} ({current.fun_votes ?? 0})
                      </button>
                      <button
                        type="button"
                        className="funbox__vote funbox__vote--dull"
                        disabled={busy}
                        onClick={() => vote(current.id, "dull")}
                      >
                        😑 {t.voteDull} ({current.dull_votes ?? 0})
                      </button>
                    </>
                  )}
                </div>
                <div className="funbox__acts">
                  {(current.mine || current.can_moderate) && (
                    <button
                      type="button"
                      className="cmgmt-act"
                      disabled={busy}
                      onClick={() =>
                        setEditing({
                          id: current.id,
                          title: current.title,
                          body: current.body ?? "",
                          image_url: current.image_url ?? "",
                        })
                      }
                    >
                      {t.edit}
                    </button>
                  )}
                  {current.can_moderate && current.status !== "banned" && (
                    <button
                      type="button"
                      className="cmgmt-act cmgmt-act--danger"
                      disabled={busy}
                      onClick={() => setStatus(current.id, "banned")}
                    >
                      {t.ban}
                    </button>
                  )}
                  {(current.mine || current.can_moderate) && (
                    <button
                      type="button"
                      className="cmgmt-act cmgmt-act--danger"
                      disabled={busy}
                      onClick={() => remove(current.id)}
                    >
                      {t.delete}
                    </button>
                  )}
                </div>
              </footer>
            </>
          )}
        </article>
      )}

      <FunHistory
        busy={busy}
        history={items?.slice(1) ?? []}
        showMore={showMore}
        setShowMore={setShowMore}
        setStatus={setStatus}
        remove={remove}
      />
      <AskDialog {...ask} />
    </section>
  );
}
