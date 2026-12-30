/**
 * Design 域内部运行时窄化辅助（零 `as` 强转、零 `!` 非空断言）。
 */

import { isPlainRecord } from "../lib/index.ts";

export function asRecordArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(isPlainRecord);
}

export function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

export function asStringRecord(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isPlainRecord(value)) {
    return out;
  }
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string") {
      out[k] = v;
    }
  }
  return out;
}

export function getRecord(value: unknown): Record<string, unknown> {
  return isPlainRecord(value) ? value : {};
}
