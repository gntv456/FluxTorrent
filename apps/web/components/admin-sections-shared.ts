/**
 * 维度管理·共享类型与常量（从 components/admin-sections.tsx 按域拆出）：
 * 分类模式/维度字典/分类行类型与旧七维开关表。
 */

export interface ModeRow {
  id: number;
  name: string;
  show_source: boolean;
  show_medium: boolean;
  show_codec: boolean;
  show_audio_codec: boolean;
  show_standard: boolean;
  show_processing: boolean;
  show_team: boolean;
  categories: number;
  /** B2（0195）：mode_kinds 关联表下的**可见维度**清单（权威来源） */
  visible_kinds?: string[] | null;
  /** B2：被显式关闭的维度清单 */
  hidden_kinds?: string[] | null;
}

export interface DictRow {
  id: number;
  kind: string;
  name: string;
  sort: number;
  mode_id: number | null;
}

export interface CategoryRow {
  id: number;
  name: string;
  torrents: number;
  mode_id: number | null;
  auto_approve?: boolean;
}

export interface SectionKindMeta {
  kind: string;
  label: string;
  sort: number;
  /** B2（0195）六类型；缺省（旧后端）按 select 处理 */
  field_type?: string;
  required?: boolean;
  multiple?: boolean;
  enabled?: boolean;
  icon_key?: string | null;
  bg_color?: string | null;
  /** 已挂字典项数（枚举维度用） */
  options?: number;
}

/** B2 六类型字段系统的显示名键（i18n `adminSections.fieldTypes`）与取值集合 */
export const FIELD_TYPE_KEYS = [
  "text",
  "number",
  "select",
  "multiselect",
  "date",
  "bool",
] as const;

const FLAGS: [keyof ModeRow, string][] = [
  ["show_source", "source"],
  ["show_medium", "media"],
  ["show_codec", "codec"],
  ["show_audio_codec", "audio_codec"],
  ["show_standard", "standard"],
  ["show_processing", "processing"],
  ["show_team", "team"],
];

export function visibleKinds(
  mode: ModeRow,
  kinds: SectionKindMeta[],
): Set<string> {
  // 与 /section-dict?category_id= 同口径：无关联行全开，有行取白名单。
  if (mode.visible_kinds) {
    if (mode.visible_kinds.length || mode.hidden_kinds?.length) {
      return new Set(mode.visible_kinds);
    }
    return new Set(kinds.map(k => k.kind));
  }
  // 老接口未返回关联表时才使用旧七列，其余自定义维度默认可见。
  const hidden = new Set(FLAGS.filter(([key]) => !mode[key]).map(x => x[1]));
  return new Set(kinds.map(k => k.kind).filter(k => !hidden.has(k)));
}

export type SectionAction = (
  fn: () => Promise<unknown>, okMsg: string, modal?: boolean,
) => Promise<boolean>;

/** 维度/字典表单输入框统一样式 */
export const FIELD_INPUT_CLS =
  "min-h-[40px] rounded-[var(--r-sm)] border border-line px-2 text-sm";
/** 字典维度下拉（带卡片底色） */
export const SELECT_FIELD_CLS =
  "min-h-[40px] rounded-[var(--r-sm)] border border-line " +
  "bg-[var(--surface-card)] px-2";
/** 归属模式下拉（紧凑 32px） */
export const MODE_SELECT_CLS =
  "min-h-[32px] rounded-[var(--r-sm)] border border-line " +
  "bg-[var(--surface-card)] px-1";
