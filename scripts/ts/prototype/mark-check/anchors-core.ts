/**
 * `prototype-mark-check` HTML/setAttribute/生成层元数据锚点扫描与路由解析核心。
 */

import { generatedPageAnchorRecords, generatedPageBundlesFor } from "../../lib/index.ts";
import { scanReactHCalls, stripJsCommentsKeepLines } from "./js-scan-core.ts";
import {
  MARK_CHECK_ANCHORS,
  RESULT_TITLES,
  anchorPairKey,
  cleanAnchorValue,
  createStaticAnchorMap,
  type DynamicAnchorRecord,
  type MarkCheckAnchor,
  type ParsedRouteEntry,
  type StaticAnchorMap,
} from "./types-core.ts";

const TAG_RE = /<\s*(\/?)\s*([A-Za-z][\w:-]*)([^<>]*?)(\/?)\s*>/gs;
const ATTR_RE = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\}|([^\s>]+)))?/g;
const SET_ATTR_RE = /setAttribute\s*\(\s*["'](data-field|data-operation|data-mark-scope)["']\s*,\s*([^)]+)\)/g;
const VOID_HTML_TAGS: ReadonlySet<string> = new Set([
  "br", "hr", "img", "input", "meta", "link", "source", "area", "base", "col", "embed", "param", "track", "wbr",
]);
const MOUNT_EXPORT_RE = /\bexport\s+(?:(?:async\s+)?function\s+mount\b|(?:const|let|var)\s+mount\b|\{[^}]*\bmount\b[^}]*\}|default\s+mount\b|default\s+(?:async\s+)?function\s+mount\b|default\s*\{[^{}]*\bmount\b[^{}]*\})/s;
const CAMEL_BOUNDARY_RE = /(?<=[a-z0-9])(?=[A-Z])/g;
const PAGE_KEY_SEPARATOR_RE = /[^a-z0-9]+/g;

function staticValue(value: string | null | undefined): value is string {
  return value !== null && value !== undefined && !value.includes("${");
}

export function exportsMount(source: string): boolean {
  return MOUNT_EXPORT_RE.test(source);
}

export function pageKeyForms(value: string): string[] {
  const raw = value.trim();
  if (!raw) return [];
  const hyphenated = raw.replace(CAMEL_BOUNDARY_RE, "-").toLowerCase().replace(PAGE_KEY_SEPARATOR_RE, "-").replace(/^-+|-+$/g, "");
  const compact = raw.toLowerCase().replace(PAGE_KEY_SEPARATOR_RE, "");
  const forms = [raw];
  for (const form of [hyphenated, compact]) {
    if (form && !forms.includes(form)) forms.push(form);
  }
  return forms;
}

export function routePageTitles(routes: readonly ParsedRouteEntry[]): {
  readonly exact: Map<string, string>;
  readonly normalized: Map<string, string>;
} {
  const exact = new Map<string, string>();
  const normalized = new Map<string, string>();
  for (const route of routes) {
    const page = (route.page ?? "").trim();
    if (!page) continue;
    if (!exact.has(page)) exact.set(page, route.title);
    for (const form of pageKeyForms(page)) {
      if (!normalized.has(form)) normalized.set(form, route.title);
    }
  }
  return { exact, normalized };
}

function parseAttrs(raw: string): { attrs: Map<string, string | null>; dynamic: Set<string> } {
  const attrs = new Map<string, string | null>();
  const dynamic = new Set<string>();
  for (const match of raw.matchAll(ATTR_RE)) {
    const name = match[1] ?? "";
    if (!name || name === "/" || name === ">") continue;
    let value: string | null = null;
    if (match[2] !== undefined) value = match[2];
    else if (match[3] !== undefined) value = match[3];
    else if (match[4] !== undefined) { value = match[4]; dynamic.add(name); }
    else if (match[5] !== undefined) { value = match[5]; dynamic.add(name); }
    attrs.set(name, value);
  }
  return { attrs, dynamic };
}

function anchorType(tag: string, attrs: ReadonlyMap<string, string | null>): MarkCheckAnchor | null {
  if (!attrs.has("data-field")) return attrs.has("data-operation") ? "action" : null;
  if (tag === "input" || tag === "select" || tag === "textarea" || tag === "label") return "input";
  if (attrs.get("data-field-kind") === "input" || (attrs.get("class") ?? "").includes("proto-field-control")) {
    return "input";
  }
  return "field";
}

function countLine(text: string, idx: number): number {
  let c = 1;
  for (let i = 0; i < idx && i < text.length; i += 1) if (text[i] === "\n") c += 1;
  return c;
}

export function scanDomAnchors(source: string): {
  readonly staticAnchors: StaticAnchorMap;
  readonly dynamicAnchors: DynamicAnchorRecord[];
} {
  const staticAnchors = createStaticAnchorMap();
  const dynamicAnchors: DynamicAnchorRecord[] = [];
  const stack: Array<readonly [string, string | null]> = [];

  for (const match of source.matchAll(TAG_RE)) {
    const closing = Boolean(match[1]);
    const tag = (match[2] ?? "").toLowerCase();
    const rawAttrs = match[3] ?? "";
    const selfClosing = Boolean(match[4]);
    const line = countLine(source, match.index ?? 0);
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i]?.[0] === tag) { stack.splice(i); break; }
      }
      continue;
    }
    const { attrs, dynamic } = parseAttrs(rawAttrs);
    let parentScope: string | null = null;
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      const sc = stack[i]?.[1];
      if (sc) { parentScope = sc; break; }
    }
    const ownScope = attrs.get("data-mark-scope");
    const scope = staticValue(ownScope) ? ownScope : parentScope;
    let anchor = anchorType(tag, attrs);
    if (anchor === "action" && attrs.get("data-ignore-anchor") === "true") anchor = null;
    if (anchor) {
      const key = anchor === "action" ? "data-operation" : "data-field";
      const val = attrs.get(key);
      if (dynamic.has(key) || !staticValue(val)) {
        dynamicAnchors.push({ type: anchor, scope: scope ?? "", line, value: val ?? null });
      } else if (cleanAnchorValue(val)) {
        staticAnchors[anchor].add(anchorPairKey(cleanAnchorValue(val), scope ?? ""));
      }
    }
    if (!VOID_HTML_TAGS.has(tag) && !selfClosing) stack.push([tag, scope]);
  }

  for (const match of source.matchAll(SET_ATTR_RE)) {
    const attr = match[1] ?? "";
    const rawValue = (match[2] ?? "").trim();
    const anchor: MarkCheckAnchor = attr === "data-operation" ? "action" : "field";
    const literal = /^["']([^"']*)["']$/.exec(rawValue);
    const line = countLine(source, match.index ?? 0);
    if (literal?.[1] !== undefined && staticValue(literal[1])) {
      staticAnchors[anchor].add(anchorPairKey(cleanAnchorValue(literal[1]), ""));
    } else {
      dynamicAnchors.push({ type: anchor, scope: "", line, value: rawValue });
    }
  }

  const cleanJs = stripJsCommentsKeepLines(source);
  scanReactHCalls(cleanJs, cleanJs, 0, null, staticAnchors, dynamicAnchors);
  return { staticAnchors, dynamicAnchors };
}

export function mergeGeneratedAnchors(
  srcDir: string,
  pagePath: string,
  source: string,
  staticAnchors: StaticAnchorMap,
): void {
  for (const entry of generatedPageBundlesFor(srcDir, pagePath, source)) {
    for (const item of generatedPageAnchorRecords(entry.bundle)) {
      let anchor: MarkCheckAnchor | null = null;
      if (item.kind === "operation") anchor = "action";
      else if (item.kind === "field") {
        const el = item.element.trim().toLowerCase();
        anchor = el === "input" || el === "select" || el === "textarea" || el === "option" ? "input" : "field";
      }
      if (!anchor) continue;
      const scope = item.scope === "__page__" ? "" : cleanAnchorValue(item.scope);
      const value = cleanAnchorValue(item.value);
      if (value) staticAnchors[anchor].add(anchorPairKey(value, scope));
    }
    if (entry.bundle.kind === "generated" && entry.raw) {
      const legacy = scanDomAnchors(entry.raw);
      for (const anchor of MARK_CHECK_ANCHORS) {
        for (const pair of legacy.staticAnchors[anchor]) staticAnchors[anchor].add(pair);
      }
    }
  }
}

export function parseRoutesForMarkCheck(text: string): ParsedRouteEntry[] {
  const routes: ParsedRouteEntry[] = [];
  for (const blockMatch of text.matchAll(/\{([^{}]*?)\}/gs)) {
    const block = blockMatch[1] ?? "";
    if (!/["']?\bpath\b["']?\s*:/.test(block) || !/["']?\btitle\b["']?\s*:/.test(block)) continue;
    const pathM = /["']?\bpath\b["']?\s*:\s*["'`]([^"'`]*)["'`]/.exec(block);
    const titleM = /["']?\btitle\b["']?\s*:\s*["'`]([^"'`]*)["'`]/.exec(block);
    const pageM = /["']?\bpage\b["']?\s*:\s*(?:["'`]([^"'`]*)["'`]|(null))/.exec(block);
    const moduleM = /["']?\bmodule\b["']?\s*:\s*(?:["'`]([^"'`]*)["'`]|(null))/.exec(block);
    if (!titleM?.[1]) continue;
    const route: ParsedRouteEntry = {
      path: (pathM?.[1] ?? "").trim(),
      title: titleM[1].trim(),
      page: pageM?.[1] ? pageM[1].trim() : null,
      module: moduleM?.[1] ? moduleM[1].trim() : null,
    };
    if (
      route.path === "*" ||
      route.page === null ||
      RESULT_TITLES.has(route.title) ||
      /(?:403|404)/.test(`${route.title}${route.path}`)
    ) {
      continue;
    }
    routes.push(route);
  }
  return routes;
}
