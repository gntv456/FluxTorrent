"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";

export function LinkApply() {
  const { dict } = useI18n();
  const t = dict.linkapply;
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const fields = [
    ["name", t.fldName, t.noteName, "text"],
    ["url", t.fldUrl, t.noteUrl, "url"],
    ["title", t.fldTitle, t.noteTitle, "text"],
    ["admin", t.fldAdmin, t.noteAdmin, "text"],
    ["email", t.fldEmail, t.noteEmail, "email"],
  ] as const;

  function clearFeedback() {
    setError(null);
    setSent(false);
  }
  async function submit(form: HTMLFormElement) {
    if (busy) return;
    const data = new FormData(form);
    const read = (key: string) => String(data.get(key) ?? "").trim();
    setBusy(true);
    clearFeedback();
    try {
      await api.post("/api/v1/links/apply", {
        name: read("name"),
        url: read("url"),
        title: read("title"),
        admin: read("admin"),
        email: read("email"),
        reason: read("reason"),
      });
      form.reset();
      setSent(true);
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : dict.common.networkError,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="linkapply brand-panel"
      onInput={clearFeedback}
      onReset={(e) => {
        clearFeedback();
        e.currentTarget.querySelector("textarea")?.setCustomValidity("");
      }}
      onSubmit={(e) => {
        e.preventDefault();
        void submit(e.currentTarget);
      }}
    >
      <p className="linkapply__note">{t.required}</p>
      <fieldset disabled={busy}>
        {fields.map(([key, label, note, type]) => (
          <div className="linkapply__field" key={key}>
            <label htmlFor={`link-${key}`}>
              {label}
              {key !== "title" && (
                <span aria-hidden className="req-star">
                  *
                </span>
              )}
            </label>
            <input
              type={type}
              id={`link-${key}`}
              name={key}
              required={key !== "title"}
              aria-describedby={`link-${key}-hint`}
              autoComplete={key === "email" ? "email" : undefined}
              pattern={
                type === "url"
                  ? "https?://.+"
                  : key !== "title" && type === "text"
                    ? ".*\\S.*"
                    : undefined
              }
            />
            <small id={`link-${key}-hint`}>{note}</small>
          </div>
        ))}
        <div className="linkapply__field">
          <label htmlFor="link-reason">
            {t.fldReason}
            <span aria-hidden className="req-star">
              *
            </span>
          </label>
          <textarea
            name="reason"
            id="link-reason"
            required
            rows={4}
            aria-describedby="link-reason-hint"
            onInput={({ currentTarget: el }) => {
              // 与服务端 trim().chars().count() 一致，表情不按两个 UTF-16 单元算。
              el.setCustomValidity(
                Array.from(el.value.trim()).length < 20 ? t.noteReason : "",
              );
            }}
          />
          <small id="link-reason-hint">{t.noteReason}</small>
        </div>
        {error && (
          <p role="alert" className="linkapply__msg">
            {error}
          </p>
        )}
        {sent && (
          <p role="status" className="linkapply__msg">
            {t.ok}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button type="submit" className="brand-button min-h-11">
            {busy ? dict.common.loading : t.submit}
          </button>
          <button type="reset" className="btn2 min-h-11">
            {t.reset}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
