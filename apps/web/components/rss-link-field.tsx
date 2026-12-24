"use client";

import { useRef, useState } from "react";
import { useI18n } from "@/i18n/client";

export function RssLinkField({ url }: { url: string }) {
  const { dict } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState<"copied" | "manual">();
  const t = dict.getrss;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback("copied");
    } catch {
      input.current?.focus();
      input.current?.select();
      setFeedback("manual");
    }
  }

  return (
    <div className="grid gap-2">
      <div className="rss-url-row">
        <input
          ref={input}
          aria-label={t.resultTitle}
          type="text"
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
        />
        <button type="button" onClick={copy} className="rss-copy">
          {t.copy}
        </button>
      </div>
      {feedback && (
        <p role="status" className="rss-hint">
          {feedback === "copied" ? t.copied : dict.review.copyFailed}
        </p>
      )}
    </div>
  );
}
