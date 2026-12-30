/**
 * `prototype-consistency-check` 页面锚点冲突与缺锚点扫描核心。
 */

import { readdirSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";
import { resolvePageProjection } from "../../design/index.ts";
import {
  generatedPageAnchorRecords,
  generatedPageBundlesFor,
  hasConflictingPageCodePrefix,
  isDirPath,
  isFilePath,
  isPlainRecord,
  normalizePageMatchKey,
  readUtf8Safe,
  toPosixPath,
} from "../../lib/index.ts";
import { relativeSourcePath } from "./js-parser-core.ts";
import {
  ANCHOR_ATTRS,
  EXCLUDED_DIRS,
  FIXTURE_SOURCE_PREFIXES,
  VOID_TAGS,
  makeConflictItem,
  stripJsComments,
  type ConsistencyConflictItem,
  type HtmlAnchorRecord,
  type ParsedProtoRoute,
} from "./types-core.ts";

const HTML_TAG_RE = /<(\/?)([A-Za-z][A-Za-z0-9:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/gs;
const HTML_ATTR_RE = /([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*"([^"]*)"/g;

function countLines(text: string, end: number): number {
  let c = 1;
  for (let i = 0; i < end && i < text.length; i += 1) if (text[i] === "\n") c += 1;
  return c;
}

export function scanHtmlAnchors(rawText: string): HtmlAnchorRecord[] {
  const text = rawText.replaceAll('\\"', '"');
  const records: HtmlAnchorRecord[] = [];
  const stack: Array<readonly [string, string | null]> = [];
  const currentScope = (): string => {
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      const sc = stack[i]?.[1];
      if (sc) return sc;
    }
    return "__page__";
  };

  for (const match of text.matchAll(HTML_TAG_RE)) {
    const closing = Boolean(match[1]);
    const tag = (match[2] ?? "").toLowerCase();
    const attrsText = match[3] ?? "";
    const selfClosing = Boolean(match[4]);
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i]?.[0] === tag) { stack.splice(i); break; }
      }
      continue;
    }
    const attrs = new Map<string, string>();
    for (const am of attrsText.matchAll(HTML_ATTR_RE)) {
      if (am[1]) attrs.set(am[1].toLowerCase(), am[2] ?? "");
    }
    const scopeAtTag = currentScope();
    const lineNo = countLines(text, match.index ?? 0);
    const inTableBody = tag === "td" || tag === "dd" || stack.some(([item]) => item === "td" || item === "dd");
    const ownScope = (attrs.get("data-mark-scope") ?? "").trim();
    for (const [attrName, kind] of Object.entries(ANCHOR_ATTRS)) {
      const rawVal = attrs.get(attrName);
      if (rawVal === undefined) continue;
      const value = rawVal.trim();
      records.push({
        kind,
        value,
        element: tag,
        scope: ownScope || scopeAtTag,
        dynamic: value.includes("${"),
        in_table_body: inTableBody,
        line: lineNo,
      });
    }
    if (!selfClosing && !VOID_TAGS.has(tag)) stack.push([tag, ownScope || null]);
  }
  return records;
}

function pageAnchorSources(protoSrc: string, pageFile: string, clean: string): Array<readonly [string, string]> {
  const sources: Array<readonly [string, string]> = [[pageFile, clean]];
  for (const entry of generatedPageBundlesFor(protoSrc, pageFile, clean)) {
    if (!entry.raw) throw new Error(`生成页面源码无法读取: ${entry.path}`);
    const kind = entry.bundle.kind;
    const recs = generatedPageAnchorRecords(entry.bundle);
    if ((kind === "spec" || kind === "generated") && recs.length > 0) continue;
    if (kind === "meta") continue;
    sources.push([entry.path, stripJsComments(entry.raw)]);
  }
  return sources;
}

function pageMetadataAnchors(
  protoSrc: string,
  pageFile: string,
  clean: string,
  includeMeta: boolean,
): Array<readonly [string, ReturnType<typeof generatedPageAnchorRecords>[number]]> {
  const out: Array<readonly [string, ReturnType<typeof generatedPageAnchorRecords>[number]]> = [];
  for (const entry of generatedPageBundlesFor(protoSrc, pageFile, clean)) {
    const kind = entry.bundle.kind;
    if (kind !== "spec" && kind !== "generated" && !(includeMeta && kind === "meta")) continue;
    for (const item of generatedPageAnchorRecords(entry.bundle)) out.push([entry.path, item]);
  }
  return out;
}

function scanAnchorAttributeStrings(rawText: string): Set<string> {
  const text = rawText.replaceAll('\\"', '"');
  const kinds = new Set<string>();
  for (const m of text.matchAll(/data-(field|operation|(?:spm-)?state)\s*=\s*"([^"]+)"/g)) {
    if ((m[2] ?? "").includes("${")) continue;
    kinds.add(m[1] === "spm-state" ? "state" : (m[1] ?? ""));
  }
  return kinds;
}

function walkPageFiles(dir: string): string[] {
  if (!isDirPath(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (EXCLUDED_DIRS.has(entry.name)) continue;
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkPageFiles(abs));
    else if (entry.isFile() && /\.(js|mjs|html)$/i.test(entry.name)) out.push(abs);
  }
  return out;
}

export function scanPageAnchorConflicts(
  protoSrc: string,
  root: string,
  allowedPageKeys: ReadonlySet<string> | null,
): { readonly conflicts: ConsistencyConflictItem[]; readonly oosConflicts: ConsistencyConflictItem[] } {
  const pagesDir = join(protoSrc, "pages");
  if (!isDirPath(pagesDir)) return { conflicts: [], oosConflicts: [] };
  const conflicts: ConsistencyConflictItem[] = [];
  const oosConflicts: ConsistencyConflictItem[] = [];

  for (const filePath of walkPageFiles(pagesDir)) {
    const relSrc = toPosixPath(relative(protoSrc, filePath));
    if (FIXTURE_SOURCE_PREFIXES.some((prefix) => relSrc.startsWith(prefix))) continue;
    const readRes = readUtf8Safe(filePath);
    if (!readRes.ok) throw new Error(`业务页面源码无法读取: ${filePath}: ${readRes.message}`);
    const clean = stripJsComments(readRes.data);
    const relRoot = relativeSourcePath(filePath, root);
    const stem = basename(filePath, extname(filePath)).toLowerCase();
    const bucket = allowedPageKeys !== null && !allowedPageKeys.has(stem) ? oosConflicts : conflicts;

    const records: HtmlAnchorRecord[] = [];
    for (const [srcPath, srcClean] of pageAnchorSources(protoSrc, filePath, clean)) {
      const srcRel = relativeSourcePath(srcPath, root);
      for (const rec of scanHtmlAnchors(srcClean)) records.push({ ...rec, source: srcRel });
    }
    for (const [genPath, item] of pageMetadataAnchors(protoSrc, filePath, clean, false)) {
      records.push({
        kind: item.kind,
        value: item.value,
        scope: item.scope,
        element: item.element,
        dynamic: false,
        in_table_body: item.in_table_body,
        line: 1,
        source: relativeSourcePath(genPath, root),
      });
    }

    const seen = new Map<string, HtmlAnchorRecord>();
    for (const rec of records) {
      if (rec.kind === "page") {
        bucket.push(
          makeConflictItem("manual_data_page", "业务页面禁止手写 data-page（只能由路由壳层唯一输出）", {
            entity_type: "anchor",
            name: "data-page",
            source: rec.source ?? relRoot,
            extra: { line: rec.line, value: rec.value },
          }),
        );
        continue;
      }
      if (rec.kind === "mark-scope" || rec.dynamic || rec.in_table_body || !rec.value) continue;
      const key = `${rec.scope}\0${rec.kind}\0${rec.value}`;
      const prev = seen.get(key);
      if (!prev) { seen.set(key, rec); continue; }
      bucket.push(
        makeConflictItem(
          "duplicate_anchor_in_scope",
          `同一 [data-mark-scope]“${rec.scope}”内 ${rec.kind} 锚点“${rec.value}”重复`,
          {
            entity_type: "anchor",
            name: rec.value,
            source: relRoot,
            extra: {
              scope: rec.scope,
              anchor: rec.kind,
              line: rec.line,
              previous_line: prev.line,
              previous_source: prev.source,
            },
          },
        ),
      );
    }
  }
  return { conflicts, oosConflicts };
}

function pageFileForRoute(protoSrc: string, route: ParsedProtoRoute): string | null {
  const pageName = (route.page ?? route.component ?? "").trim();
  if (!pageName) return null;
  for (const subdir of [join(protoSrc, "pages"), join(protoSrc, "pages", "demo")]) {
    for (const suffix of [".js", ".mjs", ".html"]) {
      const cand = join(subdir, `${pageName}${suffix}`);
      if (isFilePath(cand)) return cand;
    }
  }
  return null;
}

function matchDesignPageEntry(
  title: string,
  pageKey: string | null,
  indexPages: ReadonlyMap<string, Record<string, unknown>>,
  indexByKey: ReadonlyMap<string, Record<string, unknown>>,
): Record<string, unknown> | null {
  if (pageKey) {
    const byK = indexByKey.get(pageKey.toLowerCase());
    if (byK) return byK;
  }
  const byTitle = indexPages.get(title);
  if (byTitle) return byTitle;
  const norm = normalizePageMatchKey(title, true);
  if (norm) {
    for (const [name, pdata] of indexPages) {
      if (hasConflictingPageCodePrefix(title, name)) continue;
      if (normalizePageMatchKey(name, true) === norm) return pdata;
    }
  }
  return null;
}

export function scanMissingPageAnchors(
  protoSrc: string,
  routes: readonly ParsedProtoRoute[],
  index: Readonly<Record<string, unknown>>,
  root: string,
  allowedPageKeys: ReadonlySet<string> | null,
): { readonly conflicts: ConsistencyConflictItem[]; readonly oosConflicts: ConsistencyConflictItem[] } {
  const rawPages = Array.isArray(index["pages"]) ? index["pages"].filter(isPlainRecord) : [];
  const indexPages = new Map<string, Record<string, unknown>>();
  const indexByKey = new Map<string, Record<string, unknown>>();
  for (const p of rawPages) {
    const pname = String(p["name"] ?? "").trim();
    if (pname) indexPages.set(pname, p);
    const proj = resolvePageProjection(p, String(p["source_file_id"] ?? ""));
    const pk = proj.page_key.trim().toLowerCase();
    if (pk) indexByKey.set(pk, p);
  }

  const conflicts: ConsistencyConflictItem[] = [];
  const oosConflicts: ConsistencyConflictItem[] = [];
  const seen = new Set<string>();

  for (const route of routes) {
    if (route.path === "*") continue;
    const title = (route.title ?? "").trim();
    const rPage = route.page ?? route.component;
    const pageData = matchDesignPageEntry(title, rPage, indexPages, indexByKey);
    if (!pageData) continue;
    const blocks = Array.isArray(pageData["blocks"]) ? pageData["blocks"].filter(isPlainRecord) : [];
    const expectedFields = new Set<string>();
    const expectedOps = new Set<string>();
    for (const b of blocks) {
      const fields = Array.isArray(b["fields"]) ? b["fields"].filter(isPlainRecord) : [];
      for (const f of fields) {
        const fn = String(f["name"] ?? "").trim();
        if (fn) expectedFields.add(fn);
      }
      const ops = Array.isArray(b["operations"]) ? b["operations"].filter(isPlainRecord) : [];
      for (const o of ops) {
        const on = String(o["name"] ?? "").trim();
        if (on) expectedOps.add(on);
      }
    }
    if (expectedFields.size === 0 && expectedOps.size === 0) continue;
    const pageFile = pageFileForRoute(protoSrc, route);
    if (!pageFile) continue;
    const relSrc = toPosixPath(relative(protoSrc, pageFile));
    if (FIXTURE_SOURCE_PREFIXES.some((prefix) => relSrc.startsWith(prefix))) continue;
    const readRes = readUtf8Safe(pageFile);
    if (!readRes.ok) throw new Error(`业务页面源码无法读取: ${pageFile}: ${readRes.message}`);
    const clean = stripJsComments(readRes.data);
    const kinds = new Set<string>();
    for (const [, srcClean] of pageAnchorSources(protoSrc, pageFile, clean)) {
      for (const rec of scanHtmlAnchors(srcClean)) if (!rec.dynamic) kinds.add(rec.kind);
      for (const k of scanAnchorAttributeStrings(srcClean)) kinds.add(k);
    }
    for (const [, item] of pageMetadataAnchors(protoSrc, pageFile, clean, true)) {
      kinds.add(item.kind);
    }
    const relRoot = relativeSourcePath(pageFile, root);
    const stem = basename(pageFile, extname(pageFile)).toLowerCase();
    const bucket = allowedPageKeys !== null && !allowedPageKeys.has(stem) ? oosConflicts : conflicts;
    const checks: ReadonlyArray<readonly [string, ReadonlySet<string>, string]> = [
      ["field", expectedFields, "字段"],
      ["operation", expectedOps, "操作"],
    ];
    for (const [kind, expected, label] of checks) {
      if (expected.size === 0 || kinds.has(kind)) continue;
      const key = `${relSrc}\0${kind}`;
      if (seen.has(key)) continue;
      seen.add(key);
      bucket.push(
        makeConflictItem(
          "missing_page_anchor",
          `页面“${title}”在 Design 中声明了${label}，但页面模块没有对应的 ${label}锚点`,
          {
            entity_type: "anchor",
            name: label,
            source: relRoot,
            extra: { page: title, anchor: kind, expected: [...expected].sort() },
          },
        ),
      );
    }
  }
  return { conflicts, oosConflicts };
}
