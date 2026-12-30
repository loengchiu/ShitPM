/**
 * Design 术语表汇聚与只读校验核心（迁自 ir_glossary.py 与 shared_md.py）。
 *
 * 闭环体检第 2 批缺陷：纳入 `contract` 文件，单文件非 UTF-8 仅记录 unreadable 不清空其余术语。
 */

import { basename, extname, resolve } from "node:path";
import type {
  GlossaryDuplicate,
  GlossaryDuplicateLocation,
  GlossaryTerm,
  ProjectGlossary,
} from "../ir/ir-v2.ts";
import {
  DESIGN_ROOT_REL_POSIX,
  isFilePath,
  loadDesignManifest,
  readUtf8Safe,
  resolveWithinRoot,
  toPosixPath,
} from "../lib/index.ts";
import {
  GLOSSARY_EMPTY_ALIAS_PLACEHOLDERS,
  GLOSSARY_HEADERS,
  GLOSSARY_SECTION_NAMES,
  buildAliasMap,
  findAliasHits,
  isGlossaryTable,
  iterAliasScanLines,
  parseGlossaryTerms,
  type GlossaryAliasHit,
  type ParsedGlossaryTerm,
} from "./glossary-parse.ts";

export {
  GLOSSARY_EMPTY_ALIAS_PLACEHOLDERS,
  GLOSSARY_HEADERS,
  GLOSSARY_SECTION_NAMES,
  buildAliasMap,
  findAliasHits,
  isGlossaryTable,
  iterAliasScanLines,
  parseGlossaryTerms,
  type GlossaryAliasHit,
  type ParsedGlossaryTerm,
};

export interface GlossaryCheckError {
  readonly code: string;
  readonly severity: "error";
  readonly message: string;
  readonly file_id?: string | null;
  readonly path?: string | null;
  readonly module?: string | null;
  readonly reason?: string;
  readonly alias?: string;
  readonly canonicals?: readonly string[];
  readonly canonical?: string;
  readonly locations?: readonly GlossaryDuplicateLocation[];
  readonly line?: number;
  readonly column?: number;
  readonly matched_text?: string;
}

export interface GlossaryCheckResult {
  readonly ok: boolean;
  readonly terms: number;
  readonly conflicts: number;
  readonly duplicates: number;
  readonly unreadable: number;
  readonly manifest_error: string | null;
  readonly errors: readonly GlossaryCheckError[];
}

function glossaryModuleKey(entry: { id: string; module?: string | null; path: string; title?: string | null }): string | null {
  if (entry.module && entry.module.trim()) return entry.module.trim();
  if (entry.path && entry.path.trim()) return basename(entry.path, extname(entry.path));
  if (entry.title && entry.title.trim()) return entry.title.trim();
  return entry.id || null;
}

function emptyGlossary(): ProjectGlossary {
  return {
    terms: [],
    canonical_terms: new Set<string>(),
    alias_map: {},
    conflicts: [],
    duplicates: [],
    unreadable: [],
    manifest_error: null,
  };
}

export function collectProjectGlossary(projectRoot: string): ProjectGlossary {
  if (!projectRoot) return emptyGlossary();
  const root = resolve(projectRoot);
  const manifestRes = loadDesignManifest(root);
  if (!manifestRes.ok) {
    return manifestRes.code === "manifest_missing"
      ? emptyGlossary()
      : { ...emptyGlossary(), manifest_error: manifestRes.message };
  }
  const terms: GlossaryTerm[] = [];
  const unreadable: Array<{ file_id: string | null; path: string | null; reason: string }> = [];

  for (const entry of manifestRes.data.files) {
    if (entry.status === "planned") continue;
    if (entry.type !== "system" && entry.type !== "contract" && entry.type !== "module") continue;
    const relPosix = toPosixPath(entry.path.trim());
    const pathCheck = resolveWithinRoot(root, `${DESIGN_ROOT_REL_POSIX}/${relPosix}`);
    if (!pathCheck.ok) {
      unreadable.push({ file_id: entry.id, path: relPosix, reason: `路径非法或越界: ${pathCheck.message}` });
      continue;
    }
    if (!isFilePath(pathCheck.data.absolute)) {
      unreadable.push({ file_id: entry.id, path: relPosix, reason: "登记文件不存在" });
      continue;
    }
    const readRes = readUtf8Safe(pathCheck.data.absolute);
    if (!readRes.ok) {
      unreadable.push({ file_id: entry.id, path: relPosix, reason: `登记文件不可读: ${readRes.message}` });
      continue;
    }
    const scope = entry.type;
    const modName = scope === "module" ? glossaryModuleKey(entry) : null;
    for (const parsed of parseGlossaryTerms(readRes.data)) {
      terms.push({ scope, module: modName, file_id: entry.id, canonical: parsed.canonical, definition: parsed.definition, avoid: [...parsed.avoid], line: parsed.line });
    }
  }

  const canonicalTerms = new Set(terms.map((t) => t.canonical).filter(Boolean));
  const { aliasMap, conflicts } = buildAliasMap(terms);
  const locationsByCanonical = new Map<string, GlossaryDuplicateLocation[]>();
  for (const term of terms) {
    let bucket = locationsByCanonical.get(term.canonical);
    if (!bucket) { bucket = []; locationsByCanonical.set(term.canonical, bucket); }
    bucket.push({ scope: term.scope, module: term.module, file_id: term.file_id, line: term.line });
  }
  const duplicates: GlossaryDuplicate[] = [];
  for (const [canonical, locations] of locationsByCanonical) {
    if (locations.length >= 2) duplicates.push({ canonical, locations });
  }
  return { terms, canonical_terms: canonicalTerms, alias_map: aliasMap, conflicts, duplicates, unreadable, manifest_error: null };
}

function buildGlossaryResult(glossary: ProjectGlossary, errors: readonly GlossaryCheckError[]): GlossaryCheckResult {
  return {
    ok: errors.length === 0,
    terms: glossary.terms.length,
    conflicts: glossary.conflicts.length,
    duplicates: glossary.duplicates.length,
    unreadable: glossary.unreadable.length,
    manifest_error: glossary.manifest_error,
    errors,
  };
}

export function checkDesignGlossary(projectRoot: string): GlossaryCheckResult {
  const glossary = collectProjectGlossary(projectRoot);
  const errors: GlossaryCheckError[] = [];
  if (glossary.manifest_error) {
    errors.push({ code: "glossary_unreadable", severity: "error", message: `术语表不可读：${glossary.manifest_error}`, reason: glossary.manifest_error });
  }
  for (const entry of glossary.unreadable) {
    errors.push({ code: "glossary_unreadable", severity: "error", message: `术语表不可读：${entry.path ?? ""}（${entry.reason}）`, file_id: entry.file_id, path: entry.path, reason: entry.reason });
  }
  for (const conflict of glossary.conflicts) {
    errors.push({ code: "avoid_alias_conflict", severity: "error", message: `术语别名冲突：${conflict.alias} 同时指向 ${conflict.canonicals.join("、")}`, alias: conflict.alias, canonicals: conflict.canonicals });
  }
  for (const dup of glossary.duplicates) {
    const rendered = dup.locations
      .map((item) => item.scope === "module" ? `模块“${item.module ?? ""}”文件 ${item.file_id} 第 ${item.line} 行` : item.scope === "contract" ? `跨模块契约文件 ${item.file_id} 第 ${item.line} 行` : `系统级文件 ${item.file_id} 第 ${item.line} 行`)
      .join("、");
    errors.push({ code: "glossary_duplicate_canonical", severity: "error", message: `规范词“${dup.canonical}”在多个文件重复定义：${rendered}`, canonical: dup.canonical, locations: dup.locations });
  }

  const root = resolve(projectRoot);
  const manifestRes = loadDesignManifest(root);
  if (!manifestRes.ok) return buildGlossaryResult(glossary, errors);
  const unreadablePaths = new Set(glossary.unreadable.map((u) => u.path).filter((p): p is string => Boolean(p)));

  for (const entry of manifestRes.data.files) {
    if (entry.status === "planned") continue;
    if (entry.type !== "system" && entry.type !== "contract" && entry.type !== "module") continue;
    const relPosix = toPosixPath(entry.path.trim());
    if (!relPosix || unreadablePaths.has(relPosix)) continue;
    const pathCheck = resolveWithinRoot(root, `${DESIGN_ROOT_REL_POSIX}/${relPosix}`);
    if (!pathCheck.ok || !isFilePath(pathCheck.data.absolute)) continue;
    const readRes = readUtf8Safe(pathCheck.data.absolute);
    if (!readRes.ok) continue;
    const modName = entry.type === "module" ? glossaryModuleKey(entry) : null;
    const scopeName = entry.type === "module" ? `模块“${modName ?? ""}”` : entry.type === "contract" ? "跨模块契约" : "系统文件";
    for (const hit of findAliasHits(iterAliasScanLines(readRes.data), glossary.alias_map, glossary.canonical_terms)) {
      errors.push({
        code: "glossary_alias_hit",
        severity: "error",
        message: `${scopeName}第 ${hit.line} 行使用了禁用别名“${hit.alias}”，应使用规范词“${hit.canonical}”`,
        file_id: entry.id, path: relPosix, module: modName, line: hit.line, column: hit.column, alias: hit.alias, canonical: hit.canonical, matched_text: hit.matched_text,
      });
    }
  }
  return buildGlossaryResult(glossary, errors);
}
