/**
 * output/verification/ 验证包只读检查核心（迁自 scripts/python/verification-check.py）。
 */

import { readdirSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import type { Result } from "../ir/ir-v2.ts";
import { isDirPath, readUtf8Safe, splitLines, toPosixPath } from "../lib/index.ts";
import {
  EXPECTED_SOURCES,
  INDEPENDENCE_LEVELS,
  RULE_HEADERS,
  SUMMARY_LABELS,
  UNVERIFIED_STATUSES,
  VERIFICATION_STATUSES,
  findVerificationSummary,
  headerDiff,
  matchRuleType,
  normalizeCell,
  parseVerificationTables,
  type VerificationTable,
  type VerificationTableRow,
} from "./verification-tables.ts";

export {
  EXPECTED_SOURCES,
  INDEPENDENCE_LEVELS,
  RULE_HEADERS,
  SUMMARY_LABELS,
  UNVERIFIED_STATUSES,
  VERIFICATION_STATUSES,
  matchRuleType,
  normalizeCell,
  parseVerificationTables,
  type VerificationTable,
  type VerificationTableRow,
};

const EXPECTED_SOURCE_SET: ReadonlySet<string> = new Set(EXPECTED_SOURCES);
const INDEPENDENCE_SET: ReadonlySet<string> = new Set(INDEPENDENCE_LEVELS);
const VERIFICATION_STATUS_SET: ReadonlySet<string> = new Set(VERIFICATION_STATUSES);
const UNVERIFIED_STATUS_SET: ReadonlySet<string> = new Set(UNVERIFIED_STATUSES);

export interface VerificationIssue {
  readonly file: string;
  readonly line: number;
  readonly code: string;
  readonly message: string;
  readonly detail?: string;
}

export interface VerificationPackageReport {
  readonly file: string;
  readonly status: "ok" | "failed" | "exempt";
  readonly tables: number;
  readonly entries: number;
  readonly summary?: Readonly<Record<string, number>> | null;
  readonly errors: readonly VerificationIssue[];
  readonly warnings: readonly VerificationIssue[];
}

export interface VerificationReport {
  readonly status: "ok" | "failed" | "skipped";
  readonly reason?: string;
  readonly checked_files: readonly string[];
  readonly packages: readonly VerificationPackageReport[];
  readonly errors: readonly VerificationIssue[];
  readonly warnings: readonly VerificationIssue[];
}

export interface VerificationRuleIdEntry {
  readonly rule_id: string;
  readonly file: string;
  readonly line: number;
  readonly rule_type: string;
}

export function checkVerificationPackage(
  filePath: string,
): Result<VerificationPackageReport, "io_error" | "invalid_utf8"> {
  const readRes = readUtf8Safe(filePath);
  if (!readRes.ok) return readRes;
  const fileName = basename(filePath);
  const text = readRes.data;
  const lines = splitLines(text);
  const tables = parseVerificationTables(text);
  const errors: VerificationIssue[] = [];
  const warnings: VerificationIssue[] = [];
  const ruleTables: Array<VerificationTable & { type: string }> = [];
  const entries: Array<{ line: number; rule_id: string; expected_source: string; independence: string; status: string; type: string }> = [];

  for (const table of tables) {
    const ruleType = matchRuleType(table.headers);
    if (ruleType === null) {
      if (table.headers.some((h) => h.includes("规则 ID") || h.includes("expected_source"))) {
        errors.push({
          file: fileName,
          line: table.start,
          code: "invalid_table_header",
          message: "规则表表头未唯一命中六类最小表头",
          detail: headerDiff(table.headers, RULE_HEADERS["计算型"] ?? []),
        });
      }
      continue;
    }
    ruleTables.push({ ...table, type: ruleType });
    if (table.rows.length === 0) {
      errors.push({ file: fileName, line: table.start, code: "empty_rule_table", message: `${ruleType}规则表没有数据行` });
      continue;
    }
    const headerIndex = new Map<string, number>();
    table.headers.forEach((h, idx) => headerIndex.set(h, idx));
    for (const row of table.rows) {
      const cell = (name: string): string => {
        const idx = headerIndex.get(name);
        return idx !== undefined ? (row.cells[idx] ?? "") : "";
      };
      const ruleId = cell("规则 ID");
      const source = cell("expected_source");
      const independence = cell("独立性");
      const status = cell("状态");
      if (!ruleId) errors.push({ file: fileName, line: row.line, code: "missing_rule_id", message: "规则表数据行缺少规则 ID" });
      if (!source) errors.push({ file: fileName, line: row.line, code: "missing_expected_source", message: "验证条目缺少 expected_source" });
      else if (!EXPECTED_SOURCE_SET.has(source)) errors.push({ file: fileName, line: row.line, code: "invalid_expected_source", message: `expected_source 非法：${source}`, detail: `允许值：${EXPECTED_SOURCES.join("、")}` });
      if (!independence) errors.push({ file: fileName, line: row.line, code: "missing_independence", message: "验证条目缺少独立性等级" });
      else if (!INDEPENDENCE_SET.has(independence)) errors.push({ file: fileName, line: row.line, code: "invalid_independence", message: `独立性等级非法：${independence}`, detail: `允许值：${INDEPENDENCE_LEVELS.join("、")}` });
      if (!status) errors.push({ file: fileName, line: row.line, code: "missing_status", message: "验证条目缺少状态", detail: `允许值：${VERIFICATION_STATUSES.join("、")}` });
      else if (!VERIFICATION_STATUS_SET.has(status)) errors.push({ file: fileName, line: row.line, code: "invalid_status", message: `验证条目状态非法：${status}`, detail: `允许值：${VERIFICATION_STATUSES.join("、")}` });
      entries.push({ line: row.line, rule_id: ruleId, expected_source: source, independence, status, type: ruleType });
    }
  }

  if (ruleTables.length === 0) {
    if (/不适用|无高影响|无验证条目|豁免/.test(text)) {
      return { ok: true, data: { file: fileName, status: "exempt", tables: 0, entries: 0, errors, warnings } };
    }
    errors.push({ file: fileName, line: 1, code: "no_rule_tables", message: "验证包没有可识别的六类规则表" });
    return { ok: true, data: { file: fileName, status: "failed", tables: 0, entries: 0, errors, warnings } };
  }

  const lastRuleLine = Math.max(...ruleTables.map((t) => t.end));
  const { summary, line: summaryLine } = findVerificationSummary(lines, tables, lastRuleLine);
  if (summary === null) {
    warnings.push({
      file: fileName,
      line: lastRuleLine,
      code: "missing_summary",
      message: "验证包末尾缺少五类统计汇总",
      detail: "建议补充规则数、验证条目数、非 AI 来源条目数、ai_inference 候选条目数、未验证条目数",
    });
  } else {
    const ruleIds = new Set(entries.map((e) => e.rule_id).filter(Boolean));
    const expectedValues: Record<string, number> = {
      规则数: ruleIds.size,
      验证条目数: entries.length,
      "非 AI 来源条目数": entries.filter((e) => e.expected_source !== "ai_inference").length,
      "ai_inference 候选条目数": entries.filter((e) => e.expected_source === "ai_inference").length,
      未验证条目数: entries.filter((e) => !e.status || UNVERIFIED_STATUS_SET.has(e.status)).length,
    };
    for (const label of SUMMARY_LABELS) {
      const exp = expectedValues[label];
      if (summary[label] !== exp) {
        errors.push({
          file: fileName,
          line: summaryLine ?? lastRuleLine,
          code: "summary_count_mismatch",
          message: `汇总统计与条目不一致：${label} 应为 ${exp}，实际 ${summary[label]}`,
        });
      }
    }
  }

  return {
    ok: true,
    data: { file: fileName, status: errors.length > 0 ? "failed" : "ok", tables: ruleTables.length, entries: entries.length, summary, errors, warnings },
  };
}

function listMarkdownRecursive(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) listMarkdownRecursive(full, out);
    else if (st.isFile() && extname(name).toLowerCase() === ".md") out.push(full);
  }
}

export function runVerificationCheck(
  projectRoot: string,
): Result<VerificationReport, "invalid_project_root" | "io_error" | "invalid_utf8"> {
  const root = resolve(projectRoot);
  if (!isDirPath(root)) return { ok: false, code: "invalid_project_root", message: `项目根目录不存在：${root}` };
  const verificationDir = join(root, "output", "verification");
  if (!isDirPath(verificationDir)) {
    return { ok: true, data: { status: "skipped", reason: "未发现 output/verification/，跳过验证包检查", checked_files: [], packages: [], errors: [], warnings: [] } };
  }
  const paths: string[] = [];
  listMarkdownRecursive(verificationDir, paths);
  paths.sort();
  if (paths.length === 0) {
    return { ok: true, data: { status: "skipped", reason: "output/verification/ 下没有验证包，跳过检查", checked_files: [], packages: [], errors: [], warnings: [] } };
  }
  const packages: VerificationPackageReport[] = [];
  const errors: VerificationIssue[] = [];
  const warnings: VerificationIssue[] = [];
  for (const p of paths) {
    const pkgRes = checkVerificationPackage(p);
    if (!pkgRes.ok) return pkgRes;
    packages.push(pkgRes.data);
    errors.push(...pkgRes.data.errors);
    warnings.push(...pkgRes.data.warnings);
  }
  return {
    ok: true,
    data: { status: errors.length > 0 ? "failed" : "ok", checked_files: paths.map((p) => toPosixPath(relative(root, p))), packages, errors, warnings },
  };
}

export function collectVerificationRuleIds(projectRoot: string): VerificationRuleIdEntry[] {
  const verificationDir = join(resolve(projectRoot), "output", "verification");
  if (!isDirPath(verificationDir)) return [];
  const files = readdirSync(verificationDir)
    .filter((name) => extname(name).toLowerCase() === ".md")
    .sort()
    .map((name) => join(verificationDir, name))
    .filter((p) => statSync(p).isFile());
  const collected: VerificationRuleIdEntry[] = [];
  for (const filePath of files) {
    const readRes = readUtf8Safe(filePath);
    if (!readRes.ok) continue;
    for (const table of parseVerificationTables(readRes.data)) {
      const ruleType = matchRuleType(table.headers);
      if (ruleType === null) continue;
      const ruleCol = table.headers.indexOf("规则 ID");
      if (ruleCol < 0) continue;
      for (const row of table.rows) {
        const raw = row.cells[ruleCol];
        if (raw === undefined) continue;
        const ruleId = normalizeCell(raw).replace(/^[`*_ ]+|[`*_ ]+$/g, "");
        if (ruleId) collected.push({ rule_id: ruleId, file: basename(filePath), line: row.line, rule_type: ruleType });
      }
    }
  }
  return collected;
}

export function formatVerificationText(report: VerificationReport): string {
  const lines: string[] = [`验证包检查：${report.status}；文件 ${report.checked_files.length} 个`];
  for (const pkg of report.packages) lines.push(`- ${pkg.file}：${pkg.status}，规则表 ${pkg.tables} 个，条目 ${pkg.entries} 个`);
  for (const err of report.errors) lines.push(`[ERROR] ${err.file}:${err.line} ${err.code} ${err.message}`);
  for (const warn of report.warnings) lines.push(`[WARN] ${warn.file}:${warn.line} ${warn.code} ${warn.message}`);
  if (report.status === "skipped" && report.reason) lines.push(report.reason);
  return lines.join("\n");
}
