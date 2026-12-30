/**
 * Design IR v2 双指纹规范化计算核心（迁自 scripts/python/ir_v2_extract.py）。
 *
 * 确保 JSON 规范化与哈希结果与 Python `design-index/v2` 逐字节对齐。
 */

import type { NormalizedGlossaryEntry, SemanticHashFileRecord } from "../../ir/ir-v2.ts";
import { isPlainRecord, sha256Text } from "../../lib/index.ts";
import { canonicalJsonCompact } from "../material-revision.ts";
import { hasUncoveredStructuredContent } from "./rules-core.ts";

export const NON_SEMANTIC_KEYS: ReadonlySet<string> = new Set([
  "line",
  "path",
  "source_path",
  "file_sha256",
  "warnings",
  "experience",
]);

const PUNCT_MAP: Readonly<Record<string, string>> = {
  "：": ":",
  "，": ",",
  "；": ";",
  "（": "(",
  "）": ")",
  "、": ",",
  "\u3000": " ",
};

const PUNCT_RE = /[：，；（） 、\u3000]/g;

const ENTITY_BUCKET_KEYS = [
  "pages",
  "blocks",
  "fields",
  "operations",
  "states",
  "state_machines",
  "rules",
  "journeys",
] as const;

export function normalizeSemanticValue(value: unknown): unknown {
  if (typeof value === "string") {
    const translated = value.trim().replace(PUNCT_RE, (ch) => PUNCT_MAP[ch] ?? ch);
    return translated.replace(/\s+/g, " ");
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeSemanticValue(item));
  }
  if (isPlainRecord(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      if (NON_SEMANTIC_KEYS.has(key)) {
        continue;
      }
      sorted[key] = normalizeSemanticValue(value[key]);
    }
    return sorted;
  }
  return value;
}

export function canonicalSha256(obj: unknown): string {
  return sha256Text(canonicalJsonCompact(obj));
}

/**
 * 计算集合级 `semantic_sha256` 与文件级 `file_semantic_sha256`。
 *
 * - `map` / `guide` 文件、零实体文件、以及含未覆盖结构化口径的 `system`/`contract` 文件
 *   绝不写入 `file_semantic_sha256`，以 `{file_id: file_sha256}` 纳入集合级 `fallback_files`。
 */
export function computeSemanticHashes(
  merged: Readonly<Record<string, unknown>>,
  fileRecords: readonly SemanticHashFileRecord[],
  glossaryTermsByFile?: Readonly<Record<string, readonly NormalizedGlossaryEntry[]>>,
): { semantic_sha256: string; file_semantic_sha256: Record<string, string> } {
  const buckets = new Map<string, Record<string, unknown[]>>();
  for (const rec of fileRecords) {
    buckets.set(rec.file_id, {
      pages: [],
      blocks: [],
      fields: [],
      operations: [],
      states: [],
      state_machines: [],
      rules: [],
      journeys: [],
      glossary_terms: [],
    });
  }

  for (const key of ENTITY_BUCKET_KEYS) {
    const list = merged[key];
    if (!Array.isArray(list)) {
      continue;
    }
    for (const item of list) {
      if (!isPlainRecord(item)) {
        continue;
      }
      const fid =
        typeof item["file_id"] === "string" && item["file_id"]
          ? item["file_id"]
          : typeof item["source_file_id"] === "string"
            ? item["source_file_id"]
            : "";
      const bucket = buckets.get(fid);
      if (bucket && bucket[key]) {
        bucket[key].push(normalizeSemanticValue(item));
      }
    }
  }

  if (glossaryTermsByFile) {
    for (const [fid, terms] of Object.entries(glossaryTermsByFile)) {
      const bucket = buckets.get(fid);
      if (bucket) {
        bucket["glossary_terms"] = terms.map((t) => normalizeSemanticValue(t));
      }
    }
  }

  const fileSemanticSha256: Record<string, string> = {};
  const collectionEntities: Record<string, Record<string, unknown[]>> = {};
  const fallbackFiles: Record<string, string> = {};

  const sortedRecords = [...fileRecords].sort((a, b) =>
    a.file_id < b.file_id ? -1 : a.file_id > b.file_id ? 1 : 0,
  );
  for (const rec of sortedRecords) {
    const fid = rec.file_id;
    const ftype = rec.file_type;
    if (ftype === "map" || ftype === "guide") {
      fallbackFiles[fid] = rec.file_sha256;
      continue;
    }
    if ((ftype === "system" || ftype === "contract") && hasUncoveredStructuredContent(rec.content, ftype)) {
      fallbackFiles[fid] = rec.file_sha256;
      continue;
    }
    const bucket = buckets.get(fid);
    if (!bucket) {
      fallbackFiles[fid] = rec.file_sha256;
      continue;
    }
    const hasAnyEntity = Object.values(bucket).some((arr) => arr.length > 0);
    if (!hasAnyEntity) {
      fallbackFiles[fid] = rec.file_sha256;
      continue;
    }
    fileSemanticSha256[fid] = canonicalSha256(bucket);
    collectionEntities[fid] = bucket;
  }

  const semanticSha256 = canonicalSha256({
    entities: collectionEntities,
    fallback_files: fallbackFiles,
  });

  return {
    semantic_sha256: semanticSha256,
    file_semantic_sha256: fileSemanticSha256,
  };
}
