/**
 * `prototype-inspect` 术语表加载、模块范围解析与 notes.md 条目计数核心。
 *
 * 进程内直接 `import` `scripts/ts/design/index.ts` 与 `scripts/ts/lib/index.ts`，
 * 彻底消灭原 `prototype-inspect.mjs:505-558` 的 `execFileSync(PYTHON_BIN)`。
 */

import { join, resolve } from "node:path";
import {
  collectProjectGlossary,
  compileIndex,
  findAliasHits,
  loadVerifiedIndex,
  resolvePageProjection,
} from "../../design/index.ts";
import {
  DESIGN_ROOT_REL_POSIX,
  hasConflictingPageCodePrefix,
  isFilePath,
  isPlainRecord,
  loadDesignManifest,
  modulePrdAliases,
  normalizePageMatchKey,
  readUtf8Safe,
  resolveWithinRoot,
  splitLines,
} from "../../lib/index.ts";

export interface InspectGlossaryData {
  readonly canonicals: readonly string[];
  readonly aliasMap: Readonly<Record<string, string>>;
  readonly errors: readonly string[];
}

export interface GlossaryAliasHitItem {
  readonly alias: string;
  readonly canonical: string;
  readonly matched: string;
}

export interface InspectModuleScope {
  readonly designMode: boolean;
  readonly pageKeysSet: ReadonlySet<string>;
  readonly rawNames: readonly string[];
  readonly normNamesSet: ReadonlySet<string>;
  readonly aliasesSet: ReadonlySet<string>;
  readonly error?: string;
}

const MARK_CATEGORIES: ReadonlySet<string> = new Set(["口径", "权限", "流转", "校验", "结果"]);

export function loadProjectGlossary(projectRoot: string): InspectGlossaryData | null {
  const root = resolve(projectRoot);
  const manifestPath = join(root, DESIGN_ROOT_REL_POSIX, "设计集清单.json");
  if (!isFilePath(manifestPath)) return null;
  const manifestRes = loadDesignManifest(root);
  if (!manifestRes.ok) {
    return { canonicals: [], aliasMap: {}, errors: [`设计集清单无法解析：${manifestRes.message}`] };
  }
  const collected = collectProjectGlossary(root);
  const errors: string[] = [];
  if (collected.manifest_error) errors.push(collected.manifest_error);
  for (const u of collected.unreadable) {
    errors.push(`${u.reason}：${u.path ?? u.file_id ?? ""}`.trim());
  }
  if (collected.terms.length === 0 && errors.length === 0) return null;
  return {
    canonicals: [...collected.canonical_terms].sort((a, b) => b.length - a.length),
    aliasMap: collected.alias_map,
    errors,
  };
}

export function findGlossaryAliasHits(
  text: string,
  glossary: InspectGlossaryData | null,
): GlossaryAliasHitItem[] {
  if (!glossary || !text) return [];
  const lines = splitLines(String(text)).map((line, idx) => ({ line: idx + 1, text: line }));
  const canonicalSet = new Set(glossary.canonicals);
  return findAliasHits(lines, glossary.aliasMap, canonicalSet).map((hit) => ({
    alias: hit.alias,
    canonical: hit.canonical,
    matched: hit.matched_text,
  }));
}

export function resolveModuleScope(projectRoot: string, moduleName: string): InspectModuleScope {
  const root = resolve(projectRoot);
  const mod = moduleName.trim();
  const aliasesInfo = modulePrdAliases(root, mod);
  const allMods = aliasesInfo.allModules;
  if (allMods.length === 0) {
    return {
      designMode: false,
      pageKeysSet: new Set(),
      rawNames: [],
      normNamesSet: new Set(),
      aliasesSet: new Set(),
    };
  }
  const matchedIds = new Set<string>();
  const targetAliases = new Set<string>([mod]);
  if (aliasesInfo.matchedEntry) {
    matchedIds.add(aliasesInfo.matchedEntry.id);
    for (const alias of aliasesInfo.targetAliases) targetAliases.add(alias);
  } else {
    for (const item of allMods) {
      if (mod === item.id || mod === item.module || item.aliases.has(mod)) {
        matchedIds.add(item.id);
        if (item.module) targetAliases.add(item.module);
        for (const alias of item.aliases) targetAliases.add(alias);
      }
    }
  }
  if (matchedIds.size === 0) {
    return {
      designMode: true,
      pageKeysSet: new Set(),
      rawNames: [],
      normNamesSet: new Set(),
      aliasesSet: targetAliases,
      error: `未知模块：${mod}`,
    };
  }
  const verified = loadVerifiedIndex(root);
  let idx: Record<string, unknown> | null = verified.index;
  if (!idx || verified.error) {
    const compiled = compileIndex(root);
    idx = compiled.ok ? compiled.data : null;
  }
  const pkeys = new Set<string>();
  const rawNames: string[] = [];
  const normNames = new Set<string>();
  if (idx && Array.isArray(idx["pages"])) {
    for (const rawPage of idx["pages"]) {
      if (!isPlainRecord(rawPage)) continue;
      const sid = String(rawPage["source_file_id"] ?? "");
      if (!matchedIds.has(sid)) continue;
      const proj = resolvePageProjection(rawPage, sid);
      const pk = String(proj["page_key"] ?? "").trim().toLowerCase();
      const pn = String(rawPage["name"] ?? "").trim();
      if (pk) pkeys.add(pk);
      if (pn) {
        rawNames.push(pn);
        normNames.add(normalizePageMatchKey(pn, true));
      }
    }
  }
  return {
    designMode: true,
    pageKeysSet: pkeys,
    rawNames: [...new Set(rawNames)].sort(),
    normNamesSet: normNames,
    aliasesSet: targetAliases,
  };
}

export function routeMatchesScope(
  route: { readonly page: string; readonly title: string; readonly module: string | null },
  scope: InspectModuleScope,
  moduleName: string,
): boolean {
  if (!scope.designMode) {
    return Boolean(route.module && route.module === moduleName);
  }
  const rPage = route.page.trim().toLowerCase();
  if (rPage && scope.pageKeysSet.has(rPage)) return true;
  const rTitle = route.title.trim();
  const rNorm = normalizePageMatchKey(rTitle, true);
  if (rNorm && scope.normNamesSet.has(rNorm)) {
    if (scope.rawNames.some((dn) => normalizePageMatchKey(dn, true) === rNorm && !hasConflictingPageCodePrefix(rTitle, dn))) {
      return true;
    }
  }
  if (route.module && scope.aliasesSet.has(route.module)) return true;
  return false;
}

export function parseNotesEntries(text: string): Map<string, Array<{ items: number }>> {
  const pages = new Map<string, Array<{ items: number }>>();
  let pageName = "";
  let entry: { items: number } | null = null;
  let categoryValid = false;
  for (const raw of splitLines(String(text || "").replace(/<!--[\s\S]*?-->/g, ""))) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("# ")) {
      pageName = line.slice(2).trim();
      entry = null;
      categoryValid = false;
      continue;
    }
    if (line.startsWith("## ")) {
      categoryValid = false;
      const match = /^(\d+)\s+(.+?)\s+(field|input|action|page)(?:\s+(.+))?$/.exec(line.slice(3).trim());
      entry = match && pageName ? { items: 0 } : null;
      if (entry) {
        let list = pages.get(pageName);
        if (!list) {
          list = [];
          pages.set(pageName, list);
        }
        list.push(entry);
      }
      continue;
    }
    if (line.startsWith("### ")) {
      categoryValid = Boolean(entry) && MARK_CATEGORIES.has(line.slice(4).trim());
      continue;
    }
    if (line.startsWith("- ")) {
      const item = line.slice(2).trim();
      if (entry && categoryValid && item) entry.items += 1;
    }
  }
  return pages;
}

export function readNotesAnnotatedPages(prototypeDir: string): Set<string> {
  const resolved = resolveWithinRoot(prototypeDir, "mark/notes.md");
  if (!resolved.ok || !isFilePath(resolved.data.absolute)) return new Set();
  const readRes = readUtf8Safe(resolved.data.absolute);
  if (!readRes.ok) return new Set();
  const notesPages = parseNotesEntries(readRes.data);
  return new Set(
    [...notesPages.entries()]
      .filter(([, list]) => list.some((entry) => entry.items > 0))
      .map(([name]) => name),
  );
}
