"use client";

import { useI18n } from "@/i18n/client";
import { LETTERS } from "./subtitle-board-format";
import type { SubtitleFilters } from "@/lib/subtitle-filters";

export function SubtitleSearch({
  filters,
  update,
  langs,
}: {
  filters: SubtitleFilters;
  update: (patch: Partial<SubtitleFilters>) => void;
  langs: { code: string; name: string; flag: string }[];
}) {
  const { dict } = useI18n();
  const t = dict.subtitles;
  const { search, lang, ai, letter } = filters;
  return (
    <>
      <form
        role="search"
        aria-label={t.title}
        className="subtitles-search-form"
        onSubmit={(e) => e.preventDefault()}
        onReset={(e) => {
          e.preventDefault();
          update({ search: "", lang: "", ai: "", letter: "" });
          e.currentTarget.querySelector("input")?.focus();
        }}
      >
        <input
          id="subtitles-search"
          type="search"
          value={search}
          placeholder={t.searchLabel}
          aria-label={t.searchLabel}
          onChange={(e) => update({ search: e.target.value })}
        />
        <select
          value={lang}
          aria-label={t.lang}
          onChange={(e) => update({ lang: e.target.value })}
        >
          <option value="">{t.allLangs}</option>
          {langs.map((l) => (
            <option key={l.code} value={l.code}>
              {l.flag} {l.name}
            </option>
          ))}
        </select>
        <select
          value={ai}
          aria-label={t.aiFilterLabel}
          onChange={(e) => update({ ai: e.target.value })}
        >
          <option value="">{t.aiFilterAll}</option>
          <option value="no">{t.aiFilterHuman}</option>
          <option value="only">{t.aiFilterOnly}</option>
        </select>
        <select
          value={letter}
          aria-label={t.initialLabel}
          className="subtitle-initial"
          onChange={(e) => update({ letter: e.target.value })}
        >
          <option value="">{t.initialLabel}</option>
          {LETTERS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        {(search || lang || ai || letter) && (
          <button type="reset" className="btn2">
            {t.clearFilters}
          </button>
        )}
      </form>
      <nav className="subtitles-letters" aria-label={t.initialLabel}>
        {LETTERS.map((l) => (
          <button
            key={l}
            type="button"
            aria-pressed={letter === l}
            data-active={letter === l ? "true" : undefined}
            onClick={() => update({ letter: letter === l ? "" : l })}
          >
            {l}
          </button>
        ))}
      </nav>
    </>
  );
}
