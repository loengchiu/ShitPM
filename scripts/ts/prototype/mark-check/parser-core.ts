/**
 * `prototype-mark-check` notes.md 解析与模块范围判定核心。
 */

import { compileIndex, loadVerifiedIndex, resolvePageProjection } from "../../design/index.ts";
import {
  hasConflictingPageCodePrefix,
  isPlainRecord,
  modulePrdAliases,
  normalizePageMatchKey,
  splitLines,
  stripPageCodePrefix,
} from "../../lib/index.ts";
import {
  CATEGORY_ORDER,
  cleanAnchorValue,
  type MarkCheckAnchor,
  type MarkCheckIssue,
  type ParsedNoteEntry,
  type ParsedRouteEntry,
} from "./types-core.ts";

const ENTRY_RE = /^(\d+)\s+([^\s]+)\s+(field|input|action|page)(?:\s+([^\s]+))?$/;

function isAnchor(val: string): val is MarkCheckAnchor {
  return val === "field" || val === "input" || val === "action" || val === "page";
}

export function parseNotesForCheck(text: string): {
  readonly entries: ParsedNoteEntry[];
  readonly errors: MarkCheckIssue[];
  readonly warnings: MarkCheckIssue[];
} {
  const cleaned = text.replace(/<!--[\s\S]*?-->/g, (m) => "\n".repeat((m.match(/\n/g) ?? []).length));
  const entries: ParsedNoteEntry[] = [];
  const errors: MarkCheckIssue[] = [];
  const warnings: MarkCheckIssue[] = [];
  let currentPage = "";
  let currentEntry: ParsedNoteEntry | null = null;
  let currentCategory: string | null = null;
  const seenIds = new Map<string, number>();
  let pageHeadingLine = 0;

  const lines = splitLines(cleaned);
  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1;
    const line = (lines[i] ?? "").trim();
    if (!line) continue;
    if (line.startsWith("# ")) {
      currentPage = line.slice(2).trim();
      currentEntry = null;
      currentCategory = null;
      pageHeadingLine = lineNo;
      if (!currentPage) errors.push({ code: "notes_page_empty", message: "页面标题为空", line: lineNo });
      continue;
    }
    if (line.startsWith("## ")) {
      currentCategory = null;
      const rest = line.slice(3).trim();
      if (!currentPage) {
        errors.push({ code: "notes_entry_without_page", message: `条目“${rest}”缺少所属页面标题`, line: lineNo });
        currentEntry = null;
        continue;
      }
      const match = ENTRY_RE.exec(rest);
      if (!match?.[1] || !match[2] || !match[3] || !isAnchor(match[3])) {
        errors.push({
          code: "notes_entry_format",
          message: `标题格式异常“${rest}”，应为 3 段「编号 控件名 锚点」或 4 段「编号 控件名 锚点 区块或弹窗名」`,
          line: lineNo,
          page: currentPage,
        });
        currentEntry = null;
        continue;
      }
      const entryId = match[1];
      const label = match[2];
      const anchor = match[3];
      const scope = match[4] ?? "";
      if (Number.parseInt(entryId, 10) <= 0) {
        errors.push({ code: "notes_id_invalid", message: `编号必须为正整数，实际“${entryId}”`, line: lineNo, page: currentPage });
      }
      const firstLine = seenIds.get(entryId);
      if (firstLine !== undefined) {
        errors.push({ code: "notes_id_duplicate", message: `编号 ${entryId} 重复，首次出现在第 ${firstLine} 行`, line: lineNo, page: currentPage });
      } else {
        seenIds.set(entryId, lineNo);
      }
      currentEntry = {
        id: entryId,
        label: cleanAnchorValue(label),
        anchor,
        scope: cleanAnchorValue(scope),
        page: currentPage,
        line: lineNo,
        page_line: pageHeadingLine,
        categories: [],
        items: 0,
      };
      entries.push(currentEntry);
      continue;
    }
    if (line.startsWith("### ")) {
      const category = line.slice(4).trim();
      if (!currentEntry) {
        errors.push({
          code: "notes_category_without_entry",
          message: `类别“${category}”缺少所属控件标题`,
          line: lineNo,
          ...(currentPage ? { page: currentPage } : {}),
        });
        currentCategory = null;
        continue;
      }
      const catIdx = CATEGORY_ORDER.indexOf(category as (typeof CATEGORY_ORDER)[number]);
      if (catIdx === -1) {
        errors.push({ code: "notes_category_unknown", message: `未知类别“${category}”，只允许口径、权限、流转、校验、结果`, line: lineNo, page: currentPage });
        currentCategory = null;
        continue;
      }
      if (currentEntry.categories.includes(category)) {
        errors.push({ code: "notes_category_duplicate", message: `同一控件重复出现类别“${category}”`, line: lineNo, page: currentPage });
      } else if (currentEntry.categories.length > 0) {
        const lastCat = currentEntry.categories.at(-1) ?? "";
        const lastIdx = CATEGORY_ORDER.indexOf(lastCat as (typeof CATEGORY_ORDER)[number]);
        if (catIdx < lastIdx) {
          errors.push({
            code: "notes_category_order",
            message: `类别顺序必须为口径、权限、流转、校验、结果，实际“${category}”排在“${lastCat}”之后`,
            line: lineNo,
            page: currentPage,
          });
        }
      }
      currentEntry.categories.push(category);
      currentCategory = category;
      continue;
    }
    if (line.startsWith("- ")) {
      const item = line.slice(2).trim();
      if (!currentEntry || !currentCategory) {
        errors.push({
          code: "notes_item_unowned",
          message: `悬空条目“${item.slice(0, 32)}”`,
          line: lineNo,
          ...(currentPage ? { page: currentPage } : {}),
        });
        continue;
      }
      if (item) currentEntry.items += 1;
      continue;
    }
    errors.push({
      code: "notes_unrecognized_line",
      message: `无法识别的内容“${line.slice(0, 40)}”（notes.md 正文与 prose 块内条目均须以「- 」开头并归属「### 类别」）`,
      line: lineNo,
      ...(currentPage ? { page: currentPage } : {}),
    });
  }

  for (const entry of entries) {
    if (entry.items === 0) {
      warnings.push({
        code: "notes_entry_without_items",
        message: `条目 ${entry.id}“${entry.label}”没有任何规则条目`,
        line: entry.line,
        page: entry.page,
      });
    }
  }
  return { entries, errors, warnings };
}

export function notesLineToPage(notesText: string): Array<readonly [number, string]> {
  const pages: Array<readonly [number, string]> = [];
  const lines = splitLines(notesText);
  for (let i = 0; i < lines.length; i += 1) {
    const stripped = (lines[i] ?? "").trim();
    if (stripped.startsWith("# ")) pages.push([i + 1, stripped.slice(2).trim()]);
  }
  return pages;
}

export function pageAtLine(pageLines: readonly (readonly [number, string])[], lineNo: number | null | undefined): string {
  if (!lineNo || lineNo <= 0) return "";
  let current = "";
  for (const [start, title] of pageLines) {
    if (start <= lineNo) current = title;
    else break;
  }
  return current;
}

export function resolveMarkCheckModuleScope(
  projectRoot: string,
  routes: readonly ParsedRouteEntry[],
  moduleName: string,
): { readonly pageKeys: Set<string> | null; readonly titles: Set<string> | null; readonly error: string | null } {
  const modClean = moduleName.trim();
  if (!modClean) return { pageKeys: null, titles: null, error: "--module 不能为空白；请传入有效模块名" };

  const aliasesInfo = modulePrdAliases(projectRoot, modClean);
  const allMods = aliasesInfo.allModules;
  const targetAliases = new Set<string>([modClean]);
  const matchedModIds = new Set<string>();
  const designMode = allMods.length > 0;

  if (designMode) {
    if (aliasesInfo.matchedEntry) {
      matchedModIds.add(aliasesInfo.matchedEntry.id);
      for (const a of aliasesInfo.targetAliases) targetAliases.add(a);
    } else {
      for (const item of allMods) {
        if (modClean === item.id || modClean === item.module || item.aliases.has(modClean)) {
          matchedModIds.add(item.id);
          if (item.module) targetAliases.add(item.module);
          for (const a of item.aliases) targetAliases.add(a);
        }
      }
    }
    if (matchedModIds.size === 0) return { pageKeys: null, titles: null, error: `未知模块：${modClean}` };
  }

  const targetPageKeys = new Set<string>();
  const targetRawNames = new Set<string>();
  const targetNormNames = new Set<string>();
  if (designMode) {
    const verified = loadVerifiedIndex(projectRoot);
    let idx: Record<string, unknown> | null = verified.index;
    if (!idx || verified.error) {
      const compiled = compileIndex(projectRoot);
      idx = compiled.ok ? compiled.data : null;
    }
    if (idx && Array.isArray(idx["pages"])) {
      for (const p of idx["pages"]) {
        if (!isPlainRecord(p)) continue;
        const srcId = String(p["source_file_id"] ?? "");
        if (!matchedModIds.has(srcId)) continue;
        const proj = resolvePageProjection(p, srcId);
        const pk = proj.page_key.trim().toLowerCase();
        const pname = String(p["name"] ?? "").trim();
        if (pk) targetPageKeys.add(pk);
        if (pname) {
          targetRawNames.add(pname);
          targetNormNames.add(normalizePageMatchKey(pname, true));
        }
      }
    }
  }

  const targetTitles = new Set<string>();
  const matchedRouteKeys = new Set<string>();
  for (const route of routes) {
    const rPage = (route.page ?? "").trim();
    const rTitle = route.title.trim();
    const rMod = (route.module ?? "").trim();
    let matched = false;
    if (designMode) {
      if (rPage && targetPageKeys.has(rPage.toLowerCase())) matched = true;
      if (!matched && rTitle) {
        const rNorm = normalizePageMatchKey(rTitle, true);
        if (
          rNorm &&
          targetNormNames.has(rNorm) &&
          [...targetRawNames].some((dn) => normalizePageMatchKey(dn, true) === rNorm && !hasConflictingPageCodePrefix(rTitle, dn))
        ) {
          matched = true;
        }
      }
      if (!matched && rMod && targetAliases.has(rMod)) matched = true;
    } else {
      matched = Boolean(rMod && targetAliases.has(rMod));
    }
    if (matched) {
      if (rPage) matchedRouteKeys.add(rPage.toLowerCase());
      if (rTitle) {
        targetTitles.add(rTitle);
        targetTitles.add(stripPageCodePrefix(rTitle));
      }
    }
  }
  if (!designMode && targetTitles.size === 0) {
    return { pageKeys: null, titles: null, error: `未知模块（无匹配路由）：${modClean}` };
  }
  return { pageKeys: new Set([...targetPageKeys, ...matchedRouteKeys]), titles: targetTitles, error: null };
}

export function titleInScope(title: string, targetTitles: ReadonlySet<string>): boolean {
  if (!title) return false;
  if (targetTitles.has(title)) return true;
  const stripped = stripPageCodePrefix(title);
  const norm = normalizePageMatchKey(title, true);
  for (const t of targetTitles) {
    if (hasConflictingPageCodePrefix(title, t)) continue;
    if (stripped === stripPageCodePrefix(t) || (norm && norm === normalizePageMatchKey(t, true))) return true;
  }
  return false;
}
