/**
 * prd-consistency-check PRD 页面、状态、权限、角色与模块作用域提取核心。
 */

import { splitHumanApplicableRoles } from "../../design/index.ts";
import {
  cleanPageTitle,
  modulePrdAliases,
  splitLines,
  stripHeadingNumber,
  titleMatchesAliases,
  type MarkdownHeading,
  type MarkdownTable,
} from "../../lib/index.ts";
import {
  findNamedHeadingRangesExact,
  findPrdModuleRanges,
  isRoleTable,
  isStructureHeading,
  pageBaseRuleValues,
  pageSectionHeadings,
  roleCapabilityIndex,
  tablesInRanges,
} from "./sections-core.ts";
import {
  NON_CONCRETE_STATE_NAMES,
  ROLE_PERMISSION_HEADING,
  moduleMatchKey,
  parseEnumValues,
  splitStateTokens,
  type PrdPermPair,
} from "./types-core.ts";

export function extractPrdPages(headings: readonly MarkdownHeading[]): string[] {
  const pages: string[] = [];
  const seen = new Set<string>();
  for (const h of pageSectionHeadings(headings)) {
    const name = cleanPageTitle(stripHeadingNumber(h.title).trim());
    if (!name || seen.has(name)) continue;
    seen.add(name);
    pages.push(name);
  }
  return pages;
}

export function extractPrdStates(
  headings: readonly MarkdownHeading[],
  tables: readonly MarkdownTable[],
): string[] {
  let candidateRanges = findNamedHeadingRangesExact(headings, ["核心状态流转", "状态迁移"]);
  if (candidateRanges.length === 0) {
    candidateRanges = findNamedHeadingRangesExact(headings, [
      "状态与规则", "状态与业务规则", "状态机", "状态定义", "状态流转",
    ]);
  }
  const states: string[] = [];
  const seen = new Set<string>();
  const addState = (rawName: string): void => {
    const name = rawName.trim().replace(/^`+|`+$/g, "");
    if (!name || NON_CONCRETE_STATE_NAMES.has(name)) return;
    if (/^[A-Z]\[/.test(name) || name.startsWith("|") || name.endsWith("]")) return;
    if (["-->", "---", "==>", "~~", ">>", "<<"].some((ch) => name.includes(ch))) return;
    if (!seen.has(name)) {
      seen.add(name);
      states.push(name);
    }
  };
  const scanTables = (tableList: readonly MarkdownTable[]): void => {
    for (const tbl of tableList) {
      const headers = tbl.headers;
      if (headers.length === 0) continue;
      const headerText = headers.join("|");
      if (
        !headerText.includes("状态") ||
        !["动作", "条件", "触发动作", "进入条件", "下一状态", "含义", "规则"].some((m) =>
          headerText.includes(m),
        )
      ) {
        continue;
      }
      const stateCols: number[] = [];
      for (let i = 0; i < headers.length; i += 1) {
        const ht = (headers[i] ?? "").trim();
        if (ht === "状态" || ht === "展示状态" || ht === "下一状态") stateCols.push(i);
      }
      for (const row of tbl.rows) {
        for (const colIdx of stateCols) {
          const cell = row[colIdx];
          if (cell) {
            for (const tok of splitStateTokens(cell)) addState(tok);
          }
        }
      }
    }
  };
  if (candidateRanges.length > 0) {
    scanTables(tablesInRanges(tables, candidateRanges));
  }
  if (states.length === 0) {
    scanTables(tables);
  }
  return states;
}

export function extractPrdStateEnumValues(tables: readonly MarkdownTable[]): string[] {
  const values: string[] = [];
  const seen = new Set<string>();
  for (const tbl of tables) {
    const headers = tbl.headers;
    if (headers.length === 0 || !headers.join("|").includes("字段")) continue;
    const nameIdx = headers.findIndex((h) => h.includes("字段") && !h.includes("字段权限"));
    if (nameIdx < 0) continue;
    const typeIdx = headers.findIndex((h) => h.includes("类型") || h.includes("取值"));
    const constraintIdx = headers.findIndex((h) => h.includes("约束") || h.includes("规则") || h.includes("枚举"));
    for (const row of tbl.rows) {
      const name = (row[nameIdx] ?? "").trim();
      if (!name.includes("状态")) continue;
      let raw = typeIdx >= 0 ? (row[typeIdx] ?? "") : "";
      if (parseEnumValues(raw).length === 0 && constraintIdx >= 0) {
        raw = row[constraintIdx] ?? "";
      }
      for (const val of parseEnumValues(raw)) {
        if (!seen.has(val)) {
          seen.add(val);
          values.push(val);
        }
      }
    }
  }
  return values;
}

export function extractPrdPermissionPages(
  headings: readonly MarkdownHeading[],
  content: string,
): string[] {
  const pages: string[] = [];
  const seen = new Set<string>();
  for (const [pageName, values] of pageBaseRuleValues(headings, content)) {
    if (!values["适用角色"]) continue;
    if (pageName && !seen.has(pageName)) {
      seen.add(pageName);
      pages.push(pageName);
    }
  }
  return pages;
}

export function extractPrdPermissionCapabilities(
  headings: readonly MarkdownHeading[],
  tables: readonly MarkdownTable[],
): string[] {
  const caps: string[] = [];
  const seen = new Set<string>();
  const ranges = findNamedHeadingRangesExact(headings, [ROLE_PERMISSION_HEADING]);
  for (const tbl of tablesInRanges(tables, ranges)) {
    if (!isRoleTable(tbl.headers)) continue;
    const capIdx = roleCapabilityIndex(tbl.headers);
    if (capIdx === null) continue;
    for (const row of tbl.rows) {
      const val = (row[capIdx] ?? "").trim();
      if (val && !seen.has(val)) {
        seen.add(val);
        caps.push(val);
      }
    }
  }
  return caps;
}

export function extractPrdPermissionRolePairs(
  headings: readonly MarkdownHeading[],
  content: string,
): PrdPermPair[] {
  const pairs: PrdPermPair[] = [];
  const seen = new Set<string>();
  for (const [pageName, values] of pageBaseRuleValues(headings, content)) {
    const rawRoles = values["适用角色"] ?? "";
    const action = values["可见数据范围"] ?? "";
    for (const role of splitHumanApplicableRoles(rawRoles)) {
      const key = `${pageName}\u0000${role}\u0000${action}`;
      if (pageName && role && !seen.has(key)) {
        seen.add(key);
        pairs.push({ page: pageName, role, action, source: "page" });
      }
    }
  }
  return pairs;
}

export function extractPrdRoles(
  headings: readonly MarkdownHeading[],
  tables: readonly MarkdownTable[],
): string[] {
  const roles = new Set<string>();
  const ranges = findNamedHeadingRangesExact(headings, [ROLE_PERMISSION_HEADING]);
  for (const tbl of tablesInRanges(tables, ranges)) {
    if (!isRoleTable(tbl.headers)) continue;
    for (const row of tbl.rows) {
      if (!row[0]) continue;
      const role = row[0].trim().replace(/^\d+\.\d+(?:\.\d+)*\s*/, "").replace(/^`+|`+$/g, "").trim();
      if (role) roles.add(role);
    }
  }
  return [...roles].sort();
}

export function scopePrdToModule(
  content: string,
  headings: readonly MarkdownHeading[],
  moduleName: string,
  options: { readonly projectRoot?: string | null; readonly isDefaultFallback?: boolean } = {},
): { readonly content: string; readonly matchedTitle: string | null; readonly error: string | null } {
  const moduleRanges = findPrdModuleRanges(headings);
  if (moduleRanges.length === 0) {
    return { content, matchedTitle: null, error: `PRD 中未找到功能需求模块标题：${moduleName}` };
  }
  const targetKey = moduleMatchKey(moduleName);
  let matches = moduleRanges.filter((item) => moduleMatchKey(item.title) === targetKey);
  const projectRoot = options.projectRoot ?? null;
  const isDefaultFallback = options.isDefaultFallback ?? true;
  let aliasInfo: ReturnType<typeof modulePrdAliases> | null = null;
  if (matches.length === 0 && projectRoot) {
    const info = modulePrdAliases(projectRoot, moduleName);
    aliasInfo = info;
    if (info.targetAliases.size > 0) {
      matches = moduleRanges.filter((item) => titleMatchesAliases(item.title, info.targetAliases));
    }
  }
  if (matches.length === 0 && projectRoot) {
    if (!aliasInfo) aliasInfo = modulePrdAliases(projectRoot, moduleName);
    const only = moduleRanges[0];
    if (
      !isDefaultFallback &&
      moduleRanges.length === 1 &&
      only &&
      aliasInfo.matchedEntry !== null &&
      !titleMatchesAliases(only.title, aliasInfo.otherAliases)
    ) {
      matches = [only];
    }
  }
  if (matches.length === 0) {
    return { content, matchedTitle: null, error: `PRD 中未找到目标模块：${moduleName}` };
  }
  if (matches.length > 1 || !matches[0]) {
    return { content, matchedTitle: null, error: `PRD 中目标模块标题不唯一：${moduleName}` };
  }
  const selected = matches[0];
  const lines = splitLines(content);
  const start = selected.start - 1;
  const end = selected.end !== null ? selected.end - 1 : lines.length;
  return {
    content: lines.slice(start, end).join("\n"),
    matchedTitle: selected.title,
    error: null,
  };
}

export function extractPrdModules(headings: readonly MarkdownHeading[]): string[] {
  const ranges = findPrdModuleRanges(headings);
  if (ranges.length > 0) return ranges.map((r) => r.title);
  const modules: string[] = [];
  const seen = new Set<string>();
  for (const h of headings) {
    if (h.level !== 3) continue;
    const title = stripHeadingNumber(h.title).trim();
    if (!title || isStructureHeading(title) || seen.has(title)) continue;
    seen.add(title);
    modules.push(title);
  }
  return modules;
}
