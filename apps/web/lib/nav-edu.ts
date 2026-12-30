import type { NavItem } from "./nav-menu";

export const EDUCATION_PATH = "/education";

export type EducationCat = {
  id: number;
  name: string;
  icon_key?: string;
  key?: string | null;
  parent_id?: number | null;
};

type Option = { id: number; name: string };

/** The general pack uses an education parent; the education pack has roots. */
export function educationScope(cats: EducationCat[], siteType?: string) {
  if (siteType === "ebook") return { roots: [], stages: [] };
  // Legacy education packs omit category keys, and use the same "doc" icon
  // for educational videos and documentaries. Keep their actual root IDs.
  const legacyPack = siteType === "education" && !cats.some(c => c.key);
  const general = siteType === "education" ? undefined :
    cats.find((c) => c.key === "general_edu") ??
    cats.find((c) => c.id === 13 && c.icon_key === "edu" && !c.parent_id);
  const roots = cats.filter((c) => c.id === general?.id || (
    siteType === "education" && !c.parent_id &&
      (legacyPack || c.key?.startsWith("edu_"))
  ));
  const stages = roots.flatMap((root) => root.id === general?.id
    ? cats.filter((c) => c.parent_id === root.id)
    : [root]);
  return { roots, stages };
}

/** Match known grade bands against the actual dictionary, including grade 0. */
export function educationGrades(grades: Option[], stage?: EducationCat) {
  if (!stage) return grades;
  const bands: Record<string, [number, number]> = {
    edu_preschool: [0, 0], edu_primary: [1, 6],
    edu_junior: [7, 9], edu_senior: [10, 12],
  };
  const legacy: Record<number, string> = {
    101: "edu_preschool", 102: "edu_primary", 103: "edu_junior",
    105: "edu_senior",
  };
  const band = bands[stage.key ?? ""] ?? bands[legacy[stage.id]];
  return band
    ? grades.filter((g) => g.id >= band[0] && g.id <= band[1])
    : [];
}

export function educationHref(params: Record<string, string | undefined> = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
  return qs.size ? `${EDUCATION_PATH}?${qs}` : EDUCATION_PATH;
}

export function eduPrimary({
  labels, stages, grades, subjects,
}: {
  labels: Record<string, string>;
  stages: EducationCat[];
  grades: Option[];
  subjects: Option[];
}): NavItem {
  const subjectLinks = (params: Record<string, string>) =>
    subjects.slice(0, 9).map((s) => ({
      href: educationHref({ ...params, sec_subject: String(s.id) }),
      label: s.name,
    }));
  return {
    href: EDUCATION_PATH,
    label: labels.eduRes,
    edu: true,
    sub: stages.map((st) => {
      const stage = String(st.id);
      const href = educationHref({ stage });
      const items = educationGrades(grades, st).map((g) => {
        const params = { stage, grade_id: String(g.id) };
        const children = subjectLinks(params);
        return {
          href: educationHref(params),
          label: g.name,
          ...(children.length ? { children } : {}),
        };
      });
      return {
        label: st.name,
        href,
        items: [{ href, label: labels.eduAllStage },
          ...(items.length ? items : subjectLinks({ stage }))],
      };
    }),
  };
}
