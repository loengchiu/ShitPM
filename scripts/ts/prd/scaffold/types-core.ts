/**
 * prd-scaffold 公共类型、常量与纯辅助函数（迁自 scripts/python/prd-scaffold.py）。
 */

import { existsSync, readdirSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import type { PageProjection, VerificationCase } from "../../design/index.ts";
import type { Result } from "../../ir/ir-v2.ts";
import {
  buildPageCollisionKeys,
  isDirPath,
  isFilePath,
  isMissingPathError,
  isPlainRecord,
  readJsonFile,
  resolvePageDisplayName,
  sha256Text,
  stripPageCodePrefix,
  toPosixPath,
  type DesignManifestEntry,
  type FsReadErrorCode,
} from "../../lib/index.ts";

export const SCAFFOLD_SCHEMA_VERSION = "prd-scaffold/v1" as const;
export const SCAFFOLD_TOOL_VERSION = "3.1.0" as const;
export const DOC_META_SLOT_FILE = "doc-meta-slots.md" as const;
export const MODULE_COMMON_SLOT_FILE = "module-common-slots.md" as const;
export const SLOTS_MANIFEST_FILE = "slots-manifest.json" as const;
export const REQUIRED_MARKER = "⟪SCAFFOLD_REQUIRED:" as const;
export const FIELD_NOTES_SLOT = "field-notes" as const;
export const FAILURE_UNDECLARED = "未声明（待核对）" as const;

export const DOC_SLOT_KEYS: readonly string[] = [
  "doc:author",
  "doc:goal",
  "doc:scope",
  "doc:out-of-scope",
];

export const OPTIONAL_SLOT_KEYS: readonly string[] = [FIELD_NOTES_SLOT];

export const EMPTY_STATE_MARKERS: ReadonlySet<string> = new Set([
  "", "无", "无状态机", "不适用", "—", "-",
]);

export const GENERIC_MATCH_STOPWORDS: ReadonlySet<string> = new Set([
  "状态", "名称", "备注", "说明", "时间", "日期", "操作", "保存", "提交",
  "取消", "删除", "编辑", "新增", "查询", "重置", "详情", "列表", "关闭",
  "确认", "返回", "编号", "序号", "类型", "id", "ID", "no", "NO",
]);

export const BEGIN_RE = /<!-- scaffold:begin id=([A-Za-z0-9:_-]+) hash=([0-9a-f]{12}) -->/g;
export const SLOT_BLOCK_RE =
  /<!-- slot:begin key=([^ ]+) -->\n(.*?)\n<!-- slot:end key=\1 -->/gs;

export interface ScaffoldIssue {
  readonly code: string;
  readonly message: string;
  readonly [extra: string]: unknown;
}

export interface ScaffoldWarning {
  readonly code: string;
  readonly message: string;
  readonly [extra: string]: unknown;
}

export interface ScaffoldContext {
  readonly root: string;
  readonly files: readonly DesignManifestEntry[];
  readonly rawFiles: readonly Record<string, unknown>[];
  readonly modules: readonly Record<string, unknown>[];
  readonly allModules: readonly Record<string, unknown>[];
  readonly allPages: readonly Record<string, unknown>[];
  readonly moduleById: ReadonlyMap<string, Record<string, unknown>>;
  readonly pages: readonly Record<string, unknown>[];
  readonly projections: ReadonlyMap<string, PageProjection>;
  readonly machinesByModule: ReadonlyMap<string, readonly Record<string, unknown>[]>;
  readonly rules: readonly Record<string, unknown>[];
  readonly verificationCases: readonly VerificationCase[];
  readonly fingerprints: Readonly<Record<string, string>>;
  readonly projectName: string;
  readonly designFileSha256: Readonly<Record<string, string>>;
}

export interface ScaffoldPlan {
  readonly context: ScaffoldContext;
  readonly blocks: Record<string, string>;
  readonly content: string;
  readonly changed: string[];
  readonly warnings: ScaffoldWarning[];
  readonly manifest: Record<string, unknown>;
  readonly prdPath: string;
  readonly manifestPath: string;
  readonly initialized: boolean;
}

export interface SlotContext {
  readonly context: ScaffoldContext;
  readonly module: Record<string, unknown>;
  readonly moduleId: string;
  readonly moduleName: string;
  readonly pages: readonly Record<string, unknown>[];
  readonly blocks: Record<string, string>;
  readonly moduleKeys: string[];
  readonly pageKeys: Record<string, string[]>;
  readonly fingerprint: string;
}

export function makeScaffoldError(
  code: string,
  message: string,
  extra?: Readonly<Record<string, unknown>>,
): ScaffoldIssue {
  return extra ? { code, message, ...extra } : { code, message };
}

export function isOptionalSlotKey(key: string): boolean {
  return OPTIONAL_SLOT_KEYS.some((name) => key.endsWith(`:${name}`));
}

export function sha25612(value: string): string {
  return sha256Text(value).slice(0, 12);
}

export function slotPlaceholder(key: string): string {
  return `${REQUIRED_MARKER}${key}⟫`;
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function nowIsoSeconds(): string {
  return new Date().toISOString().slice(0, 19);
}

/** 严格读取 JSON 对象：仅文件不存在时返回 `{ ok: true, data: null }`；损坏 JSON/IO/非对象均 Fail-Closed 返回错误。 */
export function readJsonObject(
  filePath: string,
): Result<Record<string, unknown> | null, FsReadErrorCode | "invalid_shape"> {
  if (!existsSync(filePath)) {
    return { ok: true, data: null };
  }
  const res = readJsonFile(filePath);
  if (!res.ok) {
    return res;
  }
  if (!isPlainRecord(res.data)) {
    return {
      ok: false,
      code: "invalid_shape",
      message: `JSON 根节点必须为对象：${filePath}`,
    };
  }
  return { ok: true, data: res.data };
}

export function cleanCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value).trim();
  return text.replaceAll("|", "／").replaceAll("\n", " ").replace(/\s+/g, " ");
}

export function splitValues(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  return raw.split(/[、,，/／]/).map((item) => item.trim()).filter(Boolean);
}

export function moduleName(entry: Readonly<Record<string, unknown>>): string {
  const name = typeof entry["module"] === "string" ? entry["module"].trim() : "";
  if (name) return name;
  const relPath = typeof entry["path"] === "string" ? entry["path"] : "";
  const stem = relPath ? basename(relPath, extname(relPath)) : "";
  return stem.replace("模块设计", "").trim() || String(entry["id"] ?? "");
}

export function renderBlock(blockId: string, body: string): string {
  const trimmed = body.replace(/^\n+|\n+$/g, "");
  const digest = sha25612(trimmed);
  return `<!-- scaffold:begin id=${blockId} hash=${digest} -->\n${trimmed}\n<!-- scaffold:end id=${blockId} -->`;
}

export function pageCollisionKeys(context: ScaffoldContext): Set<string> {
  const sourcePages = context.allPages.length > 0 ? context.allPages : context.pages;
  const entries: Array<readonly [string, string]> = [];
  for (const page of sourcePages) {
    const nm = typeof page["name"] === "string" ? page["name"] : "";
    if (nm) {
      entries.push([String(page["source_file_id"] ?? ""), nm]);
    }
  }
  return buildPageCollisionKeys(entries);
}

export function pageDisplayName(
  context: ScaffoldContext,
  page: Readonly<Record<string, unknown>>,
  stripPrefix = true,
): string {
  const rawName = typeof page["name"] === "string" ? page["name"] : "";
  if (!rawName) return "";
  if (!stripPrefix) return rawName.trim();
  const colliding = pageCollisionKeys(context);
  return resolvePageDisplayName(
    rawName,
    String(page["source_file_id"] ?? ""),
    colliding,
    true,
  );
}

export function pageMatchTokens(page: Readonly<Record<string, unknown>>): Set<string> {
  const tokens = new Set<string>();
  const pname = typeof page["name"] === "string" ? page["name"].trim() : "";
  if (pname.length >= 2) {
    tokens.add(pname);
    const stripped = stripPageCodePrefix(pname);
    if (stripped.length >= 2) tokens.add(stripped);
  }
  const blocks = Array.isArray(page["blocks"]) ? page["blocks"] : [];
  for (const block of blocks) {
    if (!isPlainRecord(block)) continue;
    for (const f of Array.isArray(block["fields"]) ? block["fields"] : []) {
      if (!isPlainRecord(f)) continue;
      const fname = typeof f["name"] === "string" ? f["name"].trim() : "";
      if (fname.length >= 2 && !GENERIC_MATCH_STOPWORDS.has(fname)) tokens.add(fname);
    }
    for (const op of Array.isArray(block["operations"]) ? block["operations"] : []) {
      if (!isPlainRecord(op)) continue;
      const oname = typeof op["name"] === "string" ? op["name"].trim() : "";
      if (oname.length >= 2 && !GENERIC_MATCH_STOPWORDS.has(oname)) tokens.add(oname);
    }
  }
  return tokens;
}

function walkActiveJson(root: string, dir: string): string | null {
  let entries: string[];
  try {
    entries = readdirSync(dir).sort();
  } catch (err) {
    if (isMissingPathError(err)) return null;
    throw err;
  }
  for (const name of entries) {
    const full = join(dir, name);
    if (isDirPath(full)) {
      const hit = walkActiveJson(root, full);
      if (hit) return hit;
    } else if (name === "active.json" && isFilePath(full)) {
      return toPosixPath(relative(resolve(root), resolve(full)));
    }
  }
  return null;
}

export function activeTransaction(root: string): string | null {
  const changeRoot = join(root, ".workflow", "runtime", "design-change");
  if (!isDirPath(changeRoot)) return null;
  return walkActiveJson(root, changeRoot);
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function fieldNotesHumanLines(body: readonly string[]): string[] {
  return body.filter(
    (line) =>
      line.trim().length > 0 &&
      !/^#####\s+字段口径补充\s*$/.test(line) &&
      !line.trim().startsWith("<!--"),
  );
}
