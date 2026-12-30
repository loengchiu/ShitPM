/**
 * 材料资产统一版本与来源标识计算（迁自 scripts/python/material_revision.py）。
 */

import { isPlainRecord, readUtf8, sha256Text, toPosixPath } from "../lib/index.ts";

export interface MaterialSourceInput {
  readonly source_id?: string;
  readonly path: string;
  readonly sha256: string;
}

export interface CanonicalMaterialSource {
  readonly source_id: string;
  readonly path: string;
  readonly sha256: string;
}

/** 递归按键字典序规范化 JSON 序列化（对齐 Python sort_keys=True, separators=(',', ':')）。 */
export function canonicalJsonCompact(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonCompact(item)).join(",")}]`;
  }
  if (!isPlainRecord(value)) {
    return JSON.stringify(value);
  }
  const keys = Object.keys(value).sort();
  const pairs: string[] = [];
  for (const key of keys) {
    const val = value[key];
    if (val === undefined) {
      continue;
    }
    pairs.push(`${JSON.stringify(key)}:${canonicalJsonCompact(val)}`);
  }
  return `{${pairs.join(",")}}`;
}

function hashObject(value: unknown): string {
  return sha256Text(canonicalJsonCompact(value));
}

/** 按材料索引的 UTF-8（剥离前导 BOM）文本规则计算来源文件哈希。 */
export function fileDigest(filePath: string): string {
  return sha256Text(readUtf8(filePath));
}

/** 把材料路径规范为项目内 POSIX 路径。 */
export function normalizedSourcePath(value: string): string {
  return toPosixPath(value);
}

/** 根据规范化的材料相对路径生成 16 位稳定来源 ID。 */
export function sourceIdFor(value: string): string {
  return sha256Text(normalizedSourcePath(value)).slice(0, 16);
}

/** 提取并按 path 排序参与版本计算的来源元数据。 */
export function canonicalSources(
  sources: readonly MaterialSourceInput[],
): CanonicalMaterialSource[] {
  const result = sources.map((item) => {
    const normalizedPath = normalizedSourcePath(item.path);
    return {
      source_id: item.source_id && item.source_id.length > 0 ? item.source_id : sourceIdFor(normalizedPath),
      path: normalizedPath,
      sha256: item.sha256,
    };
  });
  return result.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** 计算统一格式的材料版本：`sha256:<64位十六进制>`。 */
export function materialRevision(sources: readonly MaterialSourceInput[]): string {
  return `sha256:${hashObject(canonicalSources(sources))}`;
}
