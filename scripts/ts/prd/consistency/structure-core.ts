/**
 * prd-consistency-check PRD 页面结构门禁与未评估报告构建核心。
 */

import {
  splitLines,
  stripHeadingNumber,
  type MarkdownHeading,
  type MarkdownTable,
} from "../../lib/index.ts";
import {
  childNamed,
  directChildHeadings,
  findPrdModuleRanges,
  headingIndexByLine,
  isRoleTable,
  pageLeadingKeys,
  tablesUnder,
  titleMatches,
} from "./sections-core.ts";
import {
  ACCEPTANCE_HEADING,
  MODULE_PUBLIC_RULES_HEADING,
  PAGE_HEADING_PATTERN,
  PAGE_REQUIRED_KEYS,
  ROLE_PERMISSION_HEADING,
} from "./types-core.ts";

function checkAcceptanceHeaders(
  tables: readonly MarkdownTable[],
  pageName: string,
  block: (anchor: string, line: number | null, detail: string) => void,
): void {
  const required: readonly (readonly string[])[] = [
    ["场景"],
    ["输入"],
    ["预期输出", "预期结果"],
    ["精度", "判定"],
  ];
  for (const tbl of tables) {
    if (tbl.rows.length === 0) continue;
    const headers = tbl.headers.map((h) => h.trim());
    const missingCols = required
      .filter((names) => !headers.some((h) => names.some((n) => h.includes(n))))
      .map((names) => names[0] ?? "");
    if (missingCols.length > 0) {
      block(
        `${pageName}：${ACCEPTANCE_HEADING}列名`,
        tbl.lineOffset,
        `页面 ${pageName} 的验收场景表缺少列：${missingCols.join("、")}（需为 场景/输入/预期输出/精度或判定 四列语义）`,
      );
    }
  }
}

export function evaluatePrdPageStructure(
  headings: readonly MarkdownHeading[],
  tables: readonly MarkdownTable[],
  content: string,
): Record<string, unknown> {
  const issues: Array<{ anchor: string; line: number | null; detail: string }> = [];
  const block = (anchor: string, line: number | null, detail: string): void => {
    issues.push({ anchor, line, detail });
  };

  const moduleRanges = findPrdModuleRanges(headings);
  if (moduleRanges.length === 0) {
    block("功能需求模块", null, "未找到功能需求模块标题");
    return {
      status: "blocked",
      message: "结构未通过：未找到功能需求模块标题。",
      issues,
      missing: issues.map((i) => i.anchor),
      modules: [],
      pages: [],
    };
  }

  const contentLines = splitLines(content);
  const moduleSummaries: Array<{ title: string; line: number; pages: string[] }> = [];
  const pageSummaries: Array<{ name: string; line: number }> = [];

  for (const mod of moduleRanges) {
    const modIdx = headingIndexByLine(headings, mod.start);
    if (modIdx === null) continue;
    const modHeading = headings[modIdx];
    if (!modHeading) continue;
    const children = directChildHeadings(headings, modIdx);
    const publicHeading = children.find((c) => titleMatches(c.title, MODULE_PUBLIC_RULES_HEADING));
    if (!publicHeading) {
      block(`${mod.title}：${MODULE_PUBLIC_RULES_HEADING}`, modHeading.line, `模块 ${mod.title} 缺少 ${MODULE_PUBLIC_RULES_HEADING}`);
    } else {
      const pubIdx = headingIndexByLine(headings, publicHeading.line);
      const roleHeading = pubIdx !== null ? childNamed(headings, pubIdx, ROLE_PERMISSION_HEADING) : null;
      if (!roleHeading) {
        block(`${mod.title}：${ROLE_PERMISSION_HEADING}`, publicHeading.line, `${MODULE_PUBLIC_RULES_HEADING} 缺少 ${ROLE_PERMISSION_HEADING}`);
      } else {
        const roleTables = tablesUnder(headings, tables, roleHeading);
        if (!roleTables.some((t) => isRoleTable(t.headers))) {
          block(`${mod.title}：${ROLE_PERMISSION_HEADING}表`, roleHeading.line, "角色权限表首列必须是角色，且至少含一列能力或数据范围");
        }
      }
    }

    const modPageNames: string[] = [];
    const pageHeadings = children.filter((c) => !titleMatches(c.title, MODULE_PUBLIC_RULES_HEADING));
    if (pageHeadings.length === 0) {
      block(`${mod.title}：页面节`, modHeading.line, "模块下没有页面节");
    }
    for (const ph of pageHeadings) {
      const rawTitle = ph.title.trim();
      if (!PAGE_HEADING_PATTERN.test(rawTitle)) {
        block("页面节编号", ph.line, `模块下 H4 必须匹配三段式编号（如 3.1.2 页面名），实际为 ${rawTitle}`);
        continue;
      }
      const pageName = stripHeadingNumber(rawTitle).trim();
      pageSummaries.push({ name: pageName, line: ph.line });
      modPageNames.push(pageName);
      const pIdx = headingIndexByLine(headings, ph.line);
      if (pIdx === null) continue;
      const { values, line: baseLine } = pageLeadingKeys(headings, pIdx, contentLines);
      for (const key of PAGE_REQUIRED_KEYS) {
        if (!(key in values)) {
          block(`${pageName}：${key}`, baseLine || ph.line, `页面 ${pageName} 的进入条件缺少 ${key}`);
        }
      }
      const accHeading = childNamed(headings, pIdx, ACCEPTANCE_HEADING);
      if (!accHeading) {
        block(`${pageName}：${ACCEPTANCE_HEADING}`, ph.line, `页面 ${pageName} 缺少 ${ACCEPTANCE_HEADING}`);
      } else {
        const accTables = tablesUnder(headings, tables, accHeading);
        if (accTables.length === 0 || !accTables.some((t) => t.rows.length > 0)) {
          block(`${pageName}：${ACCEPTANCE_HEADING}数据行`, accHeading.line, `页面 ${pageName} 的验收场景表没有数据行`);
        } else {
          checkAcceptanceHeaders(accTables, pageName, block);
        }
      }
    }
    moduleSummaries.push({ title: mod.title, line: modHeading.line, pages: modPageNames });
  }

  if (issues.length > 0) {
    return {
      status: "blocked",
      message: "结构未通过：缺少必留锚点或旧结构，未执行确定性比对。",
      issues,
      missing: issues.map((i) => i.anchor),
      modules: moduleSummaries,
      pages: pageSummaries,
    };
  }
  return {
    status: "evaluated",
    message: "已按模块公共规则与页面节识别完整结构，可执行确定性核对。",
    issues: [],
    missing: [],
    modules: moduleSummaries,
    pages: pageSummaries,
  };
}

export function buildStructureNotEvaluatedReport(
  structure: Readonly<Record<string, unknown>>,
  source?: Readonly<Record<string, unknown>> | null,
  designIndexResult?: Readonly<Record<string, unknown>> | null,
): Record<string, unknown> {
  const empty = { missing: [], hallucinated: [], matched_count: 0, not_evaluated: true };
  const sourceCopy: Record<string, unknown> = { ...(source ?? {}) };
  if (!("prd" in sourceCopy)) sourceCopy["prd"] = "output/prd/prd.md (human-readable)";
  if (!("structure_source" in sourceCopy)) sourceCopy["structure_source"] = "title-name";
  if (!("design_index_used" in sourceCopy)) sourceCopy["design_index_used"] = false;
  if (!("design_state_source" in sourceCopy)) sourceCopy["design_state_source"] = "not_loaded";
  if (!("design_permission_source" in sourceCopy)) sourceCopy["design_permission_source"] = "not_loaded";
  const idxRes = designIndexResult ?? {};
  const msg = String(structure["message"] ?? "");
  return {
    evaluation_status: "not_evaluated",
    structure_evaluation: structure,
    source: sourceCopy,
    extracted: {
      prd_fields_count: 0,
      prd_pages_count: 0,
      prd_states_count: 0,
      prd_permission_pages_count: 0,
      prd_permission_role_pairs_count: 0,
      prd_roles_count: 0,
      prd_modules_count: 0,
    },
    fields: { ...empty },
    pages: { ...empty },
    states: { ...empty },
    state_evaluation: { status: "not_evaluated", message: msg, note: "未检查不等于通过。" },
    permissions: { ...empty },
    permission_role_pairs: { ...empty },
    permission_inversions: [],
    permission_evaluation: { status: "not_evaluated", message: msg, note: "未检查不等于通过。" },
    roles: { ...empty },
    modules: { ...empty },
    design_index: {
      used: Boolean(sourceCopy["design_index_used"]),
      structure: {
        enabled: Boolean(idxRes["enabled"]),
        expected_count: idxRes["expected_count"] ?? 0,
        matched_count: 0,
        missing: [],
        hallucinated: [],
        attribute_mismatch: [],
        not_evaluated: true,
        note: "PRD 结构未通过，Design 索引实体未执行承接比对。",
      },
    },
    classification: {
      deterministic_conflicts: { fields: [], pages: [], states: [], count: 0 },
      possible_omissions: { fields: [], pages: [], states: [], count: 0 },
      needs_semantic_judgment: { attribute_mismatches: [], page_merges: [], count: 0 },
    },
    summary: {
      check_status: "not_evaluated",
      total_missing: 0,
      total_hallucinated: 0,
      total_attribute_mismatch: 0,
      total_deterministic_attribute_mismatch: 0,
      total_internal_field_issues: 0,
      total_permission_inversions: 0,
      has_hallucination: false,
      has_missing: false,
      has_attribute_mismatch: false,
      note: "未检查不等于通过；需按模块公共规则与页面节重写后再执行确定性核对。",
    },
    exit_reason: "not_evaluated",
  };
}
