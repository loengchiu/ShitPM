/**
 * prd-style-lint 类型定义、常量与文本/JSON 格式化核心（迁自 scripts/python/prd-style-lint.py）。
 */

import { resolve } from "node:path";
import { isPlainRecord, readJsonFile } from "../../lib/index.ts";

export type StyleSeverity = "error" | "warning" | "info";

export interface StyleIssue {
  readonly code: string;
  readonly severity: StyleSeverity;
  readonly line: number;
  readonly message: string;
  readonly suggestion: string;
}

export interface StyleLintSummary {
  readonly error: number;
  readonly warning: number;
  readonly info: number;
}

export interface StyleLintJsonReport {
  readonly issues: readonly StyleIssue[];
  readonly summary: StyleLintSummary;
}

export interface PrdWritingProfile {
  readonly funcReqKeywords: readonly string[];
  readonly placeholderPatterns: readonly string[];
}

export const PLACEHOLDER_FALLBACK: readonly string[] = [
  "按配置",
  "按规范",
  "同常规",
  "待补充",
  "详见原型",
  "待定",
  "按业务规则",
  "具体数值见",
  "用于承载",
  "用于支撑",
  "符合操作",
  "TBD",
  "TODO",
];

export const EXCLUDED_CAUSE_PHRASE_WORDS: ReadonlySet<string> = new Set([
  "方便用户",
  "避免用户",
  "需支持",
  "需考虑",
]);

export const BUILTIN_PLACEHOLDER_ERRORS: readonly string[] = ["⟪SCAFFOLD_REQUIRED:"];

export const PLACEHOLDER_ERROR_TERMS: ReadonlySet<string> = new Set([
  "待补充",
  "待定",
  "TBD",
  "TODO",
  "所属对象：",
  ...BUILTIN_PLACEHOLDER_ERRORS,
]);

export const PLACEHOLDER_RULES: Readonly<Record<string, RegExp>> = {
  待定: /(?<![\u4e00-\u9fa5])待定(?!性|稿|人|项|状态|原因|结论|计划|方案)/,
  待补充: /(?<![\u4e00-\u9fa5])待补充(?!说明|材料|资料|附件|内容|信息|证据|记录|明细|清单)/,
};

export const DEFAULT_FUNC_REQ_KEYWORDS: readonly string[] = ["功能需求"];

export const STABLE_ID_PATTERN =
  /(MODULE|PAGE|FIELD|RULE|FLOW|REL|PERM|STATE)-(design|prd|prototype)-\d{3}/g;

export function makeIssue(
  code: string,
  severity: StyleSeverity,
  line: number,
  message: string,
  suggestion: string,
): StyleIssue {
  return { code, severity, line, message, suggestion };
}

export function loadPrdWritingProfile(repoRoot?: string): PrdWritingProfile {
  const base = repoRoot
    ? resolve(repoRoot)
    : resolve(import.meta.dirname, "../../../..");
  const profilePath = resolve(base, "contracts", "prd-writing.profile.json");
  const res = readJsonFile(profilePath);
  if (!res.ok || !isPlainRecord(res.data)) {
    return {
      funcReqKeywords: DEFAULT_FUNC_REQ_KEYWORDS,
      placeholderPatterns: PLACEHOLDER_FALLBACK,
    };
  }
  const constraints = isPlainRecord(res.data["constraints"]) ? res.data["constraints"] : {};
  const metrics = isPlainRecord(res.data["metrics"]) ? res.data["metrics"] : {};
  const rawForbidden = Array.isArray(constraints["forbidden_expressions"])
    ? constraints["forbidden_expressions"].filter((x): x is string => typeof x === "string")
    : [];
  const filtered = rawForbidden.filter(
    (w) => !w.startsWith("**") && !EXCLUDED_CAUSE_PHRASE_WORDS.has(w),
  );
  const rawKeywords = Array.isArray(metrics["functional_requirements_scope_keywords"])
    ? metrics["functional_requirements_scope_keywords"].filter(
        (x): x is string => typeof x === "string" && x.length > 0,
      )
    : [];
  return {
    funcReqKeywords: rawKeywords.length > 0 ? rawKeywords : DEFAULT_FUNC_REQ_KEYWORDS,
    placeholderPatterns: filtered.length > 0 ? filtered : PLACEHOLDER_FALLBACK,
  };
}

export function buildStyleLintReport(issues: readonly StyleIssue[]): StyleLintJsonReport {
  let error = 0;
  let warning = 0;
  let info = 0;
  for (const item of issues) {
    if (item.severity === "error") error += 1;
    else if (item.severity === "warning") warning += 1;
    else info += 1;
  }
  return { issues, summary: { error, warning, info } };
}

export function formatStyleLintText(issues: readonly StyleIssue[]): string {
  if (issues.length === 0) {
    return "无问题";
  }
  const lines: string[] = [];
  for (const issue of issues) {
    lines.push(`[${issue.severity.toUpperCase()}] ${issue.code} L${issue.line}: ${issue.message}`);
    lines.push(`  建议: ${issue.suggestion}`);
    lines.push("");
  }
  const report = buildStyleLintReport(issues);
  lines.push(
    `汇总: ${report.summary.error} error, ${report.summary.warning} warning, ${report.summary.info} info`,
  );
  return lines.join("\n");
}

export function formatStyleLintJson(issues: readonly StyleIssue[]): string {
  return JSON.stringify(buildStyleLintReport(issues), null, 2);
}
