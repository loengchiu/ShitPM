/**
 * prose-sync 公共类型、常量与行尾/标记格式化辅助（迁自 scripts/python/prose-sync.py）。
 */

import { relative, resolve } from "node:path";
import { formatRefsAttr } from "../../design/index.ts";
import { isSubPath, toPosixPath } from "../../lib/index.ts";

export const STALE_MANIFEST_REL_POSIX = ".workflow/runtime/stale-prose.json" as const;

export const MARKER_BEGIN_RE =
  /^<!--\s*(prose|bound):begin\s+id=([A-Za-z0-9:._\u4e00-\u9fff-]+)\s+refs=([^\s>]+)\s+hash=([0-9a-f]{12})(?:\s+status=(stale|fresh))?\s*-->$/;
export const MARKER_END_RE =
  /^<!--\s*(prose|bound):end\s+id=([A-Za-z0-9:._\u4e00-\u9fff-]+)\s*-->$/;
export const MARKER_LOOSE_RE = /^<!--\s*(prose|bound):(begin|end)\b/;

const RAW_LINE_RE = /[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+/g;

export type ProseBlockKind = "prose" | "bound";
export type ProseBlockStatus = "fresh" | "stale";

export interface ProseBlock {
  readonly kind: ProseBlockKind;
  readonly id: string;
  readonly refs: readonly string[];
  readonly hash: string;
  readonly status: ProseBlockStatus;
  /** 1-based 起始行号。 */
  readonly start_line: number;
  /** 0-based 起始行下标。 */
  readonly begin_line_idx: number;
  /** 1-based 结束行号。 */
  readonly end_line: number;
  /** 0-based 结束行下标。 */
  readonly end_line_idx: number;
  readonly body: string;
}

export interface ProseSyntaxError {
  readonly code:
    | "prose_nested_or_unclosed"
    | "prose_duplicate_id"
    | "prose_orphan_end"
    | "prose_mismatched_end"
    | "prose_malformed_marker"
    | "prose_unclosed";
  readonly line: number;
  readonly slot_id: string | null;
  readonly message: string;
  readonly file?: string;
}

export interface StaleBlockEntry {
  readonly kind: ProseBlockKind;
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly refs: readonly string[];
  readonly recorded_hash: string;
  readonly current_hash: string;
  readonly marked_stale: boolean;
  readonly hash_changed: boolean;
  readonly missing_refs: readonly string[];
  readonly reason: string;
}

export interface ProseFileCheckResult {
  readonly file: string;
  readonly exists: boolean;
  readonly total_blocks: number;
  readonly fresh_count: number;
  readonly unevaluated_count: number;
  readonly stale_blocks: readonly StaleBlockEntry[];
  readonly syntax_errors: readonly ProseSyntaxError[];
}

export interface StaleMarkEntry {
  readonly kind: ProseBlockKind;
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly refs: readonly string[];
  readonly recorded_hash: string;
  readonly current_hash: string;
  readonly missing_refs: readonly string[];
}

export interface MarkStaleFileResult {
  readonly file: string;
  readonly marked: readonly StaleMarkEntry[];
  readonly already_stale: readonly StaleMarkEntry[];
  readonly unchanged: number;
  readonly syntax_errors: readonly ProseSyntaxError[];
  readonly written: boolean;
}

export interface RefreshedSlotEntry {
  readonly kind: ProseBlockKind;
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly old_hash: string;
  readonly new_hash: string;
}

export interface BlockedSlotEntry {
  readonly kind: ProseBlockKind;
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly missing_refs: readonly string[];
  readonly message: string;
}

export interface RefreshFileResult {
  readonly file: string;
  readonly refreshed: readonly RefreshedSlotEntry[];
  readonly blocked: readonly BlockedSlotEntry[];
  readonly matched_ids: readonly string[];
  readonly syntax_errors: readonly ProseSyntaxError[];
  readonly written: boolean;
}

/** 仅按 `\r\n` / `\r` / `\n` 切分并保留原始行尾，避免 `\u2028`/`\u2029` 导致行号错位。 */
export function splitLinesKeepends(rawText: string): string[] {
  if (!rawText) {
    return [];
  }
  return rawText.match(RAW_LINE_RE) ?? [];
}

export function splitLineEnding(rawLine: string): { body: string; eol: string } {
  if (rawLine.endsWith("\r\n")) {
    return { body: rawLine.slice(0, -2), eol: "\r\n" };
  }
  if (rawLine.endsWith("\n")) {
    return { body: rawLine.slice(0, -1), eol: "\n" };
  }
  if (rawLine.endsWith("\r")) {
    return { body: rawLine.slice(0, -1), eol: "\r" };
  }
  return { body: rawLine, eol: "" };
}

export function displayRelPath(filePath: string, projectRoot?: string | null): string {
  if (!projectRoot) {
    return toPosixPath(filePath);
  }
  const absFile = resolve(filePath);
  const absRoot = resolve(projectRoot);
  if (isSubPath(absRoot, absFile)) {
    return toPosixPath(relative(absRoot, absFile));
  }
  return toPosixPath(absFile);
}

export function canEvaluateRefs(refs: readonly string[], indexAvailable: boolean): boolean {
  if (indexAvailable) {
    return true;
  }
  return refs.length > 0 && refs.every((r) => r.startsWith("verif:"));
}

export function blockInAllowedPages(slotId: string, allowedPages?: ReadonlySet<string> | null): boolean {
  if (!allowedPages) {
    return true;
  }
  const parts = slotId.split(":");
  if (parts.length >= 2 && (parts[0] === "page" || parts[0] === "mark")) {
    return allowedPages.has(parts[1] ?? "");
  }
  return true;
}

export function formatMarkerBegin(
  kind: ProseBlockKind,
  slotId: string,
  refs: readonly string[],
  hash12: string,
  stale = false,
): string {
  const refsStr = formatRefsAttr(refs);
  const suffix = stale ? " status=stale" : "";
  return `<!-- ${kind}:begin id=${slotId} refs=${refsStr} hash=${hash12}${suffix} -->`;
}

export function formatProseBegin(
  slotId: string,
  refs: readonly string[],
  hash12: string,
  stale = false,
): string {
  return formatMarkerBegin("prose", slotId, refs, hash12, stale);
}
