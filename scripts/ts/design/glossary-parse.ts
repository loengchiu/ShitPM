/**
 * 术语表解析、别名映射构建与正文扫描匹配原语（自 glossary-core.ts 拆分）。
 *
 * 闭环体检第 2 批缺陷：
 * 1. 过滤 `无`/`—`/`-` 等占位词防禁用别名全篇误报；
 * 2. 收窄整节排除范围至直属术语节正文（至下一个任意层级标题前）。
 */

import type { GlossaryAliasConflict, GlossaryTerm } from "../ir/ir-v2.ts";
import {
  computeFenceFlags,
  isTableSeparatorCells,
  parseHeadings,
  splitLines,
  splitTableRow,
  stripHeadingNumber,
} from "../lib/index.ts";

export const GLOSSARY_HEADERS = ["规范词", "一句话定义", "禁用别名"] as const;

export const GLOSSARY_SECTION_NAMES: ReadonlySet<string> = new Set([
  "术语表",
  "术语定义",
  "术语说明",
  "名词说明",
  "模块术语表",
]);

export const GLOSSARY_EMPTY_ALIAS_PLACEHOLDERS: ReadonlySet<string> = new Set([
  "", "无", "无别名", "暂无", "不适用", "-", "--", "—", "——", "–", "/", "n/a", "na", "none", "null",
]);

export interface ParsedGlossaryTerm {
  readonly canonical: string;
  readonly definition: string;
  readonly avoid: readonly string[];
  readonly line: number;
}

export interface GlossaryAliasHit {
  readonly alias: string;
  readonly canonical: string;
  readonly line: number;
  readonly column: number;
  readonly matched_text: string;
}

export function cleanGlossaryCell(value: string): string {
  return value.replace(/[`*_]/g, "").trim();
}

export function isEmptyAliasToken(token: string): boolean {
  const cleaned = cleanGlossaryCell(token);
  return !cleaned || GLOSSARY_EMPTY_ALIAS_PLACEHOLDERS.has(cleaned.toLowerCase());
}

export function isGlossaryTable(headers: readonly string[]): boolean {
  const cleaned = headers.map(cleanGlossaryCell);
  return GLOSSARY_HEADERS.every((name) => cleaned.includes(name));
}

export function parseGlossaryTerms(content: string): ParsedGlossaryTerm[] {
  const lines = splitLines(content);
  const fences = computeFenceFlags(lines);
  const terms: ParsedGlossaryTerm[] = [];

  let i = 0;
  while (i < lines.length) {
    const trimmed = (lines[i] ?? "").trim();
    if (fences[i] || !trimmed.startsWith("|")) {
      i += 1;
      continue;
    }
    const block: Array<{ lineNo: number; text: string }> = [];
    while (i < lines.length) {
      const cur = (lines[i] ?? "").trim();
      if (fences[i] || !cur.startsWith("|")) break;
      block.push({ lineNo: i + 1, text: cur });
      i += 1;
    }
    if (block.length < 3 || !block[0] || !block[1]) continue;
    const headers = splitTableRow(block[0].text);
    const sepCells = splitTableRow(block[1].text);
    if (!isGlossaryTable(headers) || sepCells.length !== headers.length || !isTableSeparatorCells(sepCells)) continue;
    const cleanedHeaders = headers.map(cleanGlossaryCell);
    const canonicalIdx = cleanedHeaders.indexOf("规范词");
    const definitionIdx = cleanedHeaders.indexOf("一句话定义");
    const avoidIdx = cleanedHeaders.indexOf("禁用别名");
    if (canonicalIdx < 0 || definitionIdx < 0 || avoidIdx < 0) continue;
    for (let r = 2; r < block.length; r += 1) {
      const row = block[r];
      if (!row) continue;
      const cells = splitTableRow(row.text);
      const rawCanonical = cells[canonicalIdx];
      if (rawCanonical === undefined) continue;
      const canonical = cleanGlossaryCell(rawCanonical);
      if (!canonical || GLOSSARY_EMPTY_ALIAS_PLACEHOLDERS.has(canonical.toLowerCase())) continue;
      const definition = cleanGlossaryCell(cells[definitionIdx] ?? "");
      const avoid = (cells[avoidIdx] ?? "")
        .split(/[、,，;；]/)
        .map(cleanGlossaryCell)
        .filter((token) => !isEmptyAliasToken(token));
      terms.push({ canonical, definition, avoid, line: row.lineNo });
    }
  }
  return terms;
}

export function buildAliasMap(terms: readonly Pick<GlossaryTerm, "canonical" | "avoid">[]): {
  aliasMap: Record<string, string>;
  conflicts: GlossaryAliasConflict[];
} {
  const aliasToCanonicals = new Map<string, Set<string>>();
  const canonicals = new Set(terms.map((t) => t.canonical).filter(Boolean));
  for (const term of terms) {
    if (!term.canonical) continue;
    for (const rawAlias of term.avoid) {
      const alias = cleanGlossaryCell(rawAlias);
      if (isEmptyAliasToken(alias)) continue;
      let targets = aliasToCanonicals.get(alias);
      if (!targets) { targets = new Set(); aliasToCanonicals.set(alias, targets); }
      targets.add(term.canonical);
    }
  }
  const conflicts: GlossaryAliasConflict[] = [];
  const aliasMap: Record<string, string> = {};
  for (const [alias, targets] of aliasToCanonicals) {
    if (canonicals.has(alias)) {
      const merged = new Set(targets);
      merged.add(alias);
      conflicts.push({ alias, canonicals: [...merged].sort() });
    } else if (targets.size > 1) {
      conflicts.push({ alias, canonicals: [...targets].sort() });
    } else {
      const only = targets.values().next().value;
      if (typeof only === "string") aliasMap[alias] = only;
    }
  }
  return { aliasMap, conflicts };
}

function glossaryTableLineNumbers(lines: readonly string[], fences: readonly boolean[]): Set<number> {
  const rows = new Set<number>();
  let index = 0;
  while (index < lines.length) {
    const trimmed = (lines[index] ?? "").trim();
    if (fences[index] || !trimmed.startsWith("|")) { index += 1; continue; }
    const start = index;
    const block: string[] = [];
    while (index < lines.length) {
      const cur = (lines[index] ?? "").trim();
      if (fences[index] || !cur.startsWith("|")) break;
      block.push(cur);
      index += 1;
    }
    if (block.length < 2 || !block[0]) continue;
    const headers = splitTableRow(block[0]);
    if (isGlossaryTable(headers) || headers.map(cleanGlossaryCell).includes("禁用别名")) {
      for (let ln = start + 1; ln <= start + block.length; ln += 1) rows.add(ln);
    }
  }
  return rows;
}

function excludedGlossarySectionLines(content: string, totalLines: number): Set<number> {
  const headings = parseHeadings(content);
  const excluded = new Set<number>();
  for (let i = 0; i < headings.length; i += 1) {
    const h = headings[i];
    if (!h || !GLOSSARY_SECTION_NAMES.has(stripHeadingNumber(h.title).trim())) continue;
    const next = headings[i + 1];
    const endLine = next ? next.line - 1 : totalLines;
    for (let ln = h.line; ln <= endLine; ln += 1) excluded.add(ln);
  }
  return excluded;
}

export function iterAliasScanLines(content: string): Array<{ line: number; text: string }> {
  const lines = splitLines(content);
  const fences = computeFenceFlags(lines);
  const glossaryRows = glossaryTableLineNumbers(lines, fences);
  const excludedSections = excludedGlossarySectionLines(content, lines.length);
  const out: Array<{ line: number; text: string }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1;
    const rawLine = lines[i] ?? "";
    if (fences[i] || glossaryRows.has(lineNo) || excludedSections.has(lineNo) || rawLine.trimStart().startsWith(">")) continue;
    out.push({ line: lineNo, text: rawLine.replace(/`[^`]*`/g, (m) => " ".repeat(m.length)) });
  }
  return out;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isLatinTerm(term: string): boolean {
  return /[A-Za-z]/.test(term);
}

function latinRegExp(term: string): RegExp {
  return new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(term)}(?![A-Za-z0-9_])`, "gi");
}

function maskCanonicals(text: string, canonicals: readonly string[]): string {
  let masked = text;
  for (const canonical of [...canonicals].sort((a, b) => b.length - a.length)) {
    if (!canonical) continue;
    masked = isLatinTerm(canonical)
      ? masked.replace(latinRegExp(canonical), (m) => " ".repeat(m.length))
      : masked.replaceAll(canonical, " ".repeat(canonical.length));
  }
  return masked;
}

export function findAliasHits(
  scanLines: readonly { line: number; text: string }[],
  aliasMap: Readonly<Record<string, string>>,
  canonicalTerms: ReadonlySet<string>,
): GlossaryAliasHit[] {
  const canonicals = [...canonicalTerms].filter(Boolean);
  const hits: GlossaryAliasHit[] = [];
  for (const { line, text } of scanLines) {
    const masked = maskCanonicals(text, canonicals);
    for (const [alias, canonical] of Object.entries(aliasMap)) {
      if (!alias || isEmptyAliasToken(alias) || alias === canonical || canonicalTerms.has(alias)) continue;
      if (isLatinTerm(alias)) {
        const re = latinRegExp(alias);
        let match: RegExpExecArray | null;
        while ((match = re.exec(masked)) !== null) {
          hits.push({ alias, canonical, line, column: match.index + 1, matched_text: match[0] });
        }
      } else {
        let fromIdx = 0;
        while (true) {
          const foundIdx = masked.indexOf(alias, fromIdx);
          if (foundIdx === -1) break;
          hits.push({ alias, canonical, line, column: foundIdx + 1, matched_text: alias });
          fromIdx = foundIdx + alias.length;
        }
      }
    }
  }
  return hits;
}
