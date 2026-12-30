/**
 * `prototype-consistency-check` 共享数据结构与常量（迁自 scripts/python/prototype-consistency-check.py）。
 */

export const EXCLUDED_DIRS: ReadonlySet<string> = new Set([
  ".pages-upload", "dist", "node_modules", "prototype-p0", "vendor",
]);

export const FIXTURE_SOURCE_PREFIXES: readonly string[] = ["pages/demo/"];

export const ANCHOR_ATTRS: Readonly<Record<string, string>> = {
  "data-page": "page",
  "data-field": "field",
  "data-operation": "operation",
  "data-state": "state",
  "data-spm-state": "state",
  "data-mark-scope": "mark-scope",
};

export const VOID_TAGS: ReadonlySet<string> = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
  "meta", "param", "source", "track", "wbr",
]);

export const GENERIC_ACTION_LABELS: ReadonlySet<string> = new Set([
  "查询", "重置", "返回", "取消", "保存", "查看", "新建", "编辑", "导出",
]);

export interface ConsistencyConflictItem {
  readonly code: string;
  readonly message: string;
  readonly entity_type?: string;
  readonly name?: string;
  readonly source?: string;
  readonly path?: string;
  readonly [key: string]: unknown;
}

export interface ParsedProtoRoute {
  readonly path: string;
  readonly title: string | null;
  readonly module: string | null;
  readonly pinned: boolean;
  readonly component: string | null;
  readonly page: string | null;
  readonly mode: string | null;
  readonly shell: string | null;
  readonly placeholder: string | null;
  readonly source: string;
}

export interface HtmlAnchorRecord {
  readonly kind: string;
  readonly value: string;
  readonly element: string;
  readonly scope: string;
  readonly dynamic: boolean;
  readonly in_table_body: boolean;
  readonly line: number;
  readonly source?: string;
}

export interface ConsistencyPayload {
  readonly ok: boolean;
  readonly source: Record<string, unknown>;
  readonly classification: { readonly deterministic_conflicts: ConsistencyConflictItem[] };
  readonly summary: { readonly deterministic_conflicts: number };
  readonly exit_reason: string;
  readonly error?: string;
  readonly out_of_scope_baseline?: {
    readonly module: string;
    readonly count: number;
    readonly red_count: number;
    readonly risk_count: number;
  };
}

export function makeConflictItem(
  code: string,
  message: string,
  opts: {
    readonly entity_type?: string | null;
    readonly name?: string | null;
    readonly source?: string | null;
    readonly path?: string | null;
    readonly extra?: Readonly<Record<string, unknown>>;
  } = {},
): ConsistencyConflictItem {
  return {
    ...opts.extra,
    code,
    message,
    ...(opts.entity_type != null ? { entity_type: opts.entity_type } : {}),
    ...(opts.name != null ? { name: opts.name } : {}),
    ...(opts.source != null ? { source: opts.source } : {}),
    ...(opts.path != null ? { path: opts.path } : {}),
  };
}

export function makeFatalPayload(
  message: string,
  source: Record<string, unknown> = {},
): { readonly payload: ConsistencyPayload; readonly exitCode: 2 } {
  return {
    exitCode: 2,
    payload: {
      ok: false,
      source,
      classification: { deterministic_conflicts: [] },
      summary: { deterministic_conflicts: 0 },
      exit_reason: "fatal_input_error",
      error: message,
    },
  };
}

export function stripJsComments(text: string): string {
  const out: string[] = [];
  let state: "normal" | "line_comment" | "block_comment" | "single" | "double" | "template" = "normal";
  let escaped = false;
  for (let idx = 0; idx < text.length; idx += 1) {
    const ch = text[idx] ?? "";
    const nxt = text[idx + 1] ?? "";
    if (state === "line_comment") {
      if (ch === "\n") { out.push("\n"); state = "normal"; }
      else out.push(" ");
      continue;
    }
    if (state === "block_comment") {
      if (ch === "*" && nxt === "/") { out.push("  "); idx += 1; state = "normal"; continue; }
      out.push(ch === "\n" ? "\n" : " ");
      continue;
    }
    if (state === "single" || state === "double" || state === "template") {
      out.push(ch);
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (
        (state === "single" && ch === "'") ||
        (state === "double" && ch === '"') ||
        (state === "template" && ch === "`")
      ) {
        state = "normal";
      }
      continue;
    }
    if (ch === "/" && nxt === "/") { out.push("  "); idx += 1; state = "line_comment"; continue; }
    if (ch === "/" && nxt === "*") { out.push("  "); idx += 1; state = "block_comment"; continue; }
    if (ch === "'") state = "single";
    else if (ch === '"') state = "double";
    else if (ch === "`") state = "template";
    out.push(ch);
  }
  return out.join("");
}
