/**
 * Design Index 读写、校验与只读验证加载 pass（迁自 scripts/python/design-index.py）。
 *
 * 闭环体检第 2 批缺陷：
 * - 统一 `validateIndex` / `check` / `loadVerifiedIndex` 对 `page_extraction_empty` 的口径：
 *   只要 `expected.errors` 含 `page_extraction_empty`，一律显式判无效并返回统一中文错误信息。
 */

import { join, resolve } from "node:path";
import type { Result } from "../../ir/ir-v2.ts";
import { isFilePath, isPlainRecord, readJsonFile, writeUtf8 } from "../../lib/index.ts";
import {
  INDEX_RELATIVE_POSIX,
  OPTIONAL_PAGE_PROJECTION_ATTRIBUTES,
  V2_NEW_TOP_LEVEL_KEYS,
  V2_STATE_PATH_ERROR_CODES,
} from "../frontends/common.ts";
import { canonicalJsonCompact } from "../material-revision.ts";
import { compileIndex } from "./compile-pass.ts";
import { ROLE_CONSISTENCY_WARNING_CODES } from "./role-consistency-pass.ts";

const EXTERNAL_WARNING_CODES: ReadonlySet<string> = new Set([
  "verification_rule_id_missing_in_design",
  ...ROLE_CONSISTENCY_WARNING_CODES,
]);

export const PAGE_EXTRACTION_EMPTY_MESSAGE =
  "Design 索引页面实体为空（page_extraction_empty）：已提取区块/字段/操作但没有页面，页面层对账会静默空转，调用方须先修正页面标题写法";

export function indexPath(projectRoot: string): string {
  return join(resolve(projectRoot), INDEX_RELATIVE_POSIX);
}

function stableStringifyPretty(value: unknown, indent = 0): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return "[]";
    }
    const pad = "  ".repeat(indent + 1);
    const closePad = "  ".repeat(indent);
    return `[\n${value.map((item) => `${pad}${stableStringifyPretty(item, indent + 1)}`).join(",\n")}\n${closePad}]`;
  }
  if (!isPlainRecord(value)) {
    return JSON.stringify(value);
  }
  const keys = Object.keys(value).sort().filter((k) => value[k] !== undefined);
  if (keys.length === 0) {
    return "{}";
  }
  const pad = "  ".repeat(indent + 1);
  const closePad = "  ".repeat(indent);
  return `{\n${keys.map((k) => `${pad}${JSON.stringify(k)}: ${stableStringifyPretty(value[k], indent + 1)}`).join(",\n")}\n${closePad}}`;
}

export function writeIndex(projectRoot: string, data: Readonly<Record<string, unknown>>): string {
  const target = indexPath(projectRoot);
  writeUtf8(target, `${stableStringifyPretty(data)}\n`);
  return target;
}

export function loadIndex(projectRoot: string): Result<Record<string, unknown>, "not_found" | "invalid_index"> {
  const target = indexPath(projectRoot);
  if (!isFilePath(target)) {
    return { ok: false, code: "not_found", message: `Design 索引不存在: ${target}` };
  }
  const res = readJsonFile(target);
  if (!res.ok) {
    return { ok: false, code: "invalid_index", message: `Design 索引无法读取: ${target}: ${res.message}` };
  }
  if (!isPlainRecord(res.data)) {
    return { ok: false, code: "invalid_index", message: "Design 索引顶层必须是对象" };
  }
  return { ok: true, data: res.data };
}

export function hasErrorCode(data: Readonly<Record<string, unknown>> | null, code: string): boolean {
  if (!data) {
    return false;
  }
  const errors = data["errors"];
  return Array.isArray(errors) && errors.some((item) => isPlainRecord(item) && item["code"] === code);
}

export function isUnsupportedFormat(data: Readonly<Record<string, unknown>> | null): boolean {
  return hasErrorCode(data, "unsupported_format");
}

export function hasPageExtractionEmpty(data: Readonly<Record<string, unknown>> | null): boolean {
  return hasErrorCode(data, "page_extraction_empty");
}

function compatibleExpectedForOldPages(
  stored: Readonly<Record<string, unknown>>,
  expected: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const storedPagesMap = new Map<string, Record<string, unknown>>();
  const storedPages = stored["pages"];
  if (Array.isArray(storedPages)) {
    for (const p of storedPages) {
      if (isPlainRecord(p) && typeof p["id"] === "string" && p["id"]) {
        storedPagesMap.set(p["id"], p);
      }
    }
  }
  const expectedPages = Array.isArray(expected["pages"]) ? expected["pages"] : [];
  const pages = expectedPages.map((p) => {
    if (!isPlainRecord(p) || typeof p["id"] !== "string") {
      return p;
    }
    const storedPage = storedPagesMap.get(p["id"]);
    if (!storedPage) {
      return p;
    }
    const storedAttrs = isPlainRecord(storedPage["attributes"]) ? storedPage["attributes"] : {};
    const expAttrs = isPlainRecord(p["attributes"]) ? { ...p["attributes"] } : {};
    for (const key of OPTIONAL_PAGE_PROJECTION_ATTRIBUTES) {
      if (!(key in storedAttrs)) {
        delete expAttrs[key];
      }
    }
    return { ...p, attributes: expAttrs };
  });
  return { ...expected, pages };
}

function omitKeys(obj: Readonly<Record<string, unknown>>, keys: ReadonlySet<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!keys.has(k)) {
      out[k] = v;
    }
  }
  return out;
}

function stripExternalWarnings(doc: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const warnings = doc["warnings"];
  if (!Array.isArray(warnings)) {
    return { ...doc };
  }
  return {
    ...doc,
    warnings: warnings.filter(
      (w) => !(isPlainRecord(w) && typeof w["code"] === "string" && EXTERNAL_WARNING_CODES.has(w["code"])),
    ),
  };
}

export interface ValidateIndexResult {
  readonly valid: boolean;
  readonly expected: Record<string, unknown>;
  readonly reason: string | null;
}

export function validateIndex(
  projectRoot: string,
  storedInput?: Readonly<Record<string, unknown>> | null,
  requireCurrentFormat = false,
): ValidateIndexResult {
  const compiledRes = compileIndex(projectRoot, requireCurrentFormat);
  if (!compiledRes.ok) {
    return { valid: false, expected: {}, reason: compiledRes.message };
  }
  const expected = compiledRes.data;

  let stored: Readonly<Record<string, unknown>>;
  if (storedInput !== undefined && storedInput !== null) {
    stored = storedInput;
  } else {
    const loadRes = loadIndex(projectRoot);
    if (!loadRes.ok) {
      return { valid: false, expected, reason: loadRes.message };
    }
    stored = loadRes.data;
  }

  let compareStored: Record<string, unknown> = { ...stored };
  let compareExpected: Record<string, unknown> = expected;
  let knownExpected: Record<string, unknown> = expected;

  const sameFileSha = canonicalJsonCompact(stored["file_sha256"]) === canonicalJsonCompact(expected["file_sha256"]);
  if (sameFileSha) {
    knownExpected = compatibleExpectedForOldPages(stored, expected);
    compareExpected = knownExpected;
    if (stored["schema_version"] === "design-index/v1" && expected["schema_version"] === "design-index/v2") {
      compareStored = omitKeys(stored, new Set(["schema_version"]));
      const rawErrors = Array.isArray(knownExpected["errors"]) ? knownExpected["errors"] : [];
      const filteredErrors = rawErrors.filter(
        (err) => !(isPlainRecord(err) && typeof err["code"] === "string" && V2_STATE_PATH_ERROR_CODES.has(err["code"])),
      );
      const compatSummary = isPlainRecord(knownExpected["summary"])
        ? { ...knownExpected["summary"], errors: filteredErrors.length }
        : { errors: filteredErrors.length };
      compareExpected = {
        ...omitKeys(knownExpected, new Set(["schema_version", ...V2_NEW_TOP_LEVEL_KEYS])),
        errors: filteredErrors,
        summary: compatSummary,
      };
      knownExpected = compareExpected;
    } else {
      compareStored = stripExternalWarnings(compareStored);
      compareExpected = stripExternalWarnings(compareExpected);
      knownExpected = compareExpected;
    }
  }

  // 优先检查关键空集：与 loadVerifiedIndex / check 口径 100% 统一
  if (hasPageExtractionEmpty(expected)) {
    return { valid: false, expected, reason: PAGE_EXTRACTION_EMPTY_MESSAGE };
  }

  if (canonicalJsonCompact(compareStored) !== canonicalJsonCompact(compareExpected)) {
    if (!sameFileSha) {
      return { valid: false, expected, reason: "Design 文件指纹不一致" };
    }
    const storedCmp = omitKeys(compareStored, new Set(["state_machines"]));
    const expectedCmp = omitKeys(knownExpected, new Set(["state_machines"]));
    if (canonicalJsonCompact(storedCmp) !== canonicalJsonCompact(expectedCmp)) {
      const storedCore = omitKeys(storedCmp, new Set(["states"]));
      const expectedCore = omitKeys(expectedCmp, new Set(["states"]));
      if (canonicalJsonCompact(storedCore) !== canonicalJsonCompact(expectedCore)) {
        return { valid: false, expected, reason: "索引内容与 Design 文件的确定性编译结果不一致" };
      }
    }
  }

  if (isUnsupportedFormat(expected)) {
    return { valid: false, expected, reason: "Design 索引无法编译（不支持的格式）" };
  }
  if (hasErrorCode(expected, "invalid_type")) {
    return { valid: false, expected, reason: "设计集清单存在非法 type，索引不可用（此前会静默编译为空索引）" };
  }
  return { valid: true, expected, reason: null };
}

export function loadVerifiedIndex(projectRoot: string): {
  index: Record<string, unknown> | null;
  error: string | null;
  fromFile: boolean;
} {
  const loadRes = loadIndex(projectRoot);
  if (!loadRes.ok) {
    if (loadRes.code === "not_found") {
      const compiledRes = compileIndex(projectRoot);
      if (!compiledRes.ok) {
        return { index: null, error: compiledRes.message, fromFile: false };
      }
      const compiled = compiledRes.data;
      if (isUnsupportedFormat(compiled)) {
        return { index: compiled, error: null, fromFile: false };
      }
      if (hasErrorCode(compiled, "invalid_type")) {
        return { index: null, error: "设计集清单存在非法 type，索引不可用：调用方须先修正清单", fromFile: false };
      }
      if (hasPageExtractionEmpty(compiled)) {
        return { index: null, error: PAGE_EXTRACTION_EMPTY_MESSAGE, fromFile: false };
      }
      return { index: compiled, error: null, fromFile: false };
    }
    return { index: null, error: loadRes.message, fromFile: true };
  }

  const { valid, expected, reason } = validateIndex(projectRoot, loadRes.data);
  if (hasPageExtractionEmpty(expected)) {
    return { index: null, error: PAGE_EXTRACTION_EMPTY_MESSAGE, fromFile: true };
  }
  if (!valid) {
    if (isUnsupportedFormat(expected)) {
      return { index: expected, error: null, fromFile: true };
    }
    return { index: null, error: reason, fromFile: true };
  }
  return { index: expected, error: null, fromFile: true };
}
