/**
 * `prototype-mark-check` 共享数据结构与常量（迁自 scripts/python/prototype-mark-check.py）。
 */

export const CATEGORY_ORDER = ["口径", "权限", "流转", "校验", "结果"] as const;
export const MARK_CHECK_ANCHORS = ["field", "input", "action", "page"] as const;
export type MarkCheckAnchor = (typeof MARK_CHECK_ANCHORS)[number];

export const RESULT_TITLES: ReadonlySet<string> = new Set(["页面不存在", "无权访问", "403", "404"]);

export const TONE_INPUT_COMPONENTS: ReadonlySet<string> = new Set([
  "ToneInput",
  "ToneSelect",
  "ToneTextarea",
  "ToneDatePicker",
  "ToneNumberInput",
  "ToneSwitch",
  "ToneCheckbox",
  "ToneRadioGroup",
  "ToneSlider",
  "ToneSearchInput",
  "ToneComboBox",
  "ToneDateRangePicker",
]);

export interface ParsedRouteEntry {
  readonly path: string;
  readonly title: string;
  readonly page: string | null;
  readonly module: string | null;
}

export interface ParsedNoteEntry {
  readonly id: string;
  readonly label: string;
  readonly anchor: MarkCheckAnchor;
  readonly scope: string;
  readonly page: string;
  readonly line: number;
  readonly page_line: number;
  readonly categories: string[];
  items: number;
}

export interface DynamicAnchorRecord {
  readonly type: MarkCheckAnchor;
  readonly scope: string;
  readonly line: number;
  readonly value: string | null;
}

export type StaticAnchorMap = Record<MarkCheckAnchor, Set<string>>;

export function anchorPairKey(label: string, scope: string): string {
  return `${label}\0${scope}`;
}

export function splitAnchorPairKey(key: string): readonly [string, string] {
  const idx = key.indexOf("\0");
  if (idx === -1) return [key, ""];
  return [key.slice(0, idx), key.slice(idx + 1)];
}

export function createStaticAnchorMap(): StaticAnchorMap {
  return {
    field: new Set(),
    input: new Set(),
    action: new Set(),
    page: new Set(),
  };
}

export interface MarkCheckIssue {
  readonly code: string;
  readonly message: string;
  readonly line?: number | null;
  readonly page?: string;
  readonly anchor?: string;
  readonly scope?: string;
  readonly page_key?: string;
  readonly slot_id?: string | null;
  readonly refs?: readonly string[];
}

export interface MarkCheckStats {
  notes: number;
  pages: number;
  entries: number;
  items: number;
  static_anchors: { field: number; input: number; action: number };
  dynamic_anchors: number;
  skipped_entries: number;
  stale_prose?: number;
}

export interface MarkCheckPayload {
  readonly ok: boolean;
  readonly skipped: boolean;
  readonly error?: string;
  readonly message?: string;
  readonly errors: readonly MarkCheckIssue[];
  readonly warnings: readonly MarkCheckIssue[];
  readonly stats: MarkCheckStats | Record<string, never>;
  readonly out_of_scope_baseline?: {
    readonly module: string;
    readonly count: number;
    readonly red_count: number;
    readonly risk_count: number;
  };
}

export function cleanAnchorValue(value: string): string {
  return value.replaceAll("`", "").trim();
}
