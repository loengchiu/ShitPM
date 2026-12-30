/**
 * `scaffold-check` 共享问题结构、判空规则与文本格式化纯核心。
 */

import { sha256Text } from "../../lib/index.ts";

export const SCAFFOLD_PLACEHOLDER = "⟪SCAFFOLD_REQUIRED:" as const;
export const KEY_FIELD_TERMS: readonly string[] = [
  "金额", "费", "税", "率", "比例", "状态", "权限", "角色",
  "日期", "周期", "计算", "合计", "汇总",
];
export const BAD_VALUE_TERMS: readonly string[] = [
  "同上", "待补充", "待定", "见设计", "详见设计", "见 Design", "见原型", "TBD", "TODO",
];
export const SHORT_PLACEHOLDERS: ReadonlySet<string> = new Set(["", "—", "-", "略"]);
export const EMPTY_WORDS: ReadonlySet<string> = new Set(["正常显示", "操作成功", "成功"]);

export interface ScaffoldCheckIssue {
  readonly severity: "error" | "warning";
  readonly code: string;
  readonly message: string;
  readonly [extra: string]: unknown;
}

export function makeScaffoldCheckIssue(
  severity: "error" | "warning",
  code: string,
  message: string,
  extra: Readonly<Record<string, unknown>> = {},
): ScaffoldCheckIssue {
  return { severity, code, message, ...extra };
}

export function sha256Hex(value: string): string {
  return sha256Text(value);
}

export function isBadScaffoldValue(value: string): boolean {
  const text = String(value || "").replace(/\s+/g, "");
  if (SHORT_PLACEHOLDERS.has(text)) return true;
  if (text.includes(SCAFFOLD_PLACEHOLDER)) return true;
  const lower = text.toLowerCase();
  return BAD_VALUE_TERMS.some((term) => lower.includes(term.toLowerCase()));
}

export function scopeHintWarnings(
  target: string,
  moduleNames: readonly string[],
  covered: readonly string[],
): ScaffoldCheckIssue[] {
  const unique = [...new Set(moduleNames.filter(Boolean))];
  const coveredSet = new Set(covered);
  const coveredUnique = unique.filter((name) => coveredSet.has(name));
  if (unique.length < 2 || coveredUnique.length === 0 || coveredUnique.length >= unique.length) {
    return [];
  }
  const missing = unique.filter((name) => !coveredSet.has(name));
  const firstCovered = coveredUnique[0] ?? "";
  return [
    makeScaffoldCheckIssue(
      "warning",
      "scope_hint",
      `设计集含 ${unique.length} 个非空模块，当前产物仅覆盖 ${coveredUnique.length} 个；如只需检查其中模块，请追加 --module ${firstCovered}`,
      {
        target,
        covered_modules: coveredUnique,
        missing_modules: missing,
        suggested_command: `node scripts/ts/scaffold-check.ts --project-root . --target ${target} --module ${firstCovered}`,
      },
    ),
  ];
}

export function formatScaffoldCheckText(
  errors: readonly ScaffoldCheckIssue[],
  warnings: readonly ScaffoldCheckIssue[],
): string {
  const lines: string[] = [];
  for (const item of errors) lines.push(`[ERROR] ${item.code}: ${item.message}`);
  for (const item of warnings) lines.push(`[WARNING] ${item.code}: ${item.message}`);
  lines.push(`汇总: ${errors.length} error, ${warnings.length} warning`);
  return lines.join("\n");
}
