/**
 * Design Index 前端解析公共常量与原语（迁自 scripts/python/design-index.py）。
 *
 * 复用 `lib/markdown.ts` 标题作用域、表格分隔判定与转义安全切分。
 */

import {
  computeFenceFlags,
  headingScopeEnd,
  splitLines,
  splitTableRow,
} from "../../lib/index.ts";
import {
  ATTRIBUTE_ALIASES,
  DESIGN_ROOT_POSIX,
  ENTITY_ALIASES,
  FIELD_TABLE_ATTRIBUTE_KEYS,
  FIELD_TABLE_HEADERS,
  INDEX_RELATIVE_POSIX,
  MANIFEST_RELATIVE_POSIX,
  OPERATION_ONLY_ATTRIBUTES,
  OPERATION_TABLE_ATTRIBUTE_KEYS,
  OPERATION_TABLE_HEADERS,
  OPTIONAL_PAGE_PROJECTION_ATTRIBUTES,
  PAGE_OPTIONAL_ATTRIBUTE_ALIASES,
  REQUIRED_ATTRIBUTES,
  SCHEMA_VERSION,
  V2_NEW_TOP_LEVEL_KEYS,
  V2_STATE_PATH_ERROR_CODES,
  VALID_TYPES,
} from "./constants.ts";

export {
  ATTRIBUTE_ALIASES,
  DESIGN_ROOT_POSIX,
  ENTITY_ALIASES,
  FIELD_TABLE_ATTRIBUTE_KEYS,
  FIELD_TABLE_HEADERS,
  INDEX_RELATIVE_POSIX,
  MANIFEST_RELATIVE_POSIX,
  OPERATION_ONLY_ATTRIBUTES,
  OPERATION_TABLE_ATTRIBUTE_KEYS,
  OPERATION_TABLE_HEADERS,
  OPTIONAL_PAGE_PROJECTION_ATTRIBUTES,
  PAGE_OPTIONAL_ATTRIBUTE_ALIASES,
  REQUIRED_ATTRIBUTES,
  SCHEMA_VERSION,
  V2_NEW_TOP_LEVEL_KEYS,
  V2_STATE_PATH_ERROR_CODES,
  VALID_TYPES,
};

export interface RawHeading {
  readonly line: number;
  readonly level: number;
  readonly title: string;
  readonly entity_type: string | null;
  readonly name: string | null;
}

export interface ParsedTableBlock {
  readonly line: number;
  readonly headers: string[];
  readonly rows: Array<{ readonly line: number; readonly cells: string[] }>;
}

export interface MutableEntityNode {
  type: string;
  name: string;
  line: number;
  level: number;
  scope_end: number;
  parent: MutableEntityNode | null;
  path: string[];
  id: string;
  attributes: Record<string, string>;
  source_format: "heading" | "table";
  conventional_readonly_fields?: string[];
}

export function cleanText(value: string): string {
  return value.replace(/<!--[\s\S]*?-->/g, "").replace(/[`*_]/g, "").trim();
}

export function isExplicitEmpty(value: unknown): boolean {
  if (value === null || value === undefined) {
    return true;
  }
  return String(value).trim() === "";
}

const INDEX_LABEL_NUMBER_RE = /^(?:[0-9]+(?:[.．][0-9]+)+\s*|[一二三四五六七八九十0-9]+[、.．)]\s*)/;

export function normalizeLabel(value: string): string {
  let out = cleanText(value).replace(/^[| ]+|[| ]+$/g, "");
  out = out.replace(INDEX_LABEL_NUMBER_RE, "");
  return out.trim();
}

export function pageCompareKey(value: string): string {
  return value.replace(/[（(][^（()）]*[)）]\s*$/, "").trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function entityHeading(title: string): { entityType: string | null; name: string | null } {
  const normalized = normalizeLabel(title);
  if (normalized === "页面操作") {
    return { entityType: "block", name: "页面操作" };
  }
  for (const [entityType, aliases] of Object.entries(ENTITY_ALIASES)) {
    for (const alias of aliases) {
      const re = new RegExp(`^${escapeRegExp(alias)}\\s*(?:[:：\\-—]\\s*|\\s+)(.+)$`, "i");
      const match = re.exec(normalized);
      if (match && match[1]) {
        const name = normalizeLabel(match[1]);
        if (name && !["定义", "清单", "列表", "说明", "与字段落点"].includes(name)) {
          return { entityType, name };
        }
      }
    }
  }
  return { entityType: null, name: null };
}

export function canonicalAttribute(label: string, entityType?: string | null): string | null {
  const normalized = normalizeLabel(label).replace(/[：:]$/, "").trim();
  for (const [canonical, aliases] of Object.entries(ATTRIBUTE_ALIASES)) {
    if (aliases.includes(normalized)) {
      return canonical;
    }
  }
  if (entityType === "page") {
    for (const [canonical, aliases] of Object.entries(PAGE_OPTIONAL_ATTRIBUTE_ALIASES)) {
      if (aliases.includes(normalized)) {
        return canonical;
      }
    }
  }
  return null;
}

export function makeId(entityType: string, path: readonly string[]): string {
  return `${entityType}:${path.join("/")}`;
}

export function addDesignError(
  errors: Record<string, unknown>[],
  code: string,
  message: string,
  node?: { line?: number; path?: readonly unknown[] } | null,
): void {
  const item: Record<string, unknown> = { code, message };
  if (node) {
    if (node.line !== undefined) {
      item["line"] = node.line;
    }
    if (node.path !== undefined) {
      item["path"] = node.path;
    }
  }
  errors.push(item);
}

export function sortRecordKeys(rec: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of Object.keys(rec).sort()) {
    const v = rec[k];
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export function splitHeadingLines(content: string): RawHeading[] {
  const lines = splitLines(content);
  const fences = computeFenceFlags(lines);
  const headings: RawHeading[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (fences[i]) {
      continue;
    }
    const line = lines[i] ?? "";
    const match = /^\s*(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (!match || !match[1] || !match[2]) {
      continue;
    }
    const { entityType, name } = entityHeading(match[2]);
    headings.push({
      line: i + 1,
      level: match[1].length,
      title: cleanText(match[2]),
      entity_type: entityType,
      name,
    });
  }
  return headings;
}

export function indexHeadingScopeEnd(
  headings: readonly RawHeading[],
  index: number,
  totalLines: number,
): number {
  return headingScopeEnd(headings, index, totalLines);
}

export function splitIndexTableRow(rawLine: string, clean = true): string[] {
  const trimmed = rawLine.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) {
    return [];
  }
  const cells = splitTableRow(trimmed);
  return clean ? cells.map((c) => cleanText(c)) : cells.map((c) => c.trim());
}

export function isIndexTableSeparator(cells: readonly string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c.replace(/\s+/g, "")));
}

export function tableAfterHeading(
  lines: readonly string[],
  headings: readonly RawHeading[],
  headingIndex: number,
): { tableStart: number | null; headers: string[]; rows: Array<{ line: number; cells: string[] }> } {
  const h = headings[headingIndex];
  if (!h) {
    return { tableStart: null, headers: [], rows: [] };
  }
  const start = h.line;
  const end = indexHeadingScopeEnd(headings, headingIndex, lines.length);
  let tableStart: number | null = null;
  let invalidStart: number | null = null;
  let invalidHeaders: string[] = [];

  for (let lineNo = start + 1; lineNo <= end; lineNo += 1) {
    const raw = (lines[lineNo - 1] ?? "").trim();
    if (!raw || raw.startsWith("<!--")) {
      continue;
    }
    if (!raw.startsWith("|") || !raw.endsWith("|")) {
      continue;
    }
    const headers = splitIndexTableRow(raw);
    if (invalidStart === null) {
      invalidStart = lineNo;
      invalidHeaders = headers;
    }
    const sepLine = lineNo + 1;
    if (sepLine > end) {
      continue;
    }
    const sepRaw = (lines[sepLine - 1] ?? "").trim();
    const sep = splitIndexTableRow(sepRaw);
    if (headers.length > 0 && isIndexTableSeparator(sep) && sep.length === headers.length) {
      tableStart = lineNo;
      break;
    }
  }
  if (tableStart === null) {
    return { tableStart: invalidStart, headers: invalidHeaders, rows: [] };
  }
  const headers = splitIndexTableRow(lines[tableStart - 1] ?? "");
  const rows: Array<{ line: number; cells: string[] }> = [];
  for (let lineNo = tableStart + 2; lineNo <= end; lineNo += 1) {
    const raw = (lines[lineNo - 1] ?? "").trim();
    if (!raw.startsWith("|") || !raw.endsWith("|")) {
      break;
    }
    rows.push({ line: lineNo, cells: splitIndexTableRow(raw) });
  }
  return { tableStart, headers, rows };
}

export function allTablesInRange(
  lines: readonly string[],
  startLine: number,
  endLine: number,
  excludedRanges: readonly (readonly [number, number])[],
): ParsedTableBlock[] {
  const inExcluded = (ln: number): boolean => excludedRanges.some(([s, e]) => s <= ln && ln <= e);
  const found: ParsedTableBlock[] = [];
  let lineNo = startLine;
  while (lineNo <= endLine) {
    if (inExcluded(lineNo)) {
      lineNo += 1;
      continue;
    }
    const raw = (lines[lineNo - 1] ?? "").trim();
    if (!raw.startsWith("|") || !raw.endsWith("|")) {
      lineNo += 1;
      continue;
    }
    const headers = splitIndexTableRow(raw);
    const sepLine = lineNo + 1;
    if (sepLine > endLine || inExcluded(sepLine)) {
      lineNo += 1;
      continue;
    }
    const sep = splitIndexTableRow(lines[sepLine - 1] ?? "");
    if (!(headers.length > 0 && isIndexTableSeparator(sep) && sep.length === headers.length)) {
      lineNo += 1;
      continue;
    }
    const rows: Array<{ line: number; cells: string[] }> = [];
    let cur = lineNo + 2;
    while (cur <= endLine && !inExcluded(cur)) {
      const rowRaw = (lines[cur - 1] ?? "").trim();
      if (!rowRaw.startsWith("|") || !rowRaw.endsWith("|")) {
        break;
      }
      rows.push({ line: cur, cells: splitIndexTableRow(rowRaw) });
      cur += 1;
    }
    found.push({ line: lineNo, headers, rows });
    lineNo = cur;
  }
  return found;
}

export function iterMarkdownTables(content: string): Array<{ line: number; headers: string[]; rows: string[][] }> {
  const lines = splitLines(content);
  const fences = computeFenceFlags(lines);
  const tables: Array<{ line: number; headers: string[]; rows: string[][] }> = [];
  let idx = 0;
  while (idx < lines.length) {
    if (fences[idx]) {
      idx += 1;
      continue;
    }
    const raw = (lines[idx] ?? "").trim();
    if (!(raw.startsWith("|") && raw.endsWith("|"))) {
      idx += 1;
      continue;
    }
    const start = idx + 1;
    const block = [raw];
    idx += 1;
    while (idx < lines.length && !fences[idx]) {
      const cur = (lines[idx] ?? "").trim();
      if (!(cur.startsWith("|") && cur.endsWith("|"))) {
        break;
      }
      block.push(cur);
      idx += 1;
    }
    if (block.length < 3) {
      continue;
    }
    const headers = splitIndexTableRow(block[0] ?? "");
    const sep = splitIndexTableRow(block[1] ?? "");
    if (headers.length === 0 || !isIndexTableSeparator(sep) || sep.length !== headers.length) {
      continue;
    }
    tables.push({
      line: start,
      headers,
      rows: block.slice(2).map((line) => splitIndexTableRow(line)),
    });
  }
  return tables;
}

export function headerHas(headers: readonly string[], name: string): boolean {
  return headers.some((h) => h.includes(name));
}

export function tableCell(headers: readonly string[], row: readonly string[], name: string): string {
  for (let i = 0; i < headers.length; i += 1) {
    const h = headers[i] ?? "";
    if (h === name || h.includes(name)) {
      return (row[i] ?? "").trim();
    }
  }
  return "";
}

export function extractAttributes(lines: readonly string[], entityType?: string | null): Record<string, string> {
  const attributes: Record<string, string> = {};
  let inTable = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    if (line.startsWith("|") && (line.match(/\|/g)?.length ?? 0) >= 2) {
      const cells = line.split("|").slice(1, -1).map((c) => c.trim());
      if (cells.length > 0 && cells.every((c) => /^[-: ]+$/.test(c || " "))) {
        inTable = true;
        continue;
      }
      if (cells.length >= 2) {
        const key = canonicalAttribute(cells[0] ?? "", entityType);
        if (key !== null && !(key in attributes)) {
          attributes[key] = cells.slice(1).map((c) => cleanText(c)).join(" | ").trim();
          inTable = true;
          continue;
        }
      }
    }
    const match = /^(?:[-*+]\s+)?(?:\*\*)?([^:：|]+?)(?:\*\*)?\s*[:：]\s*(.*)$/.exec(line);
    if (match && match[1] !== undefined && match[2] !== undefined) {
      const key = canonicalAttribute(match[1], entityType);
      if (key !== null && !(key in attributes)) {
        attributes[key] = cleanText(match[2]);
        continue;
      }
    }
    if (inTable && line.startsWith("|")) {
      const cells = line.split("|").slice(1, -1).map((c) => c.trim());
      if (cells.length >= 2) {
        const key = canonicalAttribute(cells[0] ?? "", entityType);
        if (key !== null && !(key in attributes)) {
          attributes[key] = cells.slice(1).map((c) => cleanText(c)).join(" | ").trim();
        }
      }
    }
  }
  return attributes;
}

export function fuzzyFieldMatch(
  token: string,
  fieldTitleToId: Readonly<Record<string, string>>,
): string | null {
  if (!token) {
    return null;
  }
  if (token in fieldTitleToId) {
    return fieldTitleToId[token] ?? null;
  }
  const stripped = token.replace(/[（(][^）)]*[）)]/g, "").trim();
  if (stripped && stripped in fieldTitleToId) {
    return fieldTitleToId[stripped] ?? null;
  }
  for (const suffix of ["（必填）", "（选填）", "（多选）", "（单选）", "(必填)", "(选填)", "(多选)", "(单选)"]) {
    if (token.endsWith(suffix)) {
      const clean = token.slice(0, -suffix.length).trim();
      if (clean in fieldTitleToId) {
        return fieldTitleToId[clean] ?? null;
      }
    }
  }
  return null;
}

export function tupleEquals(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
