/**
 * `prototype-consistency-check` JS 字面量解析器与路由/状态机读取核心。
 */

import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { isDirPath, isFilePath, isPlainRecord, readUtf8Safe, toPosixPath } from "../../lib/index.ts";
import {
  EXCLUDED_DIRS,
  FIXTURE_SOURCE_PREFIXES,
  stripJsComments,
  type ParsedProtoRoute,
} from "./types-core.ts";

interface IdentToken {
  readonly __kind: "ident";
  readonly name: string;
}

interface JsxToken {
  readonly __kind: "jsx";
  readonly tag: string;
}

function isIdentToken(v: unknown): v is IdentToken {
  return isPlainRecord(v) && v["__kind"] === "ident" && typeof v["name"] === "string";
}

function isJsxToken(v: unknown): v is JsxToken {
  return isPlainRecord(v) && v["__kind"] === "jsx" && typeof v["tag"] === "string";
}

class JsLiteralParser {
  private readonly text: string;
  private pos: number;

  constructor(text: string, startPos = 0) {
    this.text = text;
    this.pos = startPos;
  }

  private skipWs(): void {
    while (this.pos < this.text.length && /\s/.test(this.text[this.pos] ?? "")) this.pos += 1;
  }

  private peek(): string {
    return this.text[this.pos] ?? "";
  }

  private parseString(): string {
    const quote = this.text[this.pos] ?? "";
    this.pos += 1;
    const chars: string[] = [];
    const escMap: Readonly<Record<string, string>> = {
      n: "\n", r: "\r", t: "\t", "\\": "\\", "'": "'", '"': '"', "`": "`",
    };
    while (this.pos < this.text.length) {
      const ch = this.text[this.pos] ?? "";
      this.pos += 1;
      if (ch === "\\" && this.pos < this.text.length) {
        const esc = this.text[this.pos] ?? "";
        this.pos += 1;
        chars.push(escMap[esc] ?? esc);
        continue;
      }
      if (ch === quote) return chars.join("");
      chars.push(ch);
    }
    throw new Error("JS 字符串字面量未闭合");
  }

  private parseIdent(): string {
    const start = this.pos;
    while (this.pos < this.text.length && /[A-Za-z0-9_$]/.test(this.text[this.pos] ?? "")) {
      this.pos += 1;
    }
    return this.text.slice(start, this.pos);
  }

  private skipJsx(): JsxToken {
    this.pos += 1;
    const start = this.pos;
    while (this.pos < this.text.length && /[A-Za-z0-9_$.]/.test(this.text[this.pos] ?? "")) {
      this.pos += 1;
    }
    const tag = this.text.slice(start, this.pos) || "JSX";
    let tagDepth = 1;
    let braceDepth = 0;
    let inAttr = true;
    while (this.pos < this.text.length && tagDepth > 0) {
      const ch = this.text[this.pos] ?? "";
      if (ch === "'" || ch === '"' || ch === "`") { this.parseString(); continue; }
      if (ch === "{") { braceDepth += 1; this.pos += 1; continue; }
      if (ch === "}" && braceDepth > 0) { braceDepth -= 1; this.pos += 1; continue; }
      if (braceDepth === 0) {
        if (inAttr && ch === "/" && this.text[this.pos + 1] === ">") {
          tagDepth -= 1; this.pos += 2; inAttr = false; continue;
        }
        if (inAttr && ch === ">") {
          inAttr = false; this.pos += 1; continue;
        }
        if (!inAttr && ch === "<") {
          if (this.text[this.pos + 1] === "/") {
            tagDepth -= 1;
            const closeEnd = this.text.indexOf(">", this.pos + 2);
            this.pos = closeEnd !== -1 ? closeEnd + 1 : this.text.length;
            continue;
          }
          if (/[A-Za-z_$]/.test(this.text[this.pos + 1] ?? "")) {
            tagDepth += 1; inAttr = true; this.pos += 1; continue;
          }
        }
      }
      this.pos += 1;
    }
    return { __kind: "jsx", tag };
  }

  private skipToDelim(delims: string): void {
    let paren = 0;
    let brace = 0;
    let bracket = 0;
    while (this.pos < this.text.length) {
      const ch = this.text[this.pos] ?? "";
      if (ch === "'" || ch === '"' || ch === "`") { this.parseString(); continue; }
      if (ch === "(") paren += 1;
      else if (ch === ")" && paren > 0) paren -= 1;
      else if (ch === "{") brace += 1;
      else if (ch === "}" && brace > 0) brace -= 1;
      else if (ch === "[") bracket += 1;
      else if (ch === "]" && bracket > 0) bracket -= 1;
      else if (paren === 0 && brace === 0 && bracket === 0 && delims.includes(ch)) return;
      this.pos += 1;
    }
  }

  private parseValue(): unknown {
    this.skipWs();
    const ch = this.peek();
    if (!ch) throw new Error("JS 字面量意外结束");
    if (ch === "{") return this.parseObject();
    if (ch === "[") return this.parseArray();
    if (ch === "'" || ch === '"' || ch === "`") return this.parseString();
    if (ch === "<" && /[A-Za-z_$]/.test(this.text[this.pos + 1] ?? "")) return this.skipJsx();
    if (/[A-Za-z_$]/.test(ch)) {
      const ident = this.parseIdent();
      if (ident === "true") return true;
      if (ident === "false") return false;
      if (ident === "null" || ident === "undefined") return null;
      return { __kind: "ident", name: ident } satisfies IdentToken;
    }
    if (/[0-9]/.test(ch) || (ch === "-" && /[0-9]/.test(this.text[this.pos + 1] ?? ""))) {
      const start = this.pos;
      if (ch === "-") this.pos += 1;
      while (this.pos < this.text.length && /[0-9.]/.test(this.text[this.pos] ?? "")) this.pos += 1;
      const raw = this.text.slice(start, this.pos);
      return raw.includes(".") ? Number.parseFloat(raw) : Number.parseInt(raw, 10);
    }
    this.skipToDelim(",}]");
    return null;
  }

  parseObject(): Record<string, unknown> {
    if (this.peek() !== "{") throw new Error("期望 '{'");
    this.pos += 1;
    const result: Record<string, unknown> = {};
    while (this.pos < this.text.length) {
      this.skipWs();
      const ch = this.peek();
      if (ch === "}") { this.pos += 1; return result; }
      if (ch === ",") { this.pos += 1; continue; }
      if (this.text.startsWith("...", this.pos)) { this.skipToDelim(",}"); continue; }
      let key: string;
      if (ch === "'" || ch === '"' || ch === "`") {
        key = this.parseString();
      } else if (ch === "[") {
        this.skipToDelim(":");
        if (this.peek() === ":") this.pos += 1;
        this.skipToDelim(",}");
        continue;
      } else if (/[A-Za-z_$]/.test(ch)) {
        key = this.parseIdent();
      } else {
        throw new Error(`无法解析对象键名，位置 ${this.pos}`);
      }
      this.skipWs();
      if (this.peek() !== ":") { this.skipToDelim(",}"); continue; }
      this.pos += 1;
      let value = this.parseValue();
      this.skipWs();
      if (this.peek() !== "," && this.peek() !== "}") {
        this.skipToDelim(",}");
        value = null;
      }
      result[key] = value;
    }
    throw new Error("对象字面量缺少闭合 '}'");
  }

  parseArray(): unknown[] {
    if (this.peek() !== "[") throw new Error("期望 '['");
    this.pos += 1;
    const items: unknown[] = [];
    while (this.pos < this.text.length) {
      this.skipWs();
      const ch = this.peek();
      if (ch === "]") { this.pos += 1; return items; }
      if (ch === ",") { this.pos += 1; continue; }
      if (this.text.startsWith("...", this.pos)) {
        this.pos += 3;
        this.skipWs();
        this.parseValue();
        this.skipWs();
        continue;
      }
      let value = this.parseValue();
      this.skipWs();
      if (this.peek() !== "," && this.peek() !== "]") {
        this.skipToDelim(",]");
        value = null;
      }
      items.push(value);
    }
    throw new Error("数组字面量缺少闭合 ']'");
  }
}

export function relativeSourcePath(filePath: string, root: string): string {
  const rel = toPosixPath(relative(root, filePath));
  return rel.startsWith("..") ? filePath : rel;
}

function walkSourceFiles(dir: string): string[] {
  if (!isDirPath(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (EXCLUDED_DIRS.has(entry.name)) continue;
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkSourceFiles(abs));
    else if (entry.isFile() && /\.(js|mjs|html)$/i.test(entry.name)) out.push(abs);
  }
  return out;
}

export function findFixtureFiles(protoSrc: string, root: string): string[] {
  if (!isDirPath(protoSrc)) throw new Error(`Prototype 源码目录不存在: ${protoSrc}`);
  const fixtures: string[] = [];
  for (const filePath of walkSourceFiles(protoSrc)) {
    const relSrc = toPosixPath(relative(protoSrc, filePath));
    if (FIXTURE_SOURCE_PREFIXES.some((prefix) => relSrc.startsWith(prefix))) {
      fixtures.push(relativeSourcePath(filePath, root));
    }
  }
  return fixtures;
}

function parseRouteFile(filePath: string, root: string): ParsedProtoRoute[] {
  if (!isFilePath(filePath)) throw new Error(`路由注册表不存在: ${filePath}`);
  const readRes = readUtf8Safe(filePath);
  if (!readRes.ok) throw new Error(`路由注册表无法读取: ${filePath}: ${readRes.message}`);
  const clean = stripJsComments(readRes.data);
  const match = /\b(?:routes|generatedRoutes)\s*=\s*\[/.exec(clean) ?? /\bexport\s+default\s*\[/.exec(clean);
  if (!match) throw new Error(`路由注册表未发现 routes 数组定义: ${filePath}`);
  const parser = new JsLiteralParser(clean, match.index + match[0].length - 1);
  const rawItems = parser.parseArray();
  const sourceRel = relativeSourcePath(filePath, root);
  const routes: ParsedProtoRoute[] = [];
  for (const entry of rawItems) {
    if (!isPlainRecord(entry) || typeof entry["path"] !== "string") continue;
    const pageVal = entry["page"];
    const comp = entry["component"];
    const elem = entry["element"];
    let componentName: string | null = null;
    if (typeof pageVal === "string" && pageVal.trim()) componentName = pageVal.trim();
    else if (isIdentToken(comp)) componentName = comp.name;
    else if (typeof comp === "string") componentName = comp;
    else if (isJsxToken(elem)) componentName = elem.tag;
    routes.push({
      path: entry["path"].trim(),
      title: typeof entry["title"] === "string" ? entry["title"].trim() : null,
      module: typeof entry["module"] === "string" ? entry["module"].trim() : null,
      pinned: entry["pinned"] === true,
      component: componentName,
      page: typeof pageVal === "string" && pageVal.trim() ? pageVal.trim() : null,
      mode: typeof entry["mode"] === "string" ? entry["mode"].trim() : null,
      shell: typeof entry["shell"] === "string" ? entry["shell"].trim() : null,
      placeholder: typeof entry["placeholder"] === "string" ? entry["placeholder"].trim() : null,
      source: sourceRel,
    });
  }
  return routes;
}

export function parseAllRoutes(routesPath: string, root: string): ParsedProtoRoute[] {
  const routes: ParsedProtoRoute[] = [];
  const generatedPath = join(routesPath, "..", "generated", "routes.generated.js");
  if (isFilePath(generatedPath)) routes.push(...parseRouteFile(generatedPath, root));
  routes.push(...parseRouteFile(routesPath, root));
  if (routes.length === 0) throw new Error(`路由注册表未发现 path 登记项: ${routesPath}`);
  return routes;
}

function parseWorkflowFile(filePath: string): Record<string, unknown> | null {
  if (!isFilePath(filePath)) return null;
  const readRes = readUtf8Safe(filePath);
  if (!readRes.ok) throw new Error(`状态机定义无法读取: ${filePath}: ${readRes.message}`);
  const clean = stripJsComments(readRes.data);
  const match = /\b(?:workflows|generatedWorkflows)\s*=\s*\{/.exec(clean) ?? /\bexport\s+default\s*\{/.exec(clean);
  if (!match) throw new Error(`状态机定义未发现 workflows 对象: ${filePath}`);
  const parser = new JsLiteralParser(clean, match.index + match[0].length - 1);
  return parser.parseObject();
}

export function parseAllWorkflows(workflowPath: string): Record<string, unknown> | null {
  const generatedPath = join(workflowPath, "..", "generated", "workflow.generated.js");
  const merged: Record<string, unknown> = {};
  if (isFilePath(generatedPath)) {
    const gen = parseWorkflowFile(generatedPath);
    if (gen) Object.assign(merged, gen);
  }
  const assembly = parseWorkflowFile(workflowPath);
  if (assembly) Object.assign(merged, assembly);
  return Object.keys(merged).length > 0 ? merged : null;
}
