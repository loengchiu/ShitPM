/**
 * prd-consistency-check 四阶段主流程编排核心（已拆分报告组装至 report-core.ts）。
 */

import { join, resolve } from "node:path";
import { classifyPrdRole, fuzzyFieldMatch, isUnsupportedFormat } from "../../design/index.ts";
import {
  DEFAULT_PRD_POSIX,
  DESIGN_MANIFEST_REL_POSIX,
  PAGE_CODE_PREFIX_RE,
  buildPageCollisionKeys,
  collisionMapKey,
  formatModuleKeyHint,
  isFilePath,
  isPlainRecord,
  loadDesignManifest,
  normalizePageMatchKey,
  parseHeadings,
  parseTables,
  readUtf8Safe,
  resolvePrdTarget,
  resolveScopeKind,
} from "../../lib/index.ts";
import {
  compareEntities,
  compareFieldAttributes,
  compareFieldSets,
  compareInternalFieldDelivery,
} from "./compare-fields-core.ts";
import { pageCodeCompatMatch } from "./compare-perms-core.ts";
import {
  designContextTitles,
  designFieldObjects,
  extractLegacyDesignStates,
  loadDesignEntitiesFromMd,
  loadIndexedDesignFacts,
  type LoadedDesignFacts,
} from "./design-facts-core.ts";
import {
  extractPrdPages,
  extractPrdPermissionCapabilities,
  extractPrdPermissionPages,
  extractPrdStates,
  scopePrdToModule,
} from "./extract-entities-core.ts";
import { extractPrdFields } from "./extract-fields-core.ts";
import { compareIndexedStructure, findPageBodyLandingIssues } from "./indexed-structure-core.ts";
import { assembleConsistencyReport } from "./report-core.ts";
import { findPrdModuleRanges } from "./sections-core.ts";
import { buildStructureNotEvaluatedReport, evaluatePrdPageStructure } from "./structure-core.ts";
import {
  NON_CONCRETE_STATE_NAMES,
  splitStateTokens,
  type DesignPermFact,
  type PrdConsistencyOptions,
  type PrdConsistencyResult,
} from "./types-core.ts";

function buildEmptySummary(): Record<string, unknown> {
  return {
    total_missing: 0,
    total_hallucinated: 0,
    total_attribute_mismatch: 0,
    total_deterministic_attribute_mismatch: 0,
    total_internal_field_issues: 0,
    total_permission_inversions: 0,
    has_hallucination: false,
    has_missing: false,
    has_attribute_mismatch: false,
  };
}

export function runPrdConsistencyCheck(options: PrdConsistencyOptions): PrdConsistencyResult {
  const stderrMessages: string[] = [];
  if (options.legacy) {
    stderrMessages.push("提示：--legacy 已弃用，现统一走 design-index 内存只读解析。");
  }
  const projectRoot = resolve(options.projectRoot);
  const manifestPath = join(projectRoot, DESIGN_MANIFEST_REL_POSIX);
  const isExplicitLegacy = Boolean(options.legacy) || !isFilePath(manifestPath);

  let content = "";
  let prdRel: string = DEFAULT_PRD_POSIX;
  let scopeKind = "baseline";
  let isDefaultFallback = true;

  const readTarget = (): PrdConsistencyResult | null => {
    const resolved = resolvePrdTarget(projectRoot, {
      prdFile: options.prdFile,
      module: options.module,
      iteration: options.iteration,
      scopeKind: options.scopeKind,
    });
    if (!resolved.ok) {
      return { report: { error: resolved.error }, exitCode: 2, stderrMessages };
    }
    prdRel = resolved.prdRel;
    scopeKind = resolved.scopeKind;
    isDefaultFallback = resolved.isDefaultFallback;
    if (!isFilePath(resolved.prdPath)) {
      if (options.allowNoPrd) {
        return {
          report: {
            skipped: true,
            reason: "PRD 不存在（Prototype-only 项目），跳过 PRD 一致性检查",
            project_type: "prototype-only",
            exit_reason: "skipped",
          },
          exitCode: 0,
          stderrMessages,
        };
      }
      return { report: { error: `PRD file not found: ${resolved.prdPath}` }, exitCode: 2, stderrMessages };
    }
    const readRes = readUtf8Safe(resolved.prdPath);
    if (!readRes.ok) {
      return { report: { error: `PRD 读取失败: ${readRes.message}` }, exitCode: 2, stderrMessages };
    }
    content = readRes.data;
    return null;
  };

  if (options.prdFile) {
    const early = readTarget();
    if (early) return early;
  } else if (options.stdinContent && options.stdinContent.trim()) {
    const skRes = resolveScopeKind(projectRoot, null, {
      explicitScopeKind: options.scopeKind,
      module: options.module,
      iteration: options.iteration,
    });
    if (!skRes.ok) return { report: { error: skRes.message }, exitCode: 2, stderrMessages };
    content = options.stdinContent;
    scopeKind = skRes.data;
    prdRel = DEFAULT_PRD_POSIX;
    isDefaultFallback = true;
  } else {
    const early = readTarget();
    if (early) return early;
  }

  const initialHeadings = parseHeadings(content);
  const moduleRanges = findPrdModuleRanges(initialHeadings);
  let moduleScopeError: string | null = null;
  if (options.module) {
    const scoped = scopePrdToModule(content, initialHeadings, options.module, {
      projectRoot,
      isDefaultFallback,
    });
    moduleScopeError = scoped.error;
    if (scoped.error === null) content = scoped.content;
  } else if (!isExplicitLegacy && moduleRanges.length > 1) {
    moduleScopeError = "PRD 含多个模块，请使用 --module 指定目标模块";
  }

  const manifestRes = isExplicitLegacy ? null : loadDesignManifest(projectRoot);
  if (manifestRes && !manifestRes.ok && manifestRes.code === "manifest_invalid_shape") {
    const rawMsg = manifestRes.message.includes("合法 type")
      ? "设计集清单存在非法 type，索引不可用：调用方须先修正清单"
      : manifestRes.message;
    return {
      report: {
        evaluation_status: "blocked",
        exit_reason: "deterministic_conflict",
        error: `Design 索引失效或缺失: ${rawMsg}`,
        classification: {
          deterministic_conflicts: [`Design 索引失效或缺失: ${rawMsg}`],
          needs_semantic_judgment: [],
          possible_omissions: [],
        },
        summary: buildEmptySummary(),
      },
      exitCode: 1,
      stderrMessages,
    };
  }
  const manifestError = isExplicitLegacy ? null : (manifestRes?.ok ? null : "manifest_error");
  let indexedActive = false;
  let structureSource = "none";
  let designFacts: LoadedDesignFacts | null = null;
  let designData: Record<string, unknown> | null = null;
  let designIndex: Record<string, unknown> | null = null;
  let indexedResult: Record<string, unknown> = {
    enabled: false, expected_count: 0, matched_count: 0, missing: [], hallucinated: [], attribute_mismatch: [],
  };

  if (!isExplicitLegacy && !manifestError) {
    const loaded = loadIndexedDesignFacts(projectRoot, options.module);
    if (loaded.moduleScopeError && !moduleScopeError) moduleScopeError = loaded.moduleScopeError;
    if (loaded.indexError) {
      return {
        report: {
          evaluation_status: "blocked",
          exit_reason: "deterministic_conflict",
          error: `Design 索引失效或缺失: ${loaded.indexError}`,
          classification: {
            deterministic_conflicts: [`Design 索引失效或缺失: ${loaded.indexError}`],
            needs_semantic_judgment: [],
            possible_omissions: [],
          },
          summary: buildEmptySummary(),
        },
        exitCode: 1,
        stderrMessages,
      };
    }
    designIndex = loaded.facts?.raw_index ?? null;
    if (designIndex && isUnsupportedFormat(designIndex)) {
      const msg = "Design 为旧版未结构化格式，主路径只消费标准四级页面/五级区块/六级字段与操作。若需对旧版执行兼容诊断，请显式传入 --legacy 参数。";
      return {
        report: {
          evaluation_status: "not_evaluated",
          exit_reason: "not_evaluated",
          structure_evaluation: { status: "not_evaluated", message: msg, found: [], object_unit_slots: [], object_units: [], missing: [] },
          message: msg,
          source: {
            design: "output/design/设计集清单.json (design set manifest)",
            prd: prdRel,
            scope_kind: scopeKind,
            structure_source: "unsupported-format",
            design_index_used: false,
            design_state_source: "none",
            design_permission_source: "none",
          },
          classification: {
            deterministic_conflicts: { fields: [], pages: [], states: [], count: 0 },
            possible_omissions: { fields: [], pages: [], states: [], count: 0 },
            needs_semantic_judgment: { attribute_mismatches: [], page_merges: [], count: 0 },
          },
          summary: { check_status: "not_evaluated", ...buildEmptySummary() },
        },
        exitCode: 0,
        stderrMessages,
      };
    }
    if (moduleScopeError || !designIndex) {
      if (!moduleScopeError) moduleScopeError = "Design 索引不可用：未能加载可对账的索引结构";
      indexedActive = false;
      structureSource = "module-scope";
    } else {
      indexedResult = compareIndexedStructure(designIndex, content, scopeKind);
      indexedActive = Boolean(indexedResult["enabled"]);
      structureSource = "design-index-live";
      designFacts = loaded.facts;
    }
  } else {
    const entRes = loadDesignEntitiesFromMd(projectRoot, options.module);
    if (!entRes.data) {
      return { report: { error: entRes.error ?? "无法加载 design 实体" }, exitCode: 2, stderrMessages };
    }
    designData = entRes.data;
    structureSource = "design-index-live";
  }

  const headings = parseHeadings(content);
  const tables = parseTables(content, headings);
  let structureEvaluation: Record<string, unknown>;
  if (moduleScopeError) {
    let reasonText = moduleScopeError;
    if (options.module && moduleScopeError.includes("设计集清单中没有模块")) {
      const hint = formatModuleKeyHint(projectRoot, options.module);
      if (hint) reasonText = `${moduleScopeError}（${hint}）`;
    }
    structureEvaluation = {
      status: "not_evaluated",
      message: "未检查：无法唯一定位目标 PRD 模块，未执行确定性比对，不得视为通过。",
      reason: reasonText,
      found: [],
      missing: [],
    };
  } else {
    structureEvaluation = evaluatePrdPageStructure(headings, tables, content);
  }

  if (structureEvaluation["status"] !== "evaluated") {
    const source = {
      design: "output/design/设计集清单.json (design set manifest)",
      prd: `${prdRel} (human-readable)`,
      scope_kind: scopeKind,
      structure_source: structureSource,
      design_index_used: indexedActive,
      design_state_source: "not_loaded",
      design_permission_source: "not_loaded",
    };
    const report = buildStructureNotEvaluatedReport(structureEvaluation, source, indexedResult);
    if (structureEvaluation["status"] === "blocked") {
      report["evaluation_status"] = "blocked";
      if (isPlainRecord(report["summary"])) {
        report["summary"]["check_status"] = "blocked";
        report["summary"]["note"] = "结构未通过：缺少必留锚点或旧结构；修复标题与表格后重新运行。";
      }
      report["exit_reason"] = "deterministic_conflict";
      return { report, exitCode: 1, stderrMessages };
    }
    return { report, exitCode: 0, stderrMessages };
  }

  let designStates: readonly Record<string, unknown>[];
  let designStateSource: string;
  let designPagePermsInput: readonly DesignPermFact[];
  let designOpOnlyPermsInput: readonly DesignPermFact[];
  let designPermissionSource: string;
  let designFields: readonly Record<string, unknown>[] = [];
  let designPages: readonly Record<string, unknown>[] = [];
  let designNonPageFields: readonly Record<string, unknown>[] = [];
  const fieldTitleToId: Record<string, string> = {};
  const pageTitleToId: Record<string, string> = {};
  let designFieldObjs: readonly Record<string, unknown>[] = [];
  let expectedPageNames: readonly string[];
  let designDeliverableStates: string[];

  if (indexedActive && designFacts) {
    designStates = designFacts.states;
    designStateSource = designStates.length > 0 ? "design-index-live" : "design-index-live-empty";
    designPagePermsInput = designFacts.permissions.page;
    designOpOnlyPermsInput = designFacts.permissions.operation_only;
    designPermissionSource = "design-index-live";
    expectedPageNames = designFacts.expected_page_names;
    designDeliverableStates = [...designFacts.deliverable_states];
  } else {
    const legacySt = extractLegacyDesignStates(projectRoot, options.module);
    designStates = legacySt.states;
    designStateSource = legacySt.source;
    const rawPerms = designData && Array.isArray(designData["permissions"]) ? designData["permissions"].filter(isPlainRecord) : [];
    designPagePermsInput = rawPerms.map((p) => ({
      page: String(p["page"] ?? ""),
      role: String(p["role"] ?? ""),
      source: String(p["source"] ?? "page"),
      role_kind: classifyPrdRole(String(p["role"] ?? "")),
      source_file_id: String(p["source_file_id"] ?? ""),
      action: typeof p["action"] === "string" ? p["action"] : undefined,
    }));
    designOpOnlyPermsInput = [];
    designPermissionSource = designPagePermsInput.length > 0 ? "design-index-live" : "design-index-live-empty";
    designFields = designData && Array.isArray(designData["fields"]) ? designData["fields"].filter(isPlainRecord) : [];
    designPages = designData && Array.isArray(designData["pages"]) ? designData["pages"].filter(isPlainRecord) : [];
    designNonPageFields = designData && Array.isArray(designData["non_page_fields"]) ? designData["non_page_fields"].filter(isPlainRecord) : [];
    for (const f of designFields) {
      if (typeof f["title"] === "string") fieldTitleToId[f["title"]] = String(f["id"] ?? f["title"]);
    }
    for (const p of designPages) {
      if (typeof p["title"] === "string") pageTitleToId[p["title"]] = String(p["id"] ?? p["title"]);
    }
    designFieldObjs = designFieldObjects(projectRoot, designFields);
    expectedPageNames = designPages.map((p) => String(p["title"] ?? "")).filter(Boolean);
    designDeliverableStates = [];
    const seenSt = new Set<string>();
    for (const st of designStates) {
      const t = typeof st["title"] === "string" ? st["title"] : "";
      if (!t || NON_CONCRETE_STATE_NAMES.has(t)) continue;
      for (const tok of splitStateTokens(t)) {
        if (tok && !seenSt.has(tok)) {
          seenSt.add(tok);
          designDeliverableStates.push(tok);
        }
      }
    }
  }

  const fieldTableWarnings: Array<Record<string, unknown>> = [];
  const prdFields = extractPrdFields(headings, tables, content, { warnings: fieldTableWarnings });
  const prdPages = extractPrdPages(headings);
  const prdStates = extractPrdStates(headings, tables);
  const prdPermPages = extractPrdPermissionPages(headings, content);
  const prdPermCaps = extractPrdPermissionCapabilities(headings, tables);

  const prdPageRawKeys = new Set(prdPages.map((n) => normalizePageMatchKey(n, false)));
  const prdPageUnprefixedKeys = new Set(
    prdPages.filter((n) => !PAGE_CODE_PREFIX_RE.test(n.trim())).map((n) => normalizePageMatchKey(n, true)),
  );
  const prdPageStrippedAllKeys = new Set(prdPages.map((n) => normalizePageMatchKey(n, true)));
  const indexedPagesForScope = indexedActive && designFacts ? designFacts.pages : [];
  const pageCollidingPairs = buildPageCollisionKeys(
    indexedPagesForScope
      .filter((p) => typeof p["name"] === "string" && p["name"].length > 0)
      .map((p) => [String(p["source_file_id"] ?? ""), String(p["name"])] as const),
  );
  const expectedPageSourceIds = new Map<string, Set<string>>();
  for (const p of indexedPagesForScope) {
    const nm = typeof p["name"] === "string" ? p["name"] : "";
    const sid = typeof p["source_file_id"] === "string" ? p["source_file_id"] : "";
    if (!nm || !sid) continue;
    const set = expectedPageSourceIds.get(nm) ?? new Set<string>();
    set.add(sid);
    expectedPageSourceIds.set(nm, set);
  }

  const deltaMatchesPrdPage = (name: string, sid?: string | null): boolean => {
    const rawK = normalizePageMatchKey(name, false);
    if (prdPageRawKeys.has(rawK)) return true;
    const strippedK = normalizePageMatchKey(name, true);
    if (!strippedK) return false;
    if (pageCollidingPairs.size > 0) {
      if (sid && pageCollidingPairs.has(collisionMapKey(sid, strippedK))) return false;
      if (!sid) {
        for (const s of expectedPageSourceIds.get(name) ?? []) {
          if (pageCollidingPairs.has(collisionMapKey(s, strippedK))) return false;
        }
      }
    }
    if (PAGE_CODE_PREFIX_RE.test(name.trim())) return prdPageUnprefixedKeys.has(strippedK);
    return prdPageStrippedAllKeys.has(strippedK);
  };

  const deltaEmptyScope: Array<Record<string, unknown>> = [];
  const scopedExpectedPageNames =
    scopeKind === "delta" ? expectedPageNames.filter((name) => deltaMatchesPrdPage(name)) : expectedPageNames;
  if (scopeKind === "delta" && expectedPageNames.length > 0 && scopedExpectedPageNames.length === 0) {
    deltaEmptyScope.push({
      type: "delta_empty_scope",
      note: "增量 PRD（delta）未命中任何 Design 页面标题，请确认目标页面标题是否准确或避免空写绕过。",
    });
  }

  const pageLanding = findPageBodyLandingIssues(content, headings, scopedExpectedPageNames, {
    collidingKeys: pageCollidingPairs,
    pageSourceIds: expectedPageSourceIds,
  });

  let fieldResult: Record<string, unknown>;
  let pageResult: Record<string, unknown>;
  if (indexedActive) {
    fieldResult = {
      missing: [], hallucinated: [], attribute_mismatch: [], enum_mismatch: [],
      deterministic_attribute_mismatch: [], internal_field_issues: [], merged_split_unmatched: [], merged_attr_skipped: 0,
    };
    pageResult = {
      missing: [], hallucinated: [],
      matched_count: scopeKind === "delta" ? scopedExpectedPageNames.length : prdPages.length,
    };
  } else {
    const fSet = compareFieldSets(designFields, prdFields, fieldTitleToId, fuzzyFieldMatch, designContextTitles(projectRoot));
    const attrRes = compareFieldAttributes(designFields, prdFields, fuzzyFieldMatch, designFieldObjs);
    const detAttrs = attrRes.mismatches.filter((it) => Boolean(it["deterministic"]));
    const enumMismatch = detAttrs.filter(
      (it) =>
        (Array.isArray(it["enum_missing"]) && it["enum_missing"].length > 0) ||
        (Array.isArray(it["enum_hallucinated"]) && it["enum_hallucinated"].length > 0),
    );
    const internalIssues = compareInternalFieldDelivery(designNonPageFields, prdFields, fieldTitleToId, fuzzyFieldMatch);
    const pRes = compareEntities(
      designPages.map((p) => String(p["title"] ?? "")),
      prdPages,
      pageTitleToId,
      (prdP, map) => {
        for (const dp of Object.keys(map)) {
          if (pageCodeCompatMatch(prdP, dp)) return map[dp] ?? null;
        }
        return null;
      },
    );
    fieldResult = {
      ...fSet,
      attribute_mismatch: attrRes.mismatches,
      merged_attr_skipped: attrRes.merged_attr_skipped,
      enum_mismatch: enumMismatch,
      deterministic_attribute_mismatch: detAttrs,
      internal_field_issues: internalIssues,
      ...(scopeKind === "delta" ? { missing: [] } : {}),
    };
    pageResult = {
      missing: scopeKind === "delta" ? [] : pRes.missing,
      hallucinated: pRes.hallucinated,
      matched_count: pRes.matched_count,
    };
  }

  return assembleConsistencyReport({
    projectRoot, content, headings, tables, prdRel, scopeKind,
    indexedActive, structureSource, designFacts, designIndex,
    indexedResult, structureEvaluation, designStates, designStateSource,
    designPermissionSource, designPagePermsInput, designOpOnlyPermsInput,
    designDeliverableStates, expectedPageNames, scopedExpectedPageNames,
    deltaMatchesPrdPage, deltaEmptyScope, pageCollidingPairs, expectedPageSourceIds,
    fieldResult, pageResult, fieldTableWarnings, pageLanding,
    prdFields, prdPages, prdStates, prdPermPages, prdPermCaps, stderrMessages,
  });
}
