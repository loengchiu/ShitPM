/**
 * prd-consistency-check 章节定位与角色表识别核心（已拆分结构门禁至 structure-core.ts）。
 */

import {
  cleanPageTitle,
  splitLines,
  stripHeadingNumber,
  type HeadingRange,
  type MarkdownHeading,
  type MarkdownTable,
} from "../../lib/index.ts";
import {
  MODULE_PUBLIC_RULES_HEADING,
  PAGE_BASE_RULES_HEADING,
  PAGE_HEADING_PATTERN,
  PRD_MODULE_SECTION_HEADINGS,
  SECTION_ALIASES,
  STRUCTURE_CONTAINER_HEADINGS,
  escapeRegExp,
  normalizeModuleName,
  type PrdModuleRange,
} from "./types-core.ts";

export function titleMatches(title: string, expected: string): boolean {
  const normalized = stripHeadingNumber(String(title || "")).trim();
  if (normalized === expected) return true;
  return new RegExp(`^${escapeRegExp(expected)}(?:[（(]|\\s|$)`).test(normalized);
}

export function isStructureHeading(title: string): boolean {
  const normalized = stripHeadingNumber(String(title || "")).trim();
  return STRUCTURE_CONTAINER_HEADINGS.some((name) => titleMatches(normalized, name));
}

export function findSectionRange(
  headings: readonly MarkdownHeading[],
  canonical: string,
): HeadingRange | null {
  const aliases = SECTION_ALIASES[canonical] ?? [canonical];
  let best: { line: number; level: number } | null = null;
  for (const h of headings) {
    const titleNoPrefix = stripHeadingNumber(h.title);
    for (const alias of aliases) {
      if (titleNoPrefix.startsWith(alias)) {
        if (!best || h.level < best.level) {
          best = { line: h.line, level: h.level };
        }
        break;
      }
    }
  }
  if (!best) return null;
  let end: number | null = null;
  for (const h of headings) {
    if (h.line > best.line && h.level <= best.level) {
      end = h.line;
      break;
    }
  }
  return { start: best.line, end, level: best.level };
}

export function findMultipleSectionRanges(
  headings: readonly MarkdownHeading[],
  canonicalList: readonly string[],
): HeadingRange[] {
  const ranges: HeadingRange[] = [];
  for (const c of canonicalList) {
    const r = findSectionRange(headings, c);
    if (r) ranges.push(r);
  }
  return ranges;
}

export function findNamedHeadingRangesExact(
  headings: readonly MarkdownHeading[],
  names: readonly string[],
): HeadingRange[] {
  const ranges: HeadingRange[] = [];
  for (let i = 0; i < headings.length; i += 1) {
    const h = headings[i];
    if (!h || !names.some((name) => titleMatches(h.title, name))) continue;
    let end: number | null = null;
    for (let j = i + 1; j < headings.length; j += 1) {
      const nxt = headings[j];
      if (nxt && nxt.level <= h.level) {
        end = nxt.line;
        break;
      }
    }
    ranges.push({ start: h.line, end, level: h.level });
  }
  return ranges;
}

export function tablesInRanges(
  tables: readonly MarkdownTable[],
  ranges: readonly HeadingRange[],
): MarkdownTable[] {
  return tables.filter((t) =>
    ranges.some((r) => r.start <= t.lineOffset && t.lineOffset < (r.end ?? Number.POSITIVE_INFINITY)),
  );
}

export function rangeEnd(headings: readonly MarkdownHeading[], index: number): number | null {
  const heading = headings[index];
  if (!heading) return null;
  for (let i = index + 1; i < headings.length; i += 1) {
    const nxt = headings[i];
    if (nxt && nxt.level <= heading.level) return nxt.line;
  }
  return null;
}

export function directChildHeadings(
  headings: readonly MarkdownHeading[],
  index: number,
): MarkdownHeading[] {
  const heading = headings[index];
  if (!heading) return [];
  const end = rangeEnd(headings, index);
  const out: MarkdownHeading[] = [];
  for (let i = index + 1; i < headings.length; i += 1) {
    const item = headings[i];
    if (!item) continue;
    if (end !== null && item.line >= end) break;
    if (item.level === heading.level + 1) out.push(item);
  }
  return out;
}

export function childNamed(
  headings: readonly MarkdownHeading[],
  parentIndex: number,
  name: string,
): MarkdownHeading | null {
  return directChildHeadings(headings, parentIndex).find((c) => titleMatches(c.title, name)) ?? null;
}

export function headingIndexByLine(headings: readonly MarkdownHeading[], line: number): number | null {
  const idx = headings.findIndex((h) => h.line === line);
  return idx >= 0 ? idx : null;
}

export function tablesUnder(
  headings: readonly MarkdownHeading[],
  tables: readonly MarkdownTable[],
  heading: MarkdownHeading,
): MarkdownTable[] {
  let end: number | null = null;
  for (const item of headings) {
    if (item.line > heading.line && item.level <= heading.level) {
      end = item.line;
      break;
    }
  }
  return tables.filter(
    (t) => heading.line <= t.lineOffset && t.lineOffset < (end ?? Number.POSITIVE_INFINITY),
  );
}

export function isRoleTable(headers: readonly string[]): boolean {
  const cleaned = headers.map((h) => h.trim());
  return cleaned.length >= 2 && (cleaned[0] ?? "").includes("角色");
}

export function roleCapabilityIndex(headers: readonly string[]): number | null {
  const idx = headers.findIndex((h) => h.trim().includes("核心能力"));
  return idx >= 0 ? idx : null;
}

export function findPrdModuleRanges(headings: readonly MarkdownHeading[]): PrdModuleRange[] {
  const moduleRanges: PrdModuleRange[] = [];
  const seenStarts = new Set<number>();
  for (const r of findNamedHeadingRangesExact(headings, PRD_MODULE_SECTION_HEADINGS)) {
    for (const h of headings) {
      if (h.line <= r.start) continue;
      if (r.end !== null && h.line >= r.end) continue;
      if (h.level !== r.level + 1) continue;
      const title = stripHeadingNumber(h.title).trim();
      if (!title || isStructureHeading(title) || seenStarts.has(h.line)) continue;
      let modEnd: number | null = null;
      for (const nxt of headings) {
        if (nxt.line > h.line && nxt.level <= h.level) {
          modEnd = nxt.line;
          break;
        }
      }
      moduleRanges.push({ title, start: h.line, end: modEnd, level: h.level });
      seenStarts.add(h.line);
    }
  }
  if (moduleRanges.length === 0 && !headings.some((h) => h.level <= 2)) {
    for (const h of headings) {
      if (h.level !== 3) continue;
      const title = stripHeadingNumber(h.title).trim();
      if (!title || isStructureHeading(title)) continue;
      let modEnd: number | null = null;
      for (const nxt of headings) {
        if (nxt.line > h.line && nxt.level <= h.level) {
          modEnd = nxt.line;
          break;
        }
      }
      moduleRanges.push({ title, start: h.line, end: modEnd, level: h.level });
    }
  }
  return moduleRanges;
}

export function pageSectionHeadings(headings: readonly MarkdownHeading[]): MarkdownHeading[] {
  const pages: MarkdownHeading[] = [];
  for (const mod of findPrdModuleRanges(headings)) {
    const modIdx = headingIndexByLine(headings, mod.start);
    if (modIdx === null) continue;
    for (const child of directChildHeadings(headings, modIdx)) {
      if (titleMatches(child.title, MODULE_PUBLIC_RULES_HEADING)) continue;
      if (!PAGE_HEADING_PATTERN.test(child.title.trim())) continue;
      pages.push(child);
    }
  }
  return pages;
}

export function pageLeadingKeys(
  headings: readonly MarkdownHeading[],
  pageIndex: number,
  contentLines: readonly string[],
): { readonly values: Record<string, string>; readonly line: number } {
  const baseHeading = childNamed(headings, pageIndex, PAGE_BASE_RULES_HEADING);
  let startLine: number;
  let regionEnd: number | null = null;
  if (baseHeading) {
    startLine = baseHeading.line;
    for (const item of headings) {
      if (item.line > startLine && item.level <= baseHeading.level) {
        regionEnd = item.line;
        break;
      }
    }
  } else {
    const pageHeading = headings[pageIndex];
    startLine = pageHeading?.line ?? 1;
    for (const item of headings) {
      if (item.line > startLine) {
        regionEnd = item.line;
        break;
      }
    }
  }
  const endSlice = regionEnd !== null ? regionEnd - 1 : contentLines.length;
  const region = contentLines.slice(startLine, endSlice);
  const values: Record<string, string> = {};
  const keyPattern = /^\s*(?:[-*]\s*|>\s*)?\*\*(.+?)\*\*\s*[：:]\s*(.*)$/;
  const plainPattern = /^\s*(菜单路径|适用角色|可见数据范围)\s*[：:]\s*(.+)$/;
  const inlinePattern = /\*\*(菜单路径|适用角色|可见数据范围)\*\*\s*[：:]\s*([^*]*)/g;
  for (const line of region) {
    const trimmed = line.trim();
    const m = keyPattern.exec(trimmed);
    if (m && m[1] !== undefined && m[2] !== undefined) {
      const k = m[1].trim();
      if (!(k in values)) values[k] = m[2].trim();
      continue;
    }
    const pm = plainPattern.exec(trimmed);
    if (pm && pm[1] && pm[2] !== undefined) {
      if (!(pm[1] in values)) values[pm[1]] = pm[2].trim();
      continue;
    }
    const rx = new RegExp(inlinePattern.source, "g");
    let im: RegExpExecArray | null;
    while ((im = rx.exec(line)) !== null) {
      if (im[1] && im[2] !== undefined && !(im[1] in values)) {
        values[im[1]] = im[2].trim();
      }
    }
  }
  return { values, line: startLine };
}

export function pageBaseRuleValues(
  headings: readonly MarkdownHeading[],
  content: string,
): Array<readonly [string, Record<string, string>]> {
  const lines = splitLines(content);
  const result: Array<readonly [string, Record<string, string>]> = [];
  for (const ph of pageSectionHeadings(headings)) {
    const pageName = cleanPageTitle(stripHeadingNumber(ph.title).trim());
    const idx = headingIndexByLine(headings, ph.line);
    if (idx === null) continue;
    const { values } = pageLeadingKeys(headings, idx, lines);
    if (Object.keys(values).length > 0) result.push([pageName, values]);
  }
  return result;
}

export function prdPageBodies(
  headings: readonly MarkdownHeading[],
  content: string,
): Record<string, string> {
  const lines = splitLines(content);
  const bodies: Record<string, string> = {};
  for (const ph of pageSectionHeadings(headings)) {
    const name = cleanPageTitle(stripHeadingNumber(ph.title).trim());
    const idx = headingIndexByLine(headings, ph.line);
    if (!name || idx === null) continue;
    const end = rangeEnd(headings, idx);
    const body = lines.slice(ph.line, end !== null ? end - 1 : lines.length).join("\n");
    bodies[name] = name in bodies ? `${bodies[name]}\n${body}` : body;
  }
  return bodies;
}

export function compareModules(
  designModules: readonly string[],
  prdModules: readonly string[],
): { readonly missing: string[]; readonly hallucinated: string[]; readonly matched_count: number } {
  const designSet = new Set(designModules.filter(Boolean).map(normalizeModuleName));
  const prdSet = new Set(prdModules.filter(Boolean).map(normalizeModuleName));
  const matched = [...designSet].filter((m) => prdSet.has(m));
  return {
    missing: [...designSet].filter((m) => !prdSet.has(m)).sort(),
    hallucinated: [...prdSet].filter((m) => !designSet.has(m)).sort(),
    matched_count: matched.length,
  };
}
