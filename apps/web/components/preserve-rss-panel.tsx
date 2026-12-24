"use client";

import { useState } from "react";
import Link from "next/link";
import type { RssTokenCreated } from "@fluxtorrent/domain-types";
import { api } from "@/lib/api-client";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { RssLinkField } from "./rss-link-field";

export function PreserveRssPanel() {
  const { dict } = useI18n();
  const t = dict.preserve;
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function generate() {
    if (busy || url) return;
    setBusy(true);
    setError("");
    try {
      const { base } = await api.get<{ base: string }>("/api/v1/rss-info");
      const { token } = await api.post<RssTokenCreated>("/api/v1/rss/tokens", {
        name: `RSS · ${t.title}`,
      });
      setUrl(`${base}${token}?preserve=1&showrows=200`);
    } catch (e) {
      setError(apiErrorMessage(dict, e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="brand-panel grid gap-3 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">{t.rssTitle}</h2>
          <p className="rss-hint">{t.rssNote}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!url && (
            <button
              type="button"
              className="rss-copy"
              onClick={generate}
              disabled={busy}
            >
              {busy ? dict.common.loading : t.rssGenerate}
            </button>
          )}
          <Link
            href="/getrss?preserve=1"
            className="text-link text-sm hover:underline"
          >
            {dict.getrss.tokenTitle}
          </Link>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-[var(--danger-text)]">
          {error}
        </p>
      )}
      {url && (
        <>
          <RssLinkField url={url} />
          <p className="rss-hint">{t.rssSave}</p>
        </>
      )}
    </section>
  );
}
