/**
 * prd-consistency-check 报告组装与状态/权限比对核心（自 pipeline-core.ts 拆分）。
 */

import { classifyPrdRole } from "../../design/index.ts";
import { isPlainRecord } from "../../lib/index.ts";
import { compareEntities } from "./compare-fields-core.ts";
import {
  comparePermissionPages,
  comparePermissionPolarity,
  comparePermissionRolePairs,
  designPermissionSourceStats,
  pageCodeCompatMatch,
  scopedPermCollidingPairs,
} from "./compare-perms-core.ts";
import { designEnumStateValues, type LoadedDesignFacts } from "./design-facts-core.ts";
import {
  extractPrdModules,
  extractPrdPermissionRolePairs,
  extractPrdRoles,
  extractPrdStateEnumValues,
} from "./extract-entities-core.ts";
import { prdPageBodies } from "./sections-core.ts";
import {
  PROCESS_OR_DISPLAY_STATE_MARKERS,
  ROLE_SUSPICIOUS_PATTERN,
  fuzzyStateMatch,
  type DesignPermFact,
  type PrdConsistencyResult,
  type PrdFieldRecord,
} from "./types-core.ts";
import type { MarkdownHeading, MarkdownTable } from "../../lib/index.ts";

export interface ReportAssemblyInput {
  readonly projectRoot: string;
  readonly content: string;
  readonly headings: readonly MarkdownHeading[];
  readonly tables: readonly MarkdownTable[];
  readonly prdRel: string;
  readonly scopeKind: string;
  readonly indexedActive: boolean;
  readonly structureSource: string;
  readonly designFacts: LoadedDesignFacts | null;
  readonly designIndex: Record<string, unknown> | null;
  readonly indexedResult: Record<string, unknown>;
  readonly structureEvaluation: Record<string, unknown>;
  readonly designStates: readonly Record<string, unknown>[];
  readonly designStateSource: string;
  readonly designPermissionSource: string;
  readonly designPagePermsInput: readonly DesignPermFact[];
  readonly designOpOnlyPermsInput: readonly DesignPermFact[];
  readonly designDeliverableStates: readonly string[];
  readonly expectedPageNames: readonly string[];
  readonly scopedExpectedPageNames: readonly string[];
  readonly deltaMatchesPrdPage: (name: string, sid?: string | null) => boolean;
  readonly deltaEmptyScope: readonly Record<string, unknown>[];
  readonly pageCollidingPairs: ReadonlySet<string>;
  readonly expectedPageSourceIds: ReadonlyMap<string, ReadonlySet<string>>;
  readonly fieldResult: Record<string, unknown>;
  readonly pageResult: Record<string, unknown>;
  readonly fieldTableWarnings: readonly Record<string, unknown>[];
  readonly pageLanding: {
    readonly body_omissions: readonly Record<string, unknown>[];
    readonly page_merges: readonly Record<string, unknown>[];
  };
  readonly prdFields: readonly PrdFieldRecord[];
  readonly prdPages: readonly string[];
  readonly prdStates: readonly string[];
  readonly prdPermPages: readonly string[];
  readonly prdPermCaps: readonly string[];
  readonly stderrMessages: readonly string[];
}

export function assembleConsistencyReport(input: ReportAssemblyInput): PrdConsistencyResult {
  const {
    projectRoot, content, headings, tables, prdRel, scopeKind,
    indexedActive, structureSource, designFacts, designIndex,
    indexedResult, structureEvaluation, designStates, designStateSource,
    designPermissionSource, designDeliverableStates,
    scopedExpectedPageNames, deltaMatchesPrdPage, deltaEmptyScope,
    pageCollidingPairs, expectedPageSourceIds, fieldResult, pageResult,
    fieldTableWarnings, pageLanding, prdFields, prdPages, prdStates,
    prdPermPages, prdPermCaps, stderrMessages,
  } = input;
  void scopedExpectedPageNames;

  // States
  let stateResult: Record<string, unknown>;
  const stateViaEnum: Array<Record<string, unknown>> = [];
  const stateViaProcess: Array<Record<string, unknown>> = [];
  if (designDeliverableStates.length === 0) {
    stateResult = { missing: [], hallucinated: [], matched_count: 0, not_evaluated: true };
  } else {
    const stMap: Record<string, string> = {};
    for (const t of designDeliverableStates) stMap[t] = t;
    const compared = compareEntities(designDeliverableStates, prdStates, stMap, fuzzyStateMatch);
    const knownGlobal = indexedActive && designFacts ? designFacts.global_state_names : new Set<string>();
    const filteredHall = compared.hallucinated.filter((n) => !knownGlobal.has(n));
    const prdEnumStates = new Set(extractPrdStateEnumValues(tables));
    const designEnumVals =
      indexedActive && designFacts ? designFacts.state_enum_values : designEnumStateValues(projectRoot);
    const keptHall: string[] = [];
    for (const s of filteredHall) {
      if (designEnumVals.has(s)) {
        stateViaEnum.push({ state: s, issue: "design_enum_state", note: "PRD 以状态机/状态表表达 Design 数据字典枚举，需人工确认表达口径" });
      } else if (PROCESS_OR_DISPLAY_STATE_MARKERS.has(s)) {
        stateViaProcess.push({ state: s, issue: "process_or_display_state", note: "页面展示/请求过程状态，不判为业务状态幻觉；只在 Design 定义为业务状态时再人工核对" });
      } else {
        keptHall.push(s);
      }
    }
    stateResult = {
      missing: compared.missing.filter((s) => !prdEnumStates.has(s)),
      hallucinated: keptHall,
      matched_count: compared.matched_count,
      state_via_enum: stateViaEnum,
      state_via_process: stateViaProcess,
    };
  }

  // Permissions & Roles
  let designPagePerms = [...input.designPagePermsInput];
  let designOpOnlyPerms = [...input.designOpOnlyPermsInput];
  const allDesignStdRoles = new Set(
    [...designPagePerms, ...designOpOnlyPerms]
      .filter((p) => p.role && classifyPrdRole(p.role) === "standard")
      .map((p) => p.role),
  );
  if (scopeKind === "delta") {
    designPagePerms = designPagePerms.filter((p) => deltaMatchesPrdPage(p.page, p.source_file_id || null));
    designOpOnlyPerms = designOpOnlyPerms.filter((p) => deltaMatchesPrdPage(p.page, p.source_file_id || null));
  }
  const permCollidingPairs = new Set<string>([
    ...pageCollidingPairs,
    ...scopedPermCollidingPairs(designPagePerms),
  ]);
  const permPageResult = comparePermissionPages(designPagePerms, prdPermPages, permCollidingPairs);
  const prdPermPairs = extractPrdPermissionRolePairs(headings, content);
  let permPairResult = comparePermissionRolePairs(designPagePerms, prdPermPairs, permCollidingPairs);
  let permInversions = comparePermissionPolarity(designPagePerms, prdPermPairs, permCollidingPairs);

  const designPageHasWildcard = designPagePerms.some((p) => classifyPrdRole(p.role) === "wildcard");
  const designOpHasWildcard = designOpOnlyPerms.some((p) => classifyPrdRole(p.role) === "wildcard");
  const designStdRoles = [...new Set([...designPagePerms, ...designOpOnlyPerms].filter((p) => classifyPrdRole(p.role) === "standard").map((p) => p.role))].sort();
  const designCondRoles = [...new Set([...designPagePerms, ...designOpOnlyPerms].filter((p) => classifyPrdRole(p.role) === "conditional").map((p) => p.role))].sort();
  const prdRoles = extractPrdRoles(headings, tables);
  const prdStdRoles = prdRoles.filter((r) => classifyPrdRole(r) === "standard");
  const prdHasWildcard = prdRoles.some((r) => classifyPrdRole(r) === "wildcard");
  const prdCondRoles = [
    ...new Set([
      ...prdRoles.filter((r) => classifyPrdRole(r) === "conditional"),
      ...prdPermPairs.map((p) => p.role).filter((r) => classifyPrdRole(r) === "conditional"),
    ]),
  ].sort();

  const roleMap: Record<string, string> = {};
  for (const r of designStdRoles) roleMap[r] = r;
  const roleCompared = compareEntities(designStdRoles, prdStdRoles, roleMap, null);
  let roleResult: Record<string, unknown> = {
    missing: roleCompared.missing,
    hallucinated: scopeKind === "delta" ? roleCompared.hallucinated.filter((r) => !allDesignStdRoles.has(r)) : roleCompared.hallucinated,
    matched_count: roleCompared.matched_count,
  };
  if (designPageHasWildcard || prdHasWildcard) {
    roleResult = {
      missing: [],
      hallucinated: [],
      matched_count: Math.max(roleCompared.matched_count, Math.min(designStdRoles.length, prdStdRoles.length)),
    };
  }
  if (designStdRoles.length === 0 && !designPageHasWildcard) {
    roleResult = {
      missing: [], hallucinated: [], matched_count: 0, not_evaluated: true,
      note: "Design 未提取到角色清单，角色级比对未评估。",
    };
  }

  const prdRoleSet = new Set(prdRoles);
  const bodies = prdPageBodies(headings, content);
  const operationRoleOmissions: Array<{ page: string; role: string; role_kind: string }> = [];
  for (const fact of designOpOnlyPerms) {
    const kind = classifyPrdRole(fact.role);
    if ((kind !== "standard" && kind !== "conditional") || prdRoleSet.has(fact.role)) continue;
    let bodyText = bodies[fact.page];
    if (bodyText === undefined) {
      bodyText = Object.entries(bodies)
        .filter(([pname]) =>
          pageCodeCompatMatch(pname, fact.page, {
            designSourceFileId: fact.source_file_id || null,
            collidingPairs: pageCollidingPairs.size > 0 ? pageCollidingPairs : null,
            designSourceFileIds: expectedPageSourceIds.get(fact.page) ?? null,
          }),
        )
        .map(([, b]) => b)
        .join("\n");
    }
    if (bodyText.includes(fact.role)) continue;
    operationRoleOmissions.push({ page: fact.page, role: fact.role, role_kind: kind });
  }

  const prdModules = extractPrdModules(headings);
  const moduleResult: { missing: string[]; hallucinated: string[]; matched_count: number; semantic_only: boolean } = {
    missing: [],
    hallucinated: [],
    matched_count: prdModules.length,
    semantic_only: true,
  };
  const hasDesignStates = designDeliverableStates.length > 0;
  const hasPrdStates = prdStates.length > 0;
  let stateEvaluation: Record<string, unknown>;
  let statesAbsent: Array<Record<string, unknown>> = [];
  if (!hasDesignStates) {
    stateEvaluation = {
      status: "not_evaluated",
      message: `Design 侧未声明明确状态机（来源：${designStateSource}），无需状态机比对，状态一致性由 Review 语义核对。`,
      note: "未评估不等于通过；若业务包含状态流转，请在 Design 中声明状态机或由 Review 确认。",
    };
  } else if (!hasPrdStates) {
    stateResult["not_evaluated"] = true;
    stateResult["matched_count"] = 0;
    stateResult["missing"] = [];
    stateResult["hallucinated"] = [];
    if (scopeKind === "delta") {
      stateEvaluation = {
        status: "skipped_delta",
        message: "增量 PRD（delta）未涉及状态迁移表，已按增量模式豁免状态缺失告警。",
        note: "若本次迭代修改了状态机，请补充状态流转表。",
      };
    } else {
      stateEvaluation = {
        status: "cannot_extract",
        message: "状态无法从当前正文提取，需人工验收",
        note: "解析结果为空不代表状态一致；不得将状态缺失视为通过。",
      };
      statesAbsent = [{
        type: "states",
        expected_count: designStates.length,
        note: "Design 声明状态机，但 PRD 未提取到任何状态；核心状态流转表首列必须是「状态」，且不能只画进流程图。",
      }];
    }
  } else {
    stateEvaluation = { status: "extracted", message: "状态已从 PRD 正文提取，仍需人工核对状态集合与流转是否与 Design 一致。" };
  }

  const designRoles = [...new Set(designPagePerms.map((p) => p.role).filter(Boolean))].sort();
  const designHasPerms = designPagePerms.some((p) => Boolean(p.page || p.role));
  const prdHasPageSemantic = prdPermPages.length > 0 || prdPermPairs.some((p) => p.source === "page");
  const prdHasPerms = prdPermPages.length > 0 || prdPermPairs.length > 0 || prdRoles.length > 0;
  const bothSidesExtracted = designHasPerms && prdHasPageSemantic;

  let permResult: { missing: string[]; hallucinated: string[]; matched_count: number; not_evaluated?: boolean };
  let permissionEvaluation: Record<string, unknown>;
  if (bothSidesExtracted) {
    permResult = permPageResult;
    permissionEvaluation = {
      status: "extracted",
      message: "PRD 采用页面/操作级权限表，与 Design 权限同构，已完成确定性比对。",
    };
  } else {
    permResult = { missing: [], hallucinated: [], matched_count: 0, not_evaluated: true };
    permPairResult = { missing: [], hallucinated: [], matched_count: 0, not_evaluated: true };
    permInversions = [];
    permissionEvaluation =
      designHasPerms && !prdHasPerms
        ? {
            status: "cannot_extract",
            message: "权限事实无法提取或任意一侧未声明，需人工验收",
            note: "解析结果为空不代表权限一致；不得将权限缺失视为通过。",
          }
        : {
            status: "not_evaluated",
            message: "PRD 以「角色 × 业务能力」矩阵或自然语言表达权限，与 Design 的「页面/操作 × 角色」不是同一 ID 空间，不做页面级确定性比对；两侧事实见 permission_facts，由 AI 逐模块核对。",
            note: "未评估不等于通过：须用 permission_facts 的 Design 角色清单与 PRD 角色权限表逐模块比对。",
          };
  }

  const permissionFacts = {
    design_source: designPermissionSource,
    state_source: designStateSource,
    comparable: bothSidesExtracted,
    design_page_role_pairs: designPagePerms.length,
    design_roles: designRoles,
    design_standard_roles: designStdRoles,
    design_conditional_roles: designCondRoles,
    design_page_has_wildcard: designPageHasWildcard,
    design_operation_has_wildcard: designOpHasWildcard,
    prd_conditional_roles: prdCondRoles,
    operation_role_omissions: operationRoleOmissions,
    operation_role_omissions_count: operationRoleOmissions.length,
    design_suspicious_roles: designRoles.filter((r) => ROLE_SUSPICIOUS_PATTERN.test(r)),
    design_index_stats: indexedActive && designIndex ? designPermissionSourceStats(designIndex) : null,
    prd_permission_pages: [...prdPermPages].sort(),
    prd_permission_capabilities: prdPermCaps,
    prd_roles: [...prdRoles].sort(),
    note: "Permission facts from both sides, for AI/manual module-by-module verification; deterministic page-level comparison only runs when both sides are page-semantic.",
  };

  const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const fAttrs = asArr(fieldResult["attribute_mismatch"]).filter(isPlainRecord);
  const fDetAttrs = asArr(fieldResult["deterministic_attribute_mismatch"]);
  const fEnumMismatch = asArr(fieldResult["enum_mismatch"]);
  const fInternalIssues = asArr(fieldResult["internal_field_issues"]);
  const fMergedSplit = asArr(fieldResult["merged_split_unmatched"]);
  const fMissing = asArr(fieldResult["missing"]);
  const fHall = asArr(fieldResult["hallucinated"]);
  const pMissing = asArr(pageResult["missing"]);
  const pHall = asArr(pageResult["hallucinated"]);
  const sMissing = asArr(stateResult["missing"]);
  const sHall = asArr(stateResult["hallucinated"]);
  const rMissing = asArr(roleResult["missing"]);
  const rHall = asArr(roleResult["hallucinated"]);

  const idxMissing = asArr(indexedResult["missing"]).filter(isPlainRecord);
  const idxAbsent = asArr(indexedResult["absent"]);
  const idxHall = asArr(indexedResult["hallucinated"]).filter(isPlainRecord);
  const idxAttrs = asArr(indexedResult["attribute_mismatch"]);
  const idxVariants = asArr(indexedResult["field_name_variants"]);
  const idxOps = isPlainRecord(indexedResult["operations"]) ? indexedResult["operations"] : null;

  const needsSemanticItems: unknown[] = [
    ...fAttrs.filter((it) => !it["deterministic"]),
    ...fMergedSplit,
    ...stateViaEnum,
    ...stateViaProcess,
    ...idxVariants,
  ];
  if (idxOps && Number(idxOps["expected_count"] ?? 0) > 0) {
    needsSemanticItems.push({
      issue: "operations_semantic",
      note: idxOps["note"],
      expected_count: idxOps["expected_count"],
    });
  }
  const needsSemanticCount = needsSemanticItems.length + pageLanding.page_merges.length;
  const totalDetAttrMismatch = fDetAttrs.length + idxAttrs.length;
  const totalAttrMismatch = totalDetAttrMismatch + needsSemanticCount;

  const deterministicCount =
    fHall.length + pHall.length + idxHall.length + sHall.length +
    permResult.hallucinated.length + permPairResult.hallucinated.length +
    rHall.length + moduleResult.hallucinated.length +
    totalDetAttrMismatch + fInternalIssues.length + permInversions.length +
    idxAbsent.length + statesAbsent.length + deltaEmptyScope.length;

  const possibleOmissionsCount =
    fMissing.length + pMissing.length + idxMissing.length + sMissing.length +
    permResult.missing.length + permPairResult.missing.length +
    rMissing.length + moduleResult.missing.length +
    operationRoleOmissions.length + pageLanding.body_omissions.length;

  const hasHallucination = deterministicCount > 0;
  const hasMissing = possibleOmissionsCount > 0;
  const hasAttrMismatch = totalAttrMismatch > 0;
  const exitReason = hasHallucination
    ? "deterministic_conflict"
    : hasMissing
      ? "possible_omission"
      : hasAttrMismatch
        ? "needs_semantic_judgment"
        : "ok";

  return {
    report: {
      evaluation_status: "evaluated",
      structure_evaluation: structureEvaluation,
      source: {
        design: "output/design/设计集清单.json (design set manifest)",
        prd: `${prdRel} (human-readable)`,
        scope_kind: scopeKind,
        structure_source: structureSource,
        design_index_used: indexedActive,
        design_state_source: designStateSource,
        design_permission_source: designPermissionSource,
      },
      extracted: {
        prd_fields_count: prdFields.length,
        prd_pages_count: prdPages.length,
        prd_states_count: prdStates.length,
        prd_permission_pages_count: prdPermPages.length,
        prd_permission_role_pairs_count: prdPermPairs.length,
        prd_roles_count: permissionFacts.prd_roles.length,
        prd_modules_count: moduleResult.matched_count,
      },
      fields: fieldResult,
      pages: pageResult,
      states: stateResult,
      state_evaluation: stateEvaluation,
      permissions: permResult,
      permission_role_pairs: permPairResult,
      permission_inversions: permInversions,
      permission_evaluation: permissionEvaluation,
      permission_facts: permissionFacts,
      roles: roleResult,
      modules: moduleResult,
      design_index: {
        used: indexedActive,
        from_file: false,
        path: indexedActive ? ".workflow/runtime/context/design/index/design-index.json" : null,
        structure: indexedResult,
        error: null,
      },
      classification: {
        deterministic_conflicts: {
          fields: [...fHall, ...idxHall.filter((i) => i["type"] === "field")],
          field_absent: idxAbsent,
          states_absent: statesAbsent,
          field_enums: fEnumMismatch,
          field_attributes: fDetAttrs,
          internal_fields: fInternalIssues,
          permission_inversions: permInversions,
          pages: [...pHall, ...idxHall.filter((i) => i["type"] === "page")],
          states: sHall,
          permission_pages: permResult.hallucinated,
          permission_role_pairs: permPairResult.hallucinated,
          roles: rHall,
          modules: moduleResult.hallucinated,
          design_index: [...idxHall, ...idxAttrs],
          ...(deltaEmptyScope.length > 0 ? { delta_empty_scope: deltaEmptyScope } : {}),
          count: deterministicCount,
        },
        possible_omissions: {
          fields: [...fMissing, ...idxMissing.filter((i) => i["type"] === "field")],
          pages: [...pMissing, ...idxMissing.filter((i) => i["type"] === "page")],
          states: sMissing,
          permission_pages: permResult.missing,
          permission_role_pairs: permPairResult.missing,
          roles: rMissing,
          operation_role_omissions: operationRoleOmissions,
          modules: moduleResult.missing,
          design_index: idxMissing,
          page_body: pageLanding.body_omissions,
          count: possibleOmissionsCount,
        },
        needs_semantic_judgment: {
          attribute_mismatches: needsSemanticItems,
          page_merges: pageLanding.page_merges,
          count: needsSemanticCount,
          hint: "字段类型等价性、同名字段对象归属、合并字段拆分碎片和状态枚举表达口径仍需语义判断；明确属性缺失和差异已归入确定性冲突。",
        },
      },
      warnings: { field_tables: fieldTableWarnings, count: fieldTableWarnings.length },
      summary: {
        check_status: "evaluated",
        total_missing: possibleOmissionsCount,
        total_hallucinated: deterministicCount,
        total_field_absent: idxAbsent.length,
        total_attribute_mismatch: totalAttrMismatch,
        total_deterministic_attribute_mismatch: totalDetAttrMismatch,
        total_internal_field_issues: fInternalIssues.length,
        total_permission_inversions: permInversions.length,
        total_operation_role_omissions: operationRoleOmissions.length,
        has_hallucination: hasHallucination,
        has_missing: hasMissing,
        has_attribute_mismatch: hasAttrMismatch,
        total_warnings: fieldTableWarnings.length,
        has_warnings: fieldTableWarnings.length > 0,
      },
      exit_reason: exitReason,
    },
    exitCode: exitReason === "deterministic_conflict" ? 1 : 0,
    stderrMessages,
  };
}
