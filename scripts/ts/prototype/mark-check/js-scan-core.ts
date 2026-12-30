/**
 * `prototype-mark-check` 最小 JS 词法/React `h(...)` 调用与静态相对导入链扫描核心。
 */

import { resolve } from "node:path";
import { isDirPath, isFilePath, isSubPath, readUtf8Safe } from "../../lib/index.ts";
import {
  TONE_INPUT_COMPONENTS,
  anchorPairKey,
  cleanAnchorValue,
  type DynamicAnchorRecord,
  type MarkCheckAnchor,
  type StaticAnchorMap,
} from "./types-core.ts";

const REGEX_PREV_KEYWORDS: ReadonlySet<string> = new Set([
  "return", "case", "throw", "typeof", "void", "delete", "new", "in", "of", "yield", "await",
]);
const H_CALL_START_RE = /(?<![A-Za-z0-9_$.])(?:React\.createElement|createElement|h)\s*\(/g;
const FROM_SPEC_START_RE = /\bfrom\s*(?=["'])/y;
const SIDE_EFFECT_IMPORT_START_RE = /^import\s*(?=["'])/;
const DECL_EXPORT_RE = /^export\s+(?:function|async|const|let|var|class|default)\b/;

function isIdentChar(ch: string): boolean {
  return /[A-Za-z0-9_$]/.test(ch);
}

export function isRegexStart(text: string, slashIdx: number): boolean {
  let j = slashIdx - 1;
  while (j >= 0 && /\s/.test(text[j] ?? "")) j -= 1;
  if (j < 0) return true;
  const ch = text[j] ?? "";
  if ("(=,[!&|?:;{}~^%+-*<>".includes(ch)) return true;
  if (/[A-Za-z_$]/.test(ch)) {
    const end = j + 1;
    while (j >= 0 && isIdentChar(text[j] ?? "")) j -= 1;
    return REGEX_PREV_KEYWORDS.has(text.slice(j + 1, end));
  }
  return false;
}

export function skipJsRegex(text: string, start: number): number {
  let i = start + 1;
  let inClass = false;
  while (i < text.length) {
    const ch = text[i] ?? "";
    if (ch === "\n") return start + 1;
    if (ch === "\\") { i += 2; continue; }
    if (ch === "[") inClass = true;
    else if (ch === "]") inClass = false;
    else if (ch === "/" && !inClass) {
      i += 1;
      while (i < text.length && /[A-Za-z]/.test(text[i] ?? "")) i += 1;
      return i;
    }
    i += 1;
  }
  return start + 1;
}

export function findMatchingDelim(text: string, openIdx: number, openCh: string, closeCh: string): number {
  let depth = 0;
  let i = openIdx;
  while (i < text.length) {
    const ch = text[i] ?? "";
    if (ch === "'" || ch === '"' || ch === "`") {
      i = skipJsString(text, i);
      continue;
    }
    if (ch === "/" && isRegexStart(text, i)) {
      const endRe = skipJsRegex(text, i);
      if (endRe > i + 1) { i = endRe; continue; }
    }
    if (ch === openCh) depth += 1;
    else if (ch === closeCh) {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

export function skipJsString(text: string, start: number): number {
  const quote = text[start] ?? "";
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i] ?? "";
    if (ch === "\\") { i += 2; continue; }
    if (quote === "`" && ch === "$" && text[i + 1] === "{") {
      const closeBrace = findMatchingDelim(text, i + 1, "{", "}");
      if (closeBrace !== -1) { i = closeBrace + 1; continue; }
    }
    if (ch === quote) return i + 1;
    i += 1;
  }
  return text.length;
}

export function stripJsCommentsKeepLines(source: string): string {
  const out: string[] = [];
  let i = 0;
  let state: "normal" | "line_comment" | "block_comment" | "single" | "double" | "template" = "normal";
  let escaped = false;
  while (i < source.length) {
    const ch = source[i] ?? "";
    const nxt = source[i + 1] ?? "";
    if (state === "line_comment") {
      if (ch === "\n") { out.push("\n"); state = "normal"; }
      else out.push(" ");
      i += 1;
      continue;
    }
    if (state === "block_comment") {
      if (ch === "*" && nxt === "/") { out.push("  "); i += 2; state = "normal"; continue; }
      out.push(ch === "\n" ? "\n" : " ");
      i += 1;
      continue;
    }
    if (state === "single" || state === "double" || state === "template") {
      out.push(ch);
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if ((state === "single" && ch === "'") || (state === "double" && ch === '"') || (state === "template" && ch === "`")) {
        state = "normal";
      }
      i += 1;
      continue;
    }
    if (ch === "/" && nxt === "/") { out.push("  "); i += 2; state = "line_comment"; continue; }
    if (ch === "/" && nxt === "*") { out.push("  "); i += 2; state = "block_comment"; continue; }
    if (ch === "/" && isRegexStart(source, i)) {
      const endRe = skipJsRegex(source, i);
      if (endRe > i + 1) { out.push(source.slice(i, endRe)); i = endRe; continue; }
    }
    if (ch === "'") state = "single";
    else if (ch === '"') state = "double";
    else if (ch === "`") state = "template";
    out.push(ch);
    i += 1;
  }
  return out.join("");
}

function splitTopLevelCommas(text: string): Array<readonly [number, string]> {
  const parts: Array<readonly [number, string]> = [];
  let start = 0;
  let i = 0;
  let paren = 0;
  let brace = 0;
  let bracket = 0;
  while (i < text.length) {
    const ch = text[i] ?? "";
    if (ch === "'" || ch === '"' || ch === "`") { i = skipJsString(text, i); continue; }
    if (ch === "/" && isRegexStart(text, i)) {
      const endRe = skipJsRegex(text, i);
      if (endRe > i + 1) { i = endRe; continue; }
    }
    if (ch === "(") paren += 1;
    else if (ch === ")" && paren > 0) paren -= 1;
    else if (ch === "{") brace += 1;
    else if (ch === "}" && brace > 0) brace -= 1;
    else if (ch === "[") bracket += 1;
    else if (ch === "]" && bracket > 0) bracket -= 1;
    else if (ch === "," && paren === 0 && brace === 0 && bracket === 0) {
      parts.push([start, text.slice(start, i)]);
      start = i + 1;
    }
    i += 1;
  }
  if (start < text.length) parts.push([start, text.slice(start)]);
  return parts;
}

function parseStaticJsString(raw: string): readonly [boolean, string] {
  const s = raw.trim();
  const q = s[0];
  if (s.length >= 2 && (q === "'" || q === '"' || q === "`") && skipJsString(s, 0) === s.length) {
    const inner = s.slice(1, -1);
    if (q === "`" && inner.includes("${")) return [false, s];
    return [true, inner];
  }
  return [false, s];
}

function parseJsObjectProps(objText: string): {
  props: Map<string, readonly [boolean, string]>;
  exprSlices: Array<readonly [number, string]>;
} {
  const inner = objText.trim();
  const props = new Map<string, readonly [boolean, string]>();
  const exprSlices: Array<readonly [number, string]> = [];
  if (!inner.startsWith("{") || !inner.endsWith("}")) return { props, exprSlices };
  const body = inner.slice(1, -1);
  for (const [relOff, chunk] of splitTopLevelCommas(body)) {
    const stripped = chunk.trim();
    if (!stripped) continue;
    if (stripped.startsWith("...")) { exprSlices.push([relOff, chunk]); continue; }
    let i = 0;
    let colonIdx = -1;
    while (i < chunk.length) {
      const ch = chunk[i] ?? "";
      if (ch === "'" || ch === '"' || ch === "`") { i = skipJsString(chunk, i); continue; }
      if (ch === ":") { colonIdx = i; break; }
      if (ch === "(" || ch === "{" || ch === "[") break;
      i += 1;
    }
    if (colonIdx === -1) {
      if (stripped.includes("(") && stripped.includes("{")) exprSlices.push([relOff, chunk]);
      continue;
    }
    const rawKey = chunk.slice(0, colonIdx).trim();
    const valRaw = chunk.slice(colonIdx + 1);
    const [isQ, keyName] = parseStaticJsString(rawKey);
    const key = isQ ? keyName : rawKey;
    if (!/^[A-Za-z_$-][\w$-]*$/.test(key)) { exprSlices.push([relOff + colonIdx + 1, valRaw]); continue; }
    props.set(key, parseStaticJsString(valRaw));
    exprSlices.push([relOff + colonIdx + 1, valRaw]);
  }
  return { props, exprSlices };
}

function reactAnchorType(tagExpr: string, props: ReadonlyMap<string, readonly [boolean, string]>): MarkCheckAnchor | null {
  if (!props.has("data-field")) return props.has("data-operation") ? "action" : null;
  const [isTagStr, tagStr] = parseStaticJsString(tagExpr);
  const tagLower = isTagStr ? tagStr.trim().toLowerCase() : "";
  const compTail = tagExpr.trim().split(".").at(-1) ?? "";
  const fieldKind = props.get("data-field-kind");
  const clsProp = props.get("className") ?? props.get("class");
  const clsVal = clsProp ? clsProp[1] : "";
  if (tagLower === "input" || tagLower === "select" || tagLower === "textarea" || tagLower === "label") return "input";
  if (TONE_INPUT_COMPONENTS.has(compTail)) return "input";
  if (fieldKind && fieldKind[0] && fieldKind[1] === "input") return "input";
  if (clsVal.includes("proto-field-control")) return "input";
  return "field";
}

function countNewlines(text: string, end: number): number {
  let count = 0;
  for (let i = 0; i < end && i < text.length; i += 1) {
    if (text[i] === "\n") count += 1;
  }
  return count;
}

export function scanReactHCalls(
  code: string,
  fullSource: string,
  baseOffset: number,
  parentScope: string | null,
  staticMap: StaticAnchorMap,
  dynamicList: DynamicAnchorRecord[],
): void {
  let pos = 0;
  const re = new RegExp(H_CALL_START_RE.source, "g");
  while (pos < code.length) {
    re.lastIndex = pos;
    const match = re.exec(code);
    if (!match) break;
    let inLit = false;
    let j = pos;
    while (j < match.index) {
      const ch = code[j] ?? "";
      if (ch === "'" || ch === '"' || ch === "`") {
        const endS = skipJsString(code, j);
        if (endS > match.index) { inLit = true; pos = endS; break; }
        j = endS;
        continue;
      }
      if (ch === "/" && isRegexStart(code, j)) {
        const endRe = skipJsRegex(code, j);
        if (endRe > match.index) { inLit = true; pos = endRe; break; }
        j = endRe;
        continue;
      }
      j += 1;
    }
    if (inLit) continue;
    const openIdx = code.indexOf("(", match.index);
    const closeIdx = openIdx !== -1 ? findMatchingDelim(code, openIdx, "(", ")") : -1;
    if (closeIdx === -1) { pos = match.index + match[0].length; continue; }
    const argsText = code.slice(openIdx + 1, closeIdx);
    const args = splitTopLevelCommas(argsText);
    let ownScope: string | null = null;
    if (args.length >= 2 && args[0] && args[1]) {
      const tagExpr = args[0][1].trim();
      const propsRaw = args[1][1];
      const propsTrimmed = propsRaw.trim();
      const line = countNewlines(fullSource, baseOffset + match.index) + 1;
      if (propsTrimmed.startsWith("{") && propsTrimmed.endsWith("}")) {
        const { props, exprSlices } = parseJsObjectProps(propsTrimmed);
        const scopeEntry = props.get("data-mark-scope");
        if (scopeEntry && scopeEntry[0] && cleanAnchorValue(scopeEntry[1])) ownScope = cleanAnchorValue(scopeEntry[1]);
        const effScope = ownScope ?? parentScope ?? "";
        let anchor = reactAnchorType(tagExpr, props);
        const ignoreEntry = props.get("data-ignore-anchor");
        if (anchor === "action" && ignoreEntry && ignoreEntry[0] && ignoreEntry[1] === "true") anchor = null;
        if (anchor) {
          const key = anchor === "action" ? "data-operation" : "data-field";
          const entry = props.get(key);
          if (entry && entry[0] && cleanAnchorValue(entry[1])) {
            staticMap[anchor].add(anchorPairKey(cleanAnchorValue(entry[1]), effScope));
          } else {
            dynamicList.push({ type: anchor, scope: effScope, line, value: entry ? entry[1] : null });
          }
        }
        const propsLead = propsRaw.indexOf("{");
        const propsAbs = baseOffset + openIdx + 1 + args[1][0] + propsLead + 1;
        for (const [relOff, exprText] of exprSlices) {
          scanReactHCalls(exprText, fullSource, propsAbs + relOff, effScope || null, staticMap, dynamicList);
        }
      } else {
        scanReactHCalls(propsRaw, fullSource, baseOffset + openIdx + 1 + args[1][0], parentScope, staticMap, dynamicList);
      }
    }
    const childScope = ownScope ?? parentScope;
    for (let k = 2; k < args.length; k += 1) {
      const arg = args[k];
      if (!arg) continue;
      scanReactHCalls(arg[1], fullSource, baseOffset + openIdx + 1 + arg[0], childScope, staticMap, dynamicList);
    }
    pos = closeIdx + 1;
  }
}

export function iterRelativeImportSpecs(code: string): string[] {
  const specs: string[] = [];
  const n = code.length;
  const maskedChars: string[] = [];
  let i = 0;
  while (i < n) {
    const ch = code[i] ?? "";
    if (ch === "'" || ch === '"' || ch === "`") {
      const endS = skipJsString(code, i);
      maskedChars.push(ch);
      if (endS - i > 2) maskedChars.push(" ".repeat(endS - i - 2));
      if (endS - i >= 2) maskedChars.push(code[endS - 1] ?? "");
      i = endS;
      continue;
    }
    if (ch === "/" && isRegexStart(code, i)) {
      const endRe = skipJsRegex(code, i);
      if (endRe > i + 1) { maskedChars.push(" ".repeat(endRe - i)); i = endRe; continue; }
    }
    maskedChars.push(ch);
    i += 1;
  }
  const masked = maskedChars.join("");
  const readRelSpec = (litStart: number): string | null => {
    const q = code[litStart];
    if (litStart >= n || (q !== "'" && q !== '"' && q !== "`")) return null;
    const endS = skipJsString(code, litStart);
    const [okS, val] = parseStaticJsString(code.slice(litStart, endS));
    return okS && (val.startsWith("./") || val.startsWith("../")) ? val : null;
  };
  for (const m of masked.matchAll(/\bimport\s*\(/g)) {
    let idx = (m.index ?? 0) + m[0].length;
    while (idx < n && /\s/.test(masked[idx] ?? "")) idx += 1;
    const spec = readRelSpec(idx);
    if (spec) specs.push(spec);
  }
  let paren = 0;
  let brace = 0;
  let bracket = 0;
  let stmtStart = 0;
  for (let idx = 0; idx <= n; idx += 1) {
    const ch = idx < n ? (masked[idx] ?? "") : ";";
    if (idx < n) {
      if (ch === "(") paren += 1;
      else if (ch === ")" && paren > 0) paren -= 1;
      else if (ch === "{") brace += 1;
      else if (ch === "}" && brace > 0) brace -= 1;
      else if (ch === "[") bracket += 1;
      else if (ch === "]" && bracket > 0) bracket -= 1;
    }
    if ((ch === ";" || ch === "\n") && paren === 0 && brace === 0 && bracket === 0) {
      let wsStart = stmtStart;
      while (wsStart < idx && /\s/.test(masked[wsStart] ?? "")) wsStart += 1;
      const rawM = masked.slice(wsStart, idx);
      const sm = SIDE_EFFECT_IMPORT_START_RE.exec(rawM);
      if (sm) {
        const spec = readRelSpec(wsStart + sm[0].length);
        if (spec) specs.push(spec);
      } else if (/^import(?:\s|[{*])/.test(rawM) || (/^export(?:\s|[{*])/.test(rawM) && !DECL_EXPORT_RE.test(rawM))) {
        let dp = 0;
        let db = 0;
        let dk = 0;
        for (let j = 0; j < rawM.length; j += 1) {
          const c = rawM[j] ?? "";
          if (c === "(") dp += 1;
          else if (c === ")" && dp > 0) dp -= 1;
          else if (c === "{") db += 1;
          else if (c === "}" && db > 0) db -= 1;
          else if (c === "[") dk += 1;
          else if (c === "]" && dk > 0) dk -= 1;
          else if (dp === 0 && db === 0 && dk === 0 && c === "f") {
            const prev = j === 0 ? "" : (rawM[j - 1] ?? "");
            if (j === 0 || !isIdentChar(prev)) {
              FROM_SPEC_START_RE.lastIndex = j;
              const fm = FROM_SPEC_START_RE.exec(rawM);
              if (fm) {
                const spec = readRelSpec(wsStart + j + fm[0].length);
                if (spec) specs.push(spec);
                break;
              }
            }
          }
        }
      }
      stmtStart = idx + 1;
    }
  }
  return specs;
}

export function collectImportedLibFiles(srcDir: string, entryPath: string): string[] {
  const libRoot = resolve(srcDir, "lib");
  if (!isDirPath(libRoot)) return [];
  const found: string[] = [];
  const visited = new Set<string>();
  const resolveSpec = (baseDir: string, spec: string): string | null => {
    const raw = resolve(baseDir, spec);
    const hasExt = /\.[A-Za-z0-9]+$/.test(raw);
    const candidates = hasExt ? [raw] : [raw, `${raw}.js`, `${raw}.mjs`, resolve(raw, "index.js"), resolve(raw, "index.mjs")];
    for (const cand of candidates) {
      if (isFilePath(cand) && /\.(js|mjs)$/i.test(cand) && isSubPath(libRoot, cand)) return cand;
    }
    return null;
  };
  const walk = (filePath: string): void => {
    const res = resolve(filePath);
    if (visited.has(res)) return;
    visited.add(res);
    const readRes = readUtf8Safe(res);
    if (!readRes.ok) return;
    const clean = stripJsCommentsKeepLines(readRes.data);
    for (const spec of iterRelativeImportSpecs(clean)) {
      const target = resolveSpec(resolve(res, ".."), spec);
      if (!target || visited.has(target)) continue;
      found.push(target);
      walk(target);
    }
  };
  walk(entryPath);
  return found;
}
