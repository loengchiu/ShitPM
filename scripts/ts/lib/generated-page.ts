/**
 * 原型生成页文件（`.spec.js` / `.meta.js` / `.generated.js`）只读解析与锚点抽取公共模块。
 * 迁自 scripts/python/shared_md.py，由 `prototype/` 与 `verify/scaffold/` 共同复用。
 */

import { basename, dirname, join, resolve } from "node:path";
import { isFilePath, isPlainRecord, readUtf8Safe } from "./fs-safe.ts";
import { isSubPath, toPosixPath } from "./paths.ts";

export const PAGE_GENERATED_SUFFIXES = [".spec.js", ".meta.js", ".generated.js"] as const;
export const PAGE_GENERATED_REL_PREFIX = "src/generated/pages/" as const;

const PAGE_IMPORT_RE = /(?:\bfrom\s*|\bimport\s*)["']([^"']+)["']/g;
const PAGE_EXPORT_RE = /\bexport\s+(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*/g;

export type GeneratedPageKind = "spec" | "meta" | "generated" | "other";

export interface GeneratedPageBundle {
  readonly path: string;
  readonly kind: GeneratedPageKind;
  readonly meta: Readonly<Record<string, unknown>>;
  readonly spec: Readonly<Record<string, unknown>>;
  readonly anchors: Readonly<Record<string, unknown>>;
}

export interface GeneratedPageAnchorRecord {
  readonly kind: "field" | "operation" | "state";
  readonly value: string;
  readonly scope: string;
  readonly element: string;
  readonly in_table_body: boolean;
}

/** 从 `src/generated/pages/<key>.(spec|meta|generated).js` 提取页面 key。 */
export function generatedPageKey(rel: string): string | null {
  const value = toPosixPath(String(rel));
  if (!value.startsWith(PAGE_GENERATED_REL_PREFIX)) return null;
  const name = value.slice(PAGE_GENERATED_REL_PREFIX.length);
  if (!name || name.includes("/")) return null;
  for (const suffix of PAGE_GENERATED_SUFFIXES) {
    if (name.endsWith(suffix)) return name.slice(0, -suffix.length);
  }
  return null;
}

/** 读取页面模块的静态 import，返回其引用的生成页文件（按出现顺序去重，严格限定在 generated/pages 内）。 */
export function importedGeneratedPageFiles(
  protoSrc: string,
  pageFile: string,
  cleanSource?: string,
): string[] {
  let source = cleanSource;
  if (source === undefined) {
    const readRes = readUtf8Safe(pageFile);
    if (!readRes.ok) return [];
    source = readRes.data;
  }
  const allowedRoot = resolve(protoSrc, "generated", "pages");
  const result: string[] = [];
  const seen = new Set<string>();
  PAGE_IMPORT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PAGE_IMPORT_RE.exec(source)) !== null) {
    const spec = (match[1] ?? "").trim();
    if (!PAGE_GENERATED_SUFFIXES.some((sfx) => spec.endsWith(sfx))) continue;
    if (!spec.startsWith("./") && !spec.startsWith("../")) continue;
    const target = resolve(dirname(pageFile), spec);
    if (!isSubPath(allowedRoot, target)) continue;
    if (!seen.has(target)) {
      seen.add(target);
      result.push(target);
    }
  }
  return result;
}

function scanJsonObjectEnd(source: string, start: number): number | null {
  if (source[start] !== "{") return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return null;
}

/** 从 `.spec.js` / `.meta.js` / `.generated.js` 读取只读 JSON 常量对象（不执行 JS）。 */
export function parseJsExportObject(
  source: string,
  exportName: string,
): Record<string, unknown> | null {
  PAGE_EXPORT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PAGE_EXPORT_RE.exec(source)) !== null) {
    if (match[1] !== exportName) continue;
    let pos = match.index + match[0].length;
    while (pos < source.length && (source[pos] === " " || source[pos] === "\t" || source[pos] === "\r" || source[pos] === "\n")) {
      pos += 1;
    }
    const end = scanJsonObjectEnd(source, pos);
    if (end === null) return null;
    try {
      const parsed: unknown = JSON.parse(source.slice(pos, end));
      return isPlainRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** 读取生成页文件，返回 kind、PAGE_META、PAGE_SPEC 与 anchors。 */
export function readGeneratedPageBundle(filePath: string): GeneratedPageBundle {
  const name = basename(filePath);
  let kind: GeneratedPageKind = "other";
  if (name.endsWith(".spec.js")) kind = "spec";
  else if (name.endsWith(".meta.js")) kind = "meta";
  else if (name.endsWith(".generated.js")) kind = "generated";
  const readRes = readUtf8Safe(filePath);
  const source = readRes.ok ? readRes.data : "";
  const meta = parseJsExportObject(source, "PAGE_META") ?? {};
  const spec = parseJsExportObject(source, "PAGE_SPEC") ?? {};
  const anchors = isPlainRecord(meta["anchors"]) ? meta["anchors"] : {};
  return { path: filePath, kind, meta, spec, anchors };
}

/** 把生成页锚点元数据规范化为统一记录（field / operation / state）。 */
export function generatedPageAnchorRecords(bundle: GeneratedPageBundle): GeneratedPageAnchorRecord[] {
  const records: GeneratedPageAnchorRecord[] = [];
  const specs: ReadonlyArray<readonly [string, "field" | "operation" | "state"]> = [
    ["fields", "field"],
    ["operations", "operation"],
    ["states", "state"],
  ];
  for (const [key, kind] of specs) {
    const items = bundle.anchors[key];
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (!isPlainRecord(item)) continue;
      const value = String(item["value"] ?? "").trim();
      if (!value) continue;
      const scope = String(item["scope"] ?? "__page__").trim() || "__page__";
      const element = String(item["element"] ?? "").trim();
      records.push({
        kind,
        value,
        scope,
        element,
        in_table_body: Boolean(item["in_table_body"]),
      });
    }
  }
  return records;
}

/** 读取页面静态导入的全部生成页文件及其解析结果。 */
export function generatedPageBundlesFor(
  protoSrc: string,
  pageFile: string,
  cleanSource?: string,
): Array<{ readonly path: string; readonly raw: string; readonly bundle: GeneratedPageBundle }> {
  const result: Array<{ readonly path: string; readonly raw: string; readonly bundle: GeneratedPageBundle }> = [];
  for (const target of importedGeneratedPageFiles(protoSrc, pageFile, cleanSource)) {
    if (!isFilePath(target)) continue;
    const readRes = readUtf8Safe(target);
    const raw = readRes.ok ? readRes.data : "";
    result.push({ path: target, raw, bundle: readGeneratedPageBundle(target) });
  }
  return result;
}

/** 页面模块或其导入的 spec/meta/generated 文件是否包含字段锚点。 */
export function pageHasFieldAnchor(protoSrc: string, pageFile: string): boolean {
  const readRes = readUtf8Safe(pageFile);
  if (!readRes.ok) return false;
  const clean = readRes.data;
  if (clean.includes("data-field")) return true;
  for (const entry of generatedPageBundlesFor(protoSrc, pageFile, clean)) {
    if (generatedPageAnchorRecords(entry.bundle).some((item) => item.kind === "field")) return true;
    if (entry.raw.includes("data-field")) return true;
  }
  return false;
}

/** 构造项目内原型生成页目录绝对路径。 */
export function prototypeGeneratedPagesDir(projectRoot: string): string {
  return join(resolve(projectRoot), "output", "prototype", "src", "generated", "pages");
}
