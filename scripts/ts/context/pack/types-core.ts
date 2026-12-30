/**
 * context-pack 公共类型、常量与路径/参数校验辅助（迁自 scripts/python/context-pack.py）。
 */

import { existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import {
  isPlainRecord,
  readJsonFile,
  resolveWithinRoot,
  splitLines,
} from "../../lib/index.ts";

export const MANIFEST_REL_POSIX = "contracts/context-loading.manifest.json" as const;
export const GENERATED_PACK_RE = /^\d{3}-[A-Za-z0-9_.-]+\.md$/;
export const DESIGN_FRAGMENT_PACK = "design-fragment" as const;

export const VALID_CONTEXT_STAGES = ["align", "design", "prd", "prototype", "review", "fix"] as const;
export type ContextStage = (typeof VALID_CONTEXT_STAGES)[number];

export const VALID_MODES = ["simple", "full"] as const;
export type ContextMode = (typeof VALID_MODES)[number];

export const RULE_BULLET_META_KEYS: ReadonlySet<string> = new Set([
  "适用范围", "说明", "备注", "适用角色", "生效范围", "定义",
  "适用场景", "规则说明", "规则总纲", "总纲", "通用说明", "导语",
  "注意事项", "背景说明", "规则概述", "规则背景",
]);

const RULE_BULLET_META_PREFIXES = [
  "规则说明", "规则总纲", "规则概述", "规则背景",
  "适用范围", "适用场景", "适用角色", "生效范围",
] as const;

export const RULE_BULLET_PREFIX_RE =
  /^(?:规则(?:[A-Z0-9一二三四五六七八九十甲乙丙丁戊己庚辛壬癸])|[A-Z]{2,}-\d+|R\d+)/;

const INVALID_PAGE_CHARS_RE = /[<>:"|?*\x00-\x1f]/;

export interface ContextSectionSpec {
  readonly stage: string;
  readonly source: string;
  readonly selector?: string;
  readonly shared?: boolean;
  readonly reuse_note?: string;
}

export interface ContextPackSpec {
  readonly purpose?: string;
  readonly sections?: readonly string[];
  readonly mode_sections?: Readonly<Record<string, readonly string[]>>;
  readonly card_sections?: Readonly<Record<string, readonly string[]>>;
  readonly example_sections?: Readonly<Record<string, readonly string[]>>;
}

export interface ContextStageSpec {
  readonly passes?: Readonly<Record<string, readonly string[]>>;
  readonly packs?: Readonly<Record<string, ContextPackSpec>>;
}

export interface SubagentRoleSpec {
  readonly allowed?: Readonly<Record<string, {
    readonly passes?: readonly string[];
    readonly packs?: readonly string[];
  }>>;
}

export interface ContextManifest {
  readonly version: number;
  readonly stages: Readonly<Record<string, ContextStageSpec>>;
  readonly sections: Readonly<Record<string, ContextSectionSpec>>;
  readonly subagent_roles?: Readonly<Record<string, SubagentRoleSpec>>;
}

export interface BuiltSection {
  readonly id: string;
  readonly source: string;
  readonly source_hash: string;
  readonly content_hash: string;
  readonly selector: string;
  readonly content: string;
  readonly characters: number;
  readonly lines: number;
  readonly module?: string;
  readonly closure_files?: readonly { readonly id: string; readonly path: string }[];
  readonly closure_source_hashes?: Readonly<Record<string, string>>;
  readonly fragment_meta?: {
    readonly design_lines: number;
    readonly fragment_lines: number;
    readonly closure_ids: readonly string[];
    readonly module_files: readonly string[];
    readonly unresolved_pages: readonly string[];
  };
  readonly page_slice_meta?: PageSliceMeta;
}

export interface PageSliceMeta {
  readonly page_key: string;
  readonly page_name: string;
  readonly module: string;
  readonly module_id: string;
  readonly target_prd_slot_path: string;
  readonly target_prototype_files: readonly string[];
  readonly applicable_system_rules: readonly string[];
  readonly stripped_sibling_pages: readonly string[];
  readonly source_files: readonly string[];
  readonly source_hashes: Readonly<Record<string, string>>;
}

export interface PageBlock {
  readonly name: string;
  readonly start: number;
  readonly end: number;
  readonly attributes: Record<string, string>;
}

export interface BudgetInfo {
  readonly max_tokens?: number;
  readonly tokens?: number;
  readonly within_budget?: boolean;
  readonly method?: string;
  readonly warning?: string;
}

export interface StaleItem {
  readonly source: string;
  readonly reason: string;
  readonly expected?: string;
  readonly actual?: string;
  readonly message?: string;
}

export interface ContextError extends Error {
  readonly isToolError?: boolean;
}

export function makeContextError(message: string, isToolError = false): ContextError {
  const err: Error & { isToolError?: boolean } = new Error(message);
  if (isToolError) {
    err.isToolError = true;
  }
  return err;
}

export function isRuleMetaKey(name: string): boolean {
  return RULE_BULLET_META_KEYS.has(name) || RULE_BULLET_META_PREFIXES.some((p) => name.startsWith(p));
}

export function isContextStage(value: string): value is ContextStage {
  return (VALID_CONTEXT_STAGES as readonly string[]).includes(value);
}

export function isContextMode(value: string): value is ContextMode {
  return (VALID_MODES as readonly string[]).includes(value);
}

/** 与 Python `len(text.splitlines())` 对齐的行数统计（且安全不拆 `\u2028`/`\u2029`）。 */
export function countLines(text: string): number {
  if (!text) {
    return 0;
  }
  const lines = splitLines(text);
  return lines[lines.length - 1] === "" ? lines.length - 1 : lines.length;
}

export function normalizePageLookup(value: unknown): string {
  const text = String(value ?? "").replace(/\s+/g, "").toLowerCase();
  return text.endsWith("页") ? text.slice(0, -1) : text;
}

export function expectedContextRoot(projectRoot: string, stage: string): string {
  return join(resolve(projectRoot), ".workflow", "runtime", "context", stage);
}

export function validatePageToken(rawPage: unknown, projectRoot: string, stage: string): string {
  if (typeof rawPage !== "string" || !rawPage.trim()) {
    throw makeContextError(`页面标识非法: ${JSON.stringify(rawPage)}`, true);
  }
  if (INVALID_PAGE_CHARS_RE.test(rawPage)) {
    throw makeContextError(`页面标识包含非法字符: ${JSON.stringify(rawPage)}`, true);
  }
  if (rawPage.includes("/") || rawPage.includes("\\") || rawPage === "." || rawPage === "..") {
    throw makeContextError(`页面标识不得包含路径分隔符或越界片段: ${JSON.stringify(rawPage)}`, true);
  }
  const pagesRoot = resolve(expectedContextRoot(projectRoot, stage), "pages");
  const candidate = resolve(pagesRoot, rawPage);
  const check = resolveWithinRoot(pagesRoot, rawPage, { allowRoot: false, rejectTraversal: true, checkRealpath: false });
  if (!check.ok) {
    throw makeContextError(`页面路径越界: ${JSON.stringify(rawPage)}`, true);
  }
  if (dirname(candidate) !== pagesRoot) {
    throw makeContextError(`页面路径必须位于 pages 单层目录下: ${JSON.stringify(rawPage)}`, true);
  }
  return rawPage;
}

export function validateOutputDir(projectRoot: string, stage: string, outputDir: string): string {
  const rootResolved = resolve(projectRoot);
  const expected = expectedContextRoot(rootResolved, stage);
  const resolved = resolve(outputDir);
  const rootCheck = resolveWithinRoot(rootResolved, resolved, {
    allowRoot: false,
    checkRealpath: existsSync(rootResolved),
    rejectTraversal: true,
  });
  if (!rootCheck.ok) {
    throw makeContextError(
      `上下文输出目录必须位于项目运行时目录: ${expected}；收到: ${resolved}`,
      true,
    );
  }
  const check = resolveWithinRoot(expected, resolved, {
    allowRoot: true,
    checkRealpath: existsSync(expected),
    rejectTraversal: true,
  });
  if (!check.ok) {
    throw makeContextError(
      `上下文输出目录必须位于项目运行时目录: ${expected}；收到: ${resolved}`,
      true,
    );
  }
  return resolved;
}

export function parseJsonMapping(filePath: string | undefined): Record<string, string> | null {
  if (filePath === undefined) {
    return null;
  }
  const res = readJsonFile(filePath);
  if (!res.ok) {
    throw makeContextError(`适用性文件格式错误: ${filePath}: ${res.message}`, true);
  }
  if (!isPlainRecord(res.data)) {
    throw makeContextError(`适用性文件必须是对象: ${filePath}`, true);
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(res.data)) {
    out[key] = String(value);
  }
  return out;
}

export function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

export function toStringArrayRecord(value: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!isPlainRecord(value)) {
    return out;
  }
  for (const [k, v] of Object.entries(value)) {
    out[k] = toStringArray(v);
  }
  return out;
}
