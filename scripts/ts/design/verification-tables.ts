/**
 * 验证包六类表头常量、表解析与汇总提取辅助（自 verification-core.ts 拆分）。
 */

import { parseTables } from "../lib/index.ts";

export const EXPECTED_SOURCES = [
  "contract",
  "historical_data",
  "independent_calculation",
  "system_behavior",
  "human_confirmation",
  "ai_inference",
] as const;

export const INDEPENDENCE_LEVELS = [
  "external_truth",
  "mechanical_invariant",
  "self_review",
  "ai_inference",
] as const;

export const RULE_HEADERS: Readonly<Record<string, readonly string[]>> = {
  计算型: [
    "规则 ID", "规则描述与 Design 落点", "输入", "计算过程", "预期输出",
    "精度与舍入", "expected_source", "独立性", "状态",
  ],
  状态型: [
    "规则 ID", "状态机实体", "起始状态", "触发动作与角色", "目标状态",
    "是否允许（含非法迁移反例）", "expected_source", "独立性", "状态",
  ],
  权限型: [
    "规则 ID", "角色", "操作或数据范围", "预期结果", "越权反例",
    "expected_source", "独立性", "状态",
  ],
  事件型: [
    "规则 ID", "触发事件", "触发时机", "预期通知或动作",
    "重复触发与幂等预期", "失败恢复预期", "expected_source", "独立性", "状态",
  ],
  映射型: [
    "规则 ID", "源对象或字段", "目标对象或字段", "映射规则",
    "未覆盖源预期", "对账预期", "expected_source", "独立性", "状态",
  ],
  生命周期型: [
    "规则 ID", "对象", "生命周期阶段", "状态到操作矩阵结论",
    "删除与归档传播预期", "expected_source", "独立性", "状态",
  ],
};

export const SUMMARY_LABELS = [
  "规则数",
  "验证条目数",
  "非 AI 来源条目数",
  "ai_inference 候选条目数",
  "未验证条目数",
] as const;

export const VERIFICATION_STATUSES = [
  "已验证", "待验证", "未验证", "stale", "evidence_gap", "候选",
] as const;

export const UNVERIFIED_STATUSES = [
  "待验证", "未验证", "stale", "evidence_gap", "候选",
] as const;

export interface VerificationTableRow {
  readonly line: number;
  readonly cells: readonly string[];
}

export interface VerificationTable {
  readonly start: number;
  readonly end: number;
  readonly headers: readonly string[];
  readonly rows: readonly VerificationTableRow[];
}

export function normalizeCell(value: string): string {
  return value.trim().replace(/^`+|`+$/g, "").replace(/\s+/g, " ").trim();
}

function normalizeLabel(value: string): string {
  return value.replace(/[\s`*]/g, "").toLowerCase();
}

export function matchRuleType(headers: readonly string[]): string | null {
  const headerSet = new Set(headers);
  const matched: string[] = [];
  for (const [ruleType, required] of Object.entries(RULE_HEADERS)) {
    if (!required.every((col) => headerSet.has(col))) continue;
    if (required.every((col) => headers.filter((h) => h === col).length === 1)) {
      matched.push(ruleType);
    }
  }
  return matched.length === 1 ? (matched[0] ?? null) : null;
}

export function parseVerificationTables(content: string): VerificationTable[] {
  return parseTables(content).map((tbl) => {
    const headers = tbl.headers.map(normalizeCell);
    const rows: VerificationTableRow[] = [];
    for (let idx = 0; idx < tbl.rows.length; idx += 1) {
      const cells = (tbl.rows[idx] ?? []).map(normalizeCell);
      if (!cells.some(Boolean)) continue;
      rows.push({ line: tbl.lineOffset + 2 + idx, cells });
    }
    return { start: tbl.lineOffset, end: tbl.endLine, headers, rows };
  });
}

export function headerDiff(headers: readonly string[], expected: readonly string[]): string {
  const missing = expected.filter((h) => !headers.includes(h));
  const extra = headers.filter((h) => !expected.includes(h));
  const parts: string[] = [];
  if (missing.length > 0) parts.push(`缺少列：${missing.join("、")}`);
  if (extra.length > 0) parts.push(`多出列：${extra.join("、")}`);
  return parts.length > 0 ? parts.join("；") : "列顺序或逐字表头不一致";
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseSummaryValue(line: string, label: string): number | null {
  const re = new RegExp(`${escapeRegExp(normalizeLabel(label))}[：:]?\\s*(\\d+)`);
  const match = re.exec(normalizeLabel(line));
  return match && match[1] !== undefined ? Number.parseInt(match[1], 10) : null;
}

export function findVerificationSummary(
  lines: readonly string[],
  tables: readonly VerificationTable[],
  minimumLine: number,
): { summary: Record<string, number> | null; line: number | null } {
  for (const table of tables) {
    if (table.start < minimumLine || table.rows.length === 0) continue;
    const normalizedHeaders = table.headers.map(normalizeLabel);
    const indexes: number[] = [];
    let valid = true;
    for (const label of SUMMARY_LABELS) {
      const idx = normalizedHeaders.indexOf(normalizeLabel(label));
      if (idx < 0) { valid = false; break; }
      indexes.push(idx);
    }
    if (!valid) continue;
    const firstRow = table.rows[0];
    if (!firstRow) continue;
    const values: Record<string, number> = {};
    let allDigits = true;
    for (let i = 0; i < SUMMARY_LABELS.length; i += 1) {
      const label = SUMMARY_LABELS[i];
      const col = indexes[i];
      const cell = col !== undefined ? (firstRow.cells[col] ?? "") : "";
      if (!label || !/^\d+$/.test(cell)) { allDigits = false; break; }
      values[label] = Number.parseInt(cell, 10);
    }
    if (allDigits && Object.keys(values).length === SUMMARY_LABELS.length) {
      return { summary: values, line: table.start };
    }
  }
  for (let lineNo = minimumLine; lineNo <= lines.length; lineNo += 1) {
    const line = lines[lineNo - 1] ?? "";
    const values: Record<string, number> = {};
    let matchedAll = true;
    for (const label of SUMMARY_LABELS) {
      const val = parseSummaryValue(line, label);
      if (val === null) { matchedAll = false; break; }
      values[label] = val;
    }
    if (matchedAll && Object.keys(values).length === SUMMARY_LABELS.length) {
      return { summary: values, line: lineNo };
    }
  }
  return { summary: null, line: null };
}
