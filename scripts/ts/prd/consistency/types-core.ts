/**
 * prd-consistency-check 公共常量、类型与值归一化辅助（迁自 scripts/python/prd-consistency-check.py）。
 */

import { classifyPrdRole } from "../../design/index.ts";
import { stripHeadingNumber } from "../../lib/index.ts";

export const COMMON_FIELD_SUFFIXES: readonly string[] = [
  "时间", "名称", "状态", "金额", "编号", "类型", "结果", "说明",
  "日期", "数量", "原因", "备注", "描述", "信息", "标识", "代码", "日",
];

export const NON_CONCRETE_STATE_NAMES: ReadonlySet<string> = new Set([
  "—", "-", "N/A", "任意状态", "状态", "无", "无状态机",
]);

export const PROCESS_OR_DISPLAY_STATE_MARKERS: ReadonlySet<string> = new Set([
  "保存失败", "已保存", "已加载", "未保存", "部分数据缺失",
  "加载中", "加载失败", "实时更新中", "网络较慢", "离线缓存", "拉流失败",
]);

export const FIELD_SPLIT_RE = /[、，,；;/｜|]+/;
export const ACTION_FRAGMENT_RE =
  /回退|退回|回到|重新|撤回|修改后|保存后|发送后|删除后|新增后|可修改|重新提交|继续处理|再提交/;

export const ROLE_SUSPICIOUS_PATTERN =
  /全部|所有|当前|发起人|申请人|经办人|具备|原[^人]|本页|上述|相应|相关|按动态|动态权限/;

export const PRD_MODULE_SECTION_HEADINGS: readonly string[] = [
  "功能需求", "详细需求说明", "详细需求", "需求说明", "详细需求规格", "需求详细说明",
];
export const MODULE_PUBLIC_RULES_HEADING = "模块公共规则" as const;
export const ROLE_PERMISSION_HEADING = "角色权限" as const;
export const PAGE_BASE_RULES_HEADING = "页面基础规则" as const;
export const ACCEPTANCE_HEADING = "验收场景" as const;
export const FIELD_SPEC_HEADING = "字段规格" as const;
export const PAGE_REQUIRED_KEYS: readonly string[] = ["菜单路径", "适用角色", "可见数据范围"];
export const PAGE_HEADING_PATTERN = /^\d+\.\d+\.\d+\s+\S+/;

export const STRUCTURE_CONTAINER_HEADINGS: readonly string[] = [
  MODULE_PUBLIC_RULES_HEADING,
  PAGE_BASE_RULES_HEADING,
  FIELD_SPEC_HEADING,
  "页面操作",
  "导入导出规格",
  ACCEPTANCE_HEADING,
  ROLE_PERMISSION_HEADING,
  "业务主流程",
  "核心状态流转",
  "跨页共用规则",
  "跨页异常处理",
  "业务流转",
  "字段口径",
  "导入导出",
];

export const SECTION_ALIASES: Readonly<Record<string, readonly string[]>> = {
  详细需求说明: ["详细需求说明", "详细需求", "需求说明", "详细需求规格", "需求详细说明"],
  数据字典: ["数据字典", "字段定义", "字段清单", "字段列表", "数据项定义", "数据与字段定义"],
  页面说明: ["页面说明", "页面列表", "页面规划", "页面目录"],
  状态机: ["状态机", "状态定义", "状态流转", "规则与状态定义"],
  权限汇总: ["权限汇总", "权限定义", "权限规则", "权限矩阵", "权限"],
};

export interface PrdModuleRange {
  readonly title: string;
  readonly start: number;
  readonly end: number | null;
  readonly level: number;
}

export interface PrdFieldRecord {
  readonly name: string;
  readonly object: string;
  readonly line: number | null;
  readonly type: string;
  readonly required: boolean | null;
  readonly has_required_column: boolean;
  readonly constraints: string;
  readonly length: string;
  readonly default: string;
  readonly format: string;
  readonly source: string;
  readonly description: string;
  readonly combined_text: string;
  readonly enum_values: readonly string[];
  readonly merged_split?: boolean;
  readonly raw_name?: string;
  readonly body_whitelist?: boolean;
}

export interface PrdPermPair {
  readonly page: string;
  readonly role: string;
  readonly action: string;
  readonly source: string;
}

export interface DesignPermFact {
  readonly page: string;
  readonly role: string;
  readonly source: string;
  readonly role_kind: string;
  readonly source_file_id: string;
  readonly action?: string;
}

export interface PrdConsistencyOptions {
  readonly projectRoot: string;
  readonly module?: string | null;
  readonly prdFile?: string | null;
  readonly iteration?: string | null;
  readonly scopeKind?: string | null;
  readonly allowNoPrd?: boolean;
  readonly legacy?: boolean;
  readonly stdinContent?: string | null;
}

export interface PrdConsistencyResult {
  readonly report: Record<string, unknown>;
  readonly exitCode: 0 | 1 | 2;
  readonly stderrMessages: readonly string[];
}

export function isWildcardRole(role: string): boolean {
  return classifyPrdRole(role) === "wildcard";
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function normalizeIndexedValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = String(value).trim().replace(/^`+|`+$/g, "");
  if (["", "—", "-", "无", "不适用", "N/A", "NA", "null", "None"].includes(text)) {
    return "";
  }
  text = text.replace(/[（(][^）)]*[）)]/g, "");
  return text.replace(/[\s，,；;。、：:]+/g, "").toLowerCase();
}

export function stripFieldSuffix(name: string): string {
  let normVal = normalizeIndexedValue(name);
  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of COMMON_FIELD_SUFFIXES) {
      if (normVal.endsWith(suffix) && normVal.length > suffix.length) {
        normVal = normVal.slice(0, -suffix.length);
        changed = true;
      }
    }
  }
  return normVal;
}

export function cleanObjectName(name: string): string {
  if (!name) return "";
  let text = stripHeadingNumber(name);
  text = text.replace(/[（(][^）)]*[）)]/g, "");
  text = text.replaceAll(" ", "").trim();
  for (const suffix of ["对象", "表"] as const) {
    if (text.endsWith(suffix) && text.length > suffix.length) {
      text = text.slice(0, -suffix.length);
    }
  }
  return text;
}

export function normalizeFieldTitle(title: string): string {
  return String(title || "")
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

export function splitFieldTokens(raw: string): string[] {
  if (!raw) return [];
  const parts = String(raw).replaceAll("\n", "、").split(FIELD_SPLIT_RE);
  const tokens: string[] = [];
  for (const part of parts) {
    const token = part.trim().replace(/^`+|`+$/g, "");
    if (token && token !== "—" && token !== "-") tokens.push(token);
  }
  return tokens;
}

export function splitStateTokens(raw: string): string[] {
  if (!raw) return [];
  let text = String(raw).trim().replace(/^`+|`+$/g, "");
  text = text.replace(/[（(][^）)]*[）)]/g, "");
  const tokens: string[] = [];
  for (const part of text.split(/[、，,；;/｜|\s]+|或/)) {
    const token = part.trim().replace(/^`+|`+$/g, "").replace(/^[。；;，,、]+|[。；;，,、]+$/g, "");
    if (!token || NON_CONCRETE_STATE_NAMES.has(token)) continue;
    if (/^[A-Z]\[/.test(token) || token.startsWith("|") || token.endsWith("]")) continue;
    if (["-->", "---", "==>", "~~", ">>", "<<"].some((ch) => token.includes(ch))) continue;
    if (ACTION_FRAGMENT_RE.test(token)) continue;
    if (/\d+\.\d+/.test(token)) continue;
    if (token.length > 12) continue;
    tokens.push(token);
  }
  return tokens;
}

export function fuzzyPageMatch(
  pageTitle: string,
  pageTitleToId: Readonly<Record<string, string>>,
): string | null {
  if (!pageTitle) return null;
  if (pageTitle in pageTitleToId) return pageTitleToId[pageTitle] ?? null;
  if (pageTitle.endsWith("页")) {
    const noSuffix = pageTitle.slice(0, -1).trim();
    if (noSuffix in pageTitleToId) return pageTitleToId[noSuffix] ?? null;
  }
  const withSuffix = `${pageTitle}页`;
  if (withSuffix in pageTitleToId) return pageTitleToId[withSuffix] ?? null;
  return null;
}

export function fuzzyStateMatch(
  stateName: string,
  stateTitleToId: Readonly<Record<string, string>>,
): string | null {
  if (!stateName) return null;
  if (stateName in stateTitleToId) return stateTitleToId[stateName] ?? null;
  if (stateName.endsWith("状态")) {
    const noSuffix = stateName.slice(0, -2).trim();
    if (noSuffix in stateTitleToId) return stateTitleToId[noSuffix] ?? null;
  }
  const withSuffix = `${stateName}状态`;
  if (withSuffix in stateTitleToId) return stateTitleToId[withSuffix] ?? null;
  const stripped = stateName.replace(/[（(][^）)]*[）)]/g, "").trim();
  if (stripped && stripped in stateTitleToId) return stateTitleToId[stripped] ?? null;
  return null;
}

export function normalizeType(typeStr: string): string {
  if (!typeStr) return "";
  let text = String(typeStr);
  if (/^枚举\s*[：:（(]/.test(text)) text = "枚举";
  return text.replace(/\s+/g, "").toLowerCase();
}

export function normalizeScalar(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value).trim().replace(/^`+|`+$/g, "");
  if (["", "—", "-", "无", "不适用", "N/A", "NA", "null", "None"].includes(text)) {
    return "";
  }
  return text.replace(/[\s，,；;。]+/g, "").toLowerCase();
}

export function parseEnumValues(raw: string): string[] {
  if (!raw) return [];
  let text = raw.trim().replace(/^`+|`+$/g, "");
  if (["—", "-", "无", "无枚举", "N/A", "NA"].includes(text)) return [];
  const labeled = /(?:枚举(?:值)?|取值)\s*[：:]\s*([^；;\n]+)/.exec(text);
  if (labeled && labeled[1]) {
    text = labeled[1];
  } else {
    const parens: string[] = [];
    const rx = /[（(]([^（）()]+)[）)]/g;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(text)) !== null) {
      if (m[1]) parens.push(m[1]);
    }
    if (parens.length > 0) {
      const delimited = parens.filter((p) => /[,，/、;；|\n]/.test(p));
      if (delimited.length === 1 && delimited[0]) text = delimited[0];
    }
  }
  if (!/[,，/、;；|\n]/.test(text)) return [];
  const out = new Set<string>();
  for (const val of text.split(/[,，/、;；|\n]+/)) {
    const cleaned = val.replace(/^[-*●]\s*/, "").replace(/^[ `（）()]+|[ `（）()]+$/g, "");
    if (cleaned) out.add(cleaned);
  }
  return [...out].sort();
}

export function normalizeEnumValue(value: string): string {
  return String(value).trim().replace(/\s+/g, "").toLowerCase();
}

export function looksLikeEnumDeclaration(raw: string): boolean {
  const text = String(raw || "").trim();
  return /(?:枚举(?:值)?|取值)\s*[：:]/.test(text) || text.startsWith("枚举");
}

export function normalizeModuleName(name: string): string {
  if (!name) return "";
  let out = name.trim();
  if (out.endsWith("模块")) out = out.slice(0, -2).trim();
  return out;
}

export function moduleMatchKey(name: string): string {
  return normalizeModuleName(name).replace(/管理$/, "").trim();
}
