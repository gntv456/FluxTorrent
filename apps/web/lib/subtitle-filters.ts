export const SUBTITLE_PAGE_SIZES = [25, 50, 100];

type Reader = { get: (key: string) => string | null };

/** Only carry list filters between the list, details and revision links. */
export function subtitleFilters(params: Reader) {
  const lang = params.get("lang_id") ?? "";
  const letter = params.get("letter") ?? "";
  const ai = params.get("ai") ?? "";
  const page = Number(params.get("page"));
  const per = Number(params.get("per_page"));
  return {
    search: params.get("search") ?? "",
    lang: /^[\w-]{1,32}$/.test(lang) ? lang : "",
    letter: /^[A-Z]$/.test(letter) ? letter : "",
    ai: ai === "only" || ai === "no" ? ai : "",
    page: Number.isSafeInteger(page) && page > 0 && page <= 1e6 ? page : 1,
    per: SUBTITLE_PAGE_SIZES.includes(per) ? per : 50,
  };
}

export type SubtitleFilters = ReturnType<typeof subtitleFilters>;

export function subtitleQuery(f: SubtitleFilters) {
  const q = new URLSearchParams();
  if (f.search.trim()) q.set("search", f.search.trim());
  if (f.lang) q.set("lang_id", f.lang);
  if (f.ai) q.set("ai", f.ai);
  if (f.letter) q.set("letter", f.letter);
  if (f.page !== 1) q.set("page", String(f.page));
  if (f.per !== 50) q.set("per_page", String(f.per));
  return q.size ? `?${q}` : "";
}
