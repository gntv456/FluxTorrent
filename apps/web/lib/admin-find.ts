import type { PanelEntry } from "@/components/admin-shell";

// Expand task language separately from display labels. Only score entries
// already in the authorized directory; a synonym never creates a new link.
const normalize = (s: string) => s.normalize("NFKC").trim().toLowerCase();

export function toolScore(
  tasks: Record<string, string>,
  entry: PanelEntry, query: string, label: string, context: string,
) {
  const q = normalize(query);
  const key = entry.tab_key;
  const names = [label, key, entry.name, entry.url].map(normalize);
  if (names.includes(q)) return 4;
  const aliases = normalize(tasks[key] ?? "");
  if (aliases.split(" ").includes(q)) return 3;
  const terms = q.split(/\s+/);
  const matches = (text: string) => terms.every(t => text.includes(t));
  // Avoid matching every URL when the query only contains “admin” or “tool”.
  const primary = names.slice(0, 3).join(" ") + " " + aliases;
  if (matches(primary)) return 2;
  return matches(primary + " " + normalize(context)) ? 1 : 0;
}
