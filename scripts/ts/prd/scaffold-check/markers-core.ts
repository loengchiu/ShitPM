/**
 * PRD 只读脚手架区块校验、关键字段口径校验、验收表校验与模块区间解析。
 */

import {
  hasConflictingPageCodePrefix,
  headingScopeEnd,
  isPlainRecord,
  modulePrdAliases,
  normalizePageMatchKey,
  pageMatchKey,
  parseTables,
  splitLines,
  titleMatchesAliases,
  type MarkdownHeading,
} from "../../lib/index.ts";
import { moduleName, type ScaffoldContext } from "../scaffold/types-core.ts";
import {
  EMPTY_WORDS,
  KEY_FIELD_TERMS,
  isBadScaffoldValue,
  makeScaffoldCheckIssue,
  sha256Hex,
  type ScaffoldCheckIssue,
} from "./types-core.ts";

const BLOCK_RE = /<!-- scaffold:begin id=([A-Za-z0-9:_-]+) hash=([0-9a-f]{12}) -->\n([\s\S]*?)\n<!-- scaffold:end id=\1 -->/g;
const BEGIN_RE = /<!-- scaffold:begin id=([A-Za-z0-9:_-]+) hash=([0-9a-f]{12}) -->/g;
const END_RE = /<!-- scaffold:end id=([A-Za-z0-9:_-]+) -->/g;

export interface ParsedScaffoldBlock {
  readonly marker_hash: string;
  readonly actual_hash: string;
  readonly body: string;
}

/** 1-based 行号区间 `[startLine, endLine)`。 */
export type LineRange = readonly [number, number];

function lineNumberAtOffset(content: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

export function checkScaffoldMarkers(
  rawContent: string,
  expectedBlocks: Readonly<Record<string, string>>,
  activePageKeys: ReadonlySet<string>,
  manifestBlocks: Readonly<Record<string, unknown>>,
  options: {
    readonly fullBlocks?: Readonly<Record<string, string>> | null;
    readonly scopeRange?: LineRange | null;
    readonly docMetaAlternatives?: readonly string[];
  } = {},
): { readonly issues: ScaffoldCheckIssue[]; readonly parsed: Record<string, ParsedScaffoldBlock> } {
  const content = rawContent.replace(/\r\n?/g, "\n");
  const issues: ScaffoldCheckIssue[] = [];
  const scopeRange = options.scopeRange ?? null;
  const inScope = (offset: number): boolean => {
    if (scopeRange === null) return true;
    const ln = lineNumberAtOffset(content, offset);
    return ln >= scopeRange[0] && ln < scopeRange[1];
  };

  const matches = [...content.matchAll(BLOCK_RE)];
  const begins = [...content.matchAll(BEGIN_RE)];
  const ends = [...content.matchAll(END_RE)];
  const scopedBegins = begins.filter((m) => inScope(m.index ?? 0));
  const scopedEnds = ends.filter((m) => inScope(m.index ?? 0));
  const scopedMatches = matches.filter((m) => inScope(m.index ?? 0));

  if (scopedBegins.length !== scopedMatches.length) {
    issues.push(
      makeScaffoldCheckIssue(
        "error",
        "unclosed_scaffold_block",
        `存在 ${scopedBegins.length - scopedMatches.length} 个未闭合的只读区块标记`,
      ),
    );
  }
  if (scopedEnds.length !== scopedMatches.length) {
    issues.push(
      makeScaffoldCheckIssue(
        "error",
        "orphaned_scaffold_marker",
        `存在 ${scopedEnds.length - scopedMatches.length} 个无起始标记的结束标记`,
      ),
    );
  }

  const parsed: Record<string, ParsedScaffoldBlock> = {};
  for (const m of matches) {
    const blockId = m[1] ?? "";
    const markerHash = m[2] ?? "";
    const body = m[3] ?? "";
    if (blockId in parsed) {
      issues.push(makeScaffoldCheckIssue("error", "duplicate_scaffold_block", `只读区块重复：${blockId}`, { block_id: blockId }));
      continue;
    }
    const actualHash = sha256Hex(body).slice(0, 12);
    parsed[blockId] = { marker_hash: markerHash, actual_hash: actualHash, body };
    if (actualHash !== markerHash && (scopeRange === null || blockId in expectedBlocks)) {
      issues.push(makeScaffoldCheckIssue("error", "scaffold_block_tampered", `只读区块内容被修改：${blockId}`, { block_id: blockId }));
    }
  }

  const acceptedBlocks = options.fullBlocks ?? {};
  for (const blockId of Object.keys(parsed)) {
    if (blockId in expectedBlocks || blockId in acceptedBlocks) continue;
    const pageKey = blockId.startsWith("page:") ? (blockId.split(":")[1] ?? "") : "";
    if (pageKey && !activePageKeys.has(pageKey)) {
      issues.push(
        makeScaffoldCheckIssue("error", "orphaned_scaffold_block", `Design 已删除页面，但 PRD 仍残留只读区块：${blockId}`, { block_id: blockId }),
      );
    } else {
      issues.push(
        makeScaffoldCheckIssue("error", "orphaned_scaffold_block", `PRD 存在无来源只读区块：${blockId}`, { block_id: blockId }),
      );
    }
  }

  const docMetaAlts = options.docMetaAlternatives ?? [];
  for (const [blockId, body] of Object.entries(expectedBlocks)) {
    const found = parsed[blockId];
    if (!found) {
      issues.push(makeScaffoldCheckIssue("error", "missing_scaffold_block", `PRD 缺少只读区块：${blockId}`, { block_id: blockId }));
      continue;
    }
    const allowed = new Set<string>([sha256Hex(body).slice(0, 12)]);
    if (blockId === "doc:meta") {
      for (const alt of docMetaAlts) allowed.add(sha256Hex(alt).slice(0, 12));
    }
    if (!allowed.has(found.actual_hash)) {
      issues.push(
        makeScaffoldCheckIssue("error", "scaffold_block_tampered", `只读区块与当前 Design 投影不一致：${blockId}`, { block_id: blockId }),
      );
    }
    const mv = manifestBlocks[blockId];
    if (!isPlainRecord(mv)) {
      issues.push(makeScaffoldCheckIssue("error", "missing_scaffold_block", `manifest 缺少区块索引：${blockId}`, { block_id: blockId }));
    } else if (!allowed.has(String(mv["sha256_12"] ?? ""))) {
      issues.push(makeScaffoldCheckIssue("error", "scaffold_block_tampered", `manifest 区块哈希不一致：${blockId}`, { block_id: blockId }));
    }
  }

  for (const blockId of Object.keys(manifestBlocks)) {
    if (!(blockId in expectedBlocks) && !(blockId in acceptedBlocks)) {
      issues.push(
        makeScaffoldCheckIssue("error", "orphaned_scaffold_block", `manifest 残留无来源区块：${blockId}`, { block_id: blockId }),
      );
    }
  }
  return { issues, parsed };
}

export function checkKeyFields(
  content: string,
  headings: readonly MarkdownHeading[],
  lineRange: LineRange | null = null,
): ScaffoldCheckIssue[] {
  const issues: ScaffoldCheckIssue[] = [];
  const tables = parseTables(content, headings);
  for (const table of tables) {
    if (lineRange !== null && (table.lineOffset < lineRange[0] || table.lineOffset >= lineRange[1])) continue;
    const nameIndex = table.headers.findIndex((h) => h.includes("字段"));
    const meaningIndex = table.headers.findIndex((h) => h.includes("口径"));
    if (nameIndex < 0 || meaningIndex < 0) continue;
    for (const row of table.rows) {
      if (nameIndex >= row.length || meaningIndex >= row.length) continue;
      const name = (row[nameIndex] ?? "").trim();
      const meaning = (row[meaningIndex] ?? "").trim();
      if (!KEY_FIELD_TERMS.some((term) => name.includes(term))) continue;
      if (isBadScaffoldValue(meaning) || meaning.replace(/\s+/g, "") === name.replace(/\s+/g, "")) {
        issues.push(
          makeScaffoldCheckIssue(
            "error",
            "key_field_meaning_missing",
            `关键字段“${name}”的口径说明为空、复读字段名或命中禁词`,
            { field: name, line: table.lineOffset },
          ),
        );
      }
    }
  }
  return issues;
}

export function buildModuleAliasLookup(
  root: string,
  context: ScaffoldContext,
): Array<readonly [string, Set<string>]> {
  const modules = context.allModules.length > 0 ? context.allModules : context.modules;
  const lookup: Array<readonly [string, Set<string>]> = [];
  for (const entry of modules) {
    const modId = String(entry["id"] ?? "");
    if (!modId) continue;
    const modKey = String(entry["module"] ?? "").trim();
    const aliases = new Set<string>([modId, moduleName(entry)].filter(Boolean));
    if (modKey) {
      aliases.add(modKey);
      const info = modulePrdAliases(root, modKey);
      for (const a of info.targetAliases) aliases.add(a);
    }
    lookup.push([modId, new Set([...aliases].filter(Boolean))]);
  }
  return lookup;
}

function resolveH3ModuleId(
  h3Title: string,
  lookup: readonly (readonly [string, Set<string>])[],
): string | null {
  const clean = h3Title.replace(/^\d+(?:\.\d+)*\s+/, "").trim();
  if (!clean) return null;
  for (const [modId, aliases] of lookup) {
    if (aliases.has(clean)) return modId;
  }
  const hits = lookup.filter(([, aliases]) => titleMatchesAliases(clean, aliases)).map(([modId]) => modId);
  return hits.length === 1 ? (hits[0] ?? null) : null;
}

interface PageAcceptanceRange {
  readonly title: string;
  readonly start: number;
  readonly end: number;
  readonly acceptance: { readonly start: number; readonly end: number } | null;
}

function pageAcceptanceRanges(
  content: string,
  headings: readonly MarkdownHeading[],
  pagesByModule: ReadonlyMap<string, readonly string[]>,
  collidingKeys: ReadonlySet<string>,
  lookup: readonly (readonly [string, Set<string>])[],
): PageAcceptanceRange[] {
  const totalLines = splitLines(content).length;
  const out: PageAcceptanceRange[] = [];
  let currentModId: string | null = null;
  const allRaw: Array<readonly [string, string]> = [];
  for (const [mid, names] of pagesByModule) {
    for (const rawP of names) allRaw.push([mid, rawP]);
  }
  for (let i = 0; i < headings.length; i += 1) {
    const h = headings[i];
    if (!h) continue;
    if (h.level <= 2) { currentModId = null; continue; }
    if (h.level === 3) { currentModId = resolveH3ModuleId(h.title, lookup); continue; }
    if (h.level !== 4) continue;
    const pname = h.title.replace(/^\d+\.\d+\.\d+\s+/, "").trim();
    let matched = false;
    const modId = currentModId;
    const modPages = modId ? pagesByModule.get(modId) : undefined;
    if (modId && modPages) {
      const candKey = pageMatchKey(pname, modId, collidingKeys);
      matched = Boolean(candKey) && modPages.some(
        (rawP) => !hasConflictingPageCodePrefix(pname, rawP) && pageMatchKey(rawP, modId, collidingKeys) === candKey,
      );
    } else {
      const candStripped = normalizePageMatchKey(pname, true);
      const candRaw = normalizePageMatchKey(pname, false);
      matched = allRaw.some(([mid, rawP]) => {
        if (hasConflictingPageCodePrefix(pname, rawP)) return false;
        const exp = pageMatchKey(rawP, mid, collidingKeys);
        return Boolean(exp) && (exp === candRaw || exp === candStripped);
      });
    }
    if (!matched) continue;
    const pageEnd = headingScopeEnd(headings, i, totalLines) + 1;
    let accIdx = -1;
    for (let j = i + 1; j < headings.length; j += 1) {
      const nh = headings[j];
      if (!nh || nh.line >= pageEnd) break;
      if (nh.title.includes("验收场景")) { accIdx = j; break; }
    }
    if (accIdx < 0) {
      out.push({ title: h.title, start: h.line, end: pageEnd, acceptance: null });
      continue;
    }
    const accH = headings[accIdx];
    if (!accH) {
      out.push({ title: h.title, start: h.line, end: pageEnd, acceptance: null });
      continue;
    }
    const accEnd = headingScopeEnd(headings, accIdx, totalLines) + 1;
    out.push({ title: h.title, start: h.line, end: pageEnd, acceptance: { start: accH.line, end: accEnd } });
  }
  return out;
}

export function checkAcceptanceTables(
  content: string,
  headings: readonly MarkdownHeading[],
  pagesByModule: ReadonlyMap<string, readonly string[]>,
  collidingKeys: ReadonlySet<string>,
  lookup: readonly (readonly [string, Set<string>])[],
): { readonly errors: ScaffoldCheckIssue[]; readonly warnings: ScaffoldCheckIssue[] } {
  const errors: ScaffoldCheckIssue[] = [];
  const warnings: ScaffoldCheckIssue[] = [];
  const tables = parseTables(content, headings);
  for (const page of pageAcceptanceRanges(content, headings, pagesByModule, collidingKeys, lookup)) {
    const acceptance = page.acceptance;
    if (!acceptance) {
      errors.push(makeScaffoldCheckIssue("error", "acceptance_table_missing", `页面“${page.title}”缺少验收场景`));
      continue;
    }
    const pageTables = tables.filter((t) => t.lineOffset >= acceptance.start && t.lineOffset < acceptance.end);
    if (pageTables.length === 0) {
      errors.push(makeScaffoldCheckIssue("error", "acceptance_table_missing", `页面“${page.title}”缺少验收表`));
      continue;
    }
    for (const table of pageTables) {
      if (!table.headers.some((h) => h.includes("场景")) || !table.headers.some((h) => h.includes("预期"))) continue;
      if (table.rows.length === 0) {
        errors.push(makeScaffoldCheckIssue("error", "acceptance_table_empty", `页面“${page.title}”验收表没有数据行`));
        continue;
      }
      const expectedIdx = table.headers.findIndex((h) => h.includes("预期"));
      table.rows.forEach((row, rIdx) => {
        const rowNum = rIdx + 1;
        row.forEach((cell, cIdx) => {
          if (isBadScaffoldValue(cell)) {
            errors.push(
              makeScaffoldCheckIssue("error", "acceptance_cell_invalid", `页面“${page.title}”验收表第 ${rowNum} 行存在空值、占位或禁词`, {
                page: page.title,
                row: rowNum,
                column: cIdx,
              }),
            );
          }
        });
        if (expectedIdx >= 0 && expectedIdx < row.length) {
          const norm = (row[expectedIdx] ?? "").replace(/\s+/g, "");
          if (EMPTY_WORDS.has(norm)) {
            warnings.push(
              makeScaffoldCheckIssue("warning", "acceptance_expected_generic", `页面“${page.title}”验收表第 ${rowNum} 行预期输出过于泛化`, {
                page: page.title,
                row: rowNum,
              }),
            );
          }
        }
      });
    }
  }
  return { errors, warnings };
}

export function resolveModuleLineRange(
  content: string,
  headings: readonly MarkdownHeading[],
  modName: string,
  options: {
    readonly targetAliases?: ReadonlySet<string>;
    readonly otherAliases?: ReadonlySet<string>;
    readonly isDefaultFallback?: boolean;
    readonly designLocked?: boolean;
  } = {},
): LineRange | null {
  const totalLines = splitLines(content).length;
  const h3Items: Array<{ readonly index: number; readonly heading: MarkdownHeading; readonly title: string }> = [];
  for (let i = 0; i < headings.length; i += 1) {
    const h = headings[i];
    if (!h || h.level !== 3) continue;
    const title = h.title.replace(/^\d+(?:\.\d+)*\s+/, "").trim();
    h3Items.push({ index: i, heading: h, title });
    if (title === modName) {
      return [h.line, headingScopeEnd(headings, i, totalLines) + 1];
    }
  }
  const targetAliases = options.targetAliases;
  if (targetAliases && targetAliases.size > 0) {
    const hits = h3Items.filter((item) => titleMatchesAliases(item.title, targetAliases));
    if (hits.length === 1 && hits[0]) {
      return [hits[0].heading.line, headingScopeEnd(headings, hits[0].index, totalLines) + 1];
    }
  }
  if (options.isDefaultFallback === false && options.designLocked && h3Items.length === 1 && h3Items[0]) {
    const single = h3Items[0];
    if (!(options.otherAliases && titleMatchesAliases(single.title, options.otherAliases))) {
      return [single.heading.line, headingScopeEnd(headings, single.index, totalLines) + 1];
    }
  }
  return null;
}
