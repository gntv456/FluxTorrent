"use client";

import { useState } from "react";
import Link from "next/link";
import type { RssTokenCreated } from "@fluxtorrent/domain-types";
import { api } from "@/lib/api-client";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { RssLinkField } from "./rss-link-field";
import { Icon } from "./icons";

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
    <section className="preserve-rss" aria-label={t.rssTitle}>
      <div className="preserve-rss__lead">
        <span className="preserve-rss__icon">
          <Icon name="rss" size={18} />
        </span>
        <div className="min-w-0">
          <h2>{t.rssTitle}</h2>
          <p className="rss-hint">{t.rssNote}</p>
        </div>
      </div>
      <div className="preserve-rss__actions">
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
        <div className="preserve-rss__touch">
          <Icon name="globe" size={16} />
          <Link href="/getrss?preserve=1" className="preserve-rss__settings">
            {dict.getrss.tokenTitle}
          </Link>
        </div>
      </div>
      <div className="preserve-rss__feedback">
        {error && (
          <p role="alert" className="text-sm text-[var(--danger-text)]">
            {error}
          </p>
        )}
        {url && (
          <div className="preserve-rss__ready">
            <RssLinkField url={url} />
            <p className="rss-hint">{t.rssSave}</p>
          </div>
        )}
      </div>
    </section>
  );
}
