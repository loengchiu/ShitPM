/**
 * `prototype-consistency-check` 主校验与报告核心。
 */

import { basename, extname, join, resolve } from "node:path";
import { loadVerifiedIndex, resolvePageProjection } from "../../design/index.ts";
import {
  hasConflictingPageCodePrefix,
  isFilePath,
  isPlainRecord,
  modulePrdAliases,
  normalizePageMatchKey,
  readJsonFile,
} from "../../lib/index.ts";
import { scanMissingPageAnchors, scanPageAnchorConflicts } from "./anchors-core.ts";
import {
  findFixtureFiles,
  parseAllRoutes,
  parseAllWorkflows,
  relativeSourcePath,
} from "./js-parser-core.ts";
import {
  buildStateMachineObjects,
  checkFlowActionInvalid,
  checkVerbatimActionLabels,
  checkVerbatimStateKeys,
  extractExpectedSets,
  manifestModuleMap,
  matchWorkflowObject,
} from "./states-core.ts";
import {
  EXCLUDED_DIRS,
  FIXTURE_SOURCE_PREFIXES,
  makeConflictItem,
  makeFatalPayload,
  type ConsistencyConflictItem,
  type ConsistencyPayload,
  type ParsedProtoRoute,
} from "./types-core.ts";

export interface ConsistencyCheckOptions {
  readonly projectRoot: string;
  readonly module?: string | null;
  readonly prototypeSrc?: string | null;
  readonly designManifest?: string | null;
}

function isFixtureRoute(route: ParsedProtoRoute, fixtureFiles: readonly string[]): boolean {
  const pageName = route.page ?? route.component;
  if (!pageName) return false;
  const target = pageName.toLowerCase();
  return fixtureFiles.some((item) => basename(item, extname(item)).toLowerCase() === target);
}

export function runPrototypeConsistencyCheck(
  options: ConsistencyCheckOptions,
): { readonly payload: ConsistencyPayload; readonly exitCode: 0 | 1 | 2 } {
  const root = resolve(options.projectRoot);
  const protoSrc = options.prototypeSrc ? resolve(options.prototypeSrc) : join(root, "output", "prototype", "src");
  const protoRoot = resolve(protoSrc, "..");
  const manifestPath = options.designManifest
    ? resolve(options.designManifest)
    : join(root, "output", "design", "设计集清单.json");

  if (isFilePath(join(protoSrc, "routes.jsx")) && isFilePath(join(protoRoot, "vendor", "runtime.js"))) {
    return makeFatalPayload(
      "检测到 src/routes.jsx 与 vendor/runtime.js：属 2.1.x 旧模板项目，需人工决定迁移或沿用旧版本分支；本脚本不自动迁移旧项目。",
      {
        prototype_source: relativeSourcePath(protoSrc, root),
        legacy_markers: [
          relativeSourcePath(join(protoSrc, "routes.jsx"), root),
          relativeSourcePath(join(protoRoot, "vendor", "runtime.js"), root),
        ],
      },
    );
  }

  let routesPath = join(protoSrc, "routes.js");
  if (!isFilePath(routesPath)) routesPath = join(protoSrc, "routes.jsx");
  const workflowPath = join(protoSrc, "workflow.js");
  const workflowRel = relativeSourcePath(workflowPath, root);

  const source: Record<string, unknown> = {
    design_manifest: relativeSourcePath(manifestPath, root),
    design_index: ".workflow/runtime/context/design/index/design-index.json",
    prototype_source: relativeSourcePath(protoSrc, root),
    routes: relativeSourcePath(routesPath, root),
    workflow: isFilePath(workflowPath) ? workflowRel : null,
    workflow_present: isFilePath(workflowPath),
    excluded_dirs: [...EXCLUDED_DIRS].sort(),
    fixture_source_prefixes: [...FIXTURE_SOURCE_PREFIXES].sort(),
    anchor_scan_dirs: ["pages"],
    data_page_owner: "src/app.js 路由壳层",
  };

  if (!isFilePath(manifestPath)) return makeFatalPayload(`设计集清单不存在: ${manifestPath}`, source);
  const manifestRes = readJsonFile(manifestPath);
  if (!manifestRes.ok || !isPlainRecord(manifestRes.data)) {
    return makeFatalPayload(`设计集清单无法解析: ${manifestPath}`, source);
  }

  const indexPath = join(root, ".workflow", "runtime", "context", "design", "index", "design-index.json");
  if (!isFilePath(indexPath)) return makeFatalPayload(`Design 索引不存在: ${indexPath}`, source);
  let verified;
  try {
    verified = loadVerifiedIndex(root);
  } catch (err) {
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return makeFatalPayload(`Design Index 无法验证: ${detail}`, source);
  }
  if (!verified.index || verified.error) {
    return makeFatalPayload(verified.error ?? "Design Index 无法验证", source);
  }
  const index = verified.index;
  source["design_index_from_file"] = verified.fromFile;

  let fixtureFiles: string[];
  let routes: ParsedProtoRoute[];
  let workflows: Record<string, unknown> | null;
  try {
    fixtureFiles = findFixtureFiles(protoSrc, root);
    routes = parseAllRoutes(routesPath, root);
    workflows = parseAllWorkflows(workflowPath);
  } catch (err) {
    return makeFatalPayload(err instanceof Error ? err.message : String(err), source);
  }

  const modOpt = options.module ?? null;
  if (modOpt !== null && !modOpt.trim()) {
    return makeFatalPayload("--module 不能为空白；请传入有效模块名", source);
  }

  let targetModIds: Set<string> | null = null;
  let targetAliases = new Set<string>();
  let targetPageKeys: Set<string> | null = null;
  const targetRawNames = new Set<string>();
  const targetNormNames = new Set<string>();
  if (modOpt !== null) {
    const modClean = modOpt.trim();
    const aliasesInfo = modulePrdAliases(root, modClean);
    targetModIds = new Set<string>();
    targetAliases = new Set<string>([modClean]);
    if (aliasesInfo.matchedEntry) {
      targetModIds.add(aliasesInfo.matchedEntry.id);
      for (const a of aliasesInfo.targetAliases) targetAliases.add(a);
    } else {
      for (const item of aliasesInfo.allModules) {
        if (modClean === item.id || modClean === item.module || item.aliases.has(modClean)) {
          targetModIds.add(item.id);
          if (item.module) targetAliases.add(item.module);
          for (const a of item.aliases) targetAliases.add(a);
        }
      }
    }
    if (targetModIds.size === 0) return makeFatalPayload(`未知模块：${modClean}`, source);
    targetPageKeys = new Set<string>();
    const pages = Array.isArray(index["pages"]) ? index["pages"].filter(isPlainRecord) : [];
    for (const p of pages) {
      const srcId = String(p["source_file_id"] ?? "");
      if (!targetModIds.has(srcId)) continue;
      const proj = resolvePageProjection(p, srcId);
      const pk = proj.page_key.trim().toLowerCase();
      const pname = String(p["name"] ?? "").trim();
      if (pk) targetPageKeys.add(pk);
      if (pname) {
        targetRawNames.add(pname);
        targetNormNames.add(normalizePageMatchKey(pname, true));
      }
    }
  }

  source["fixture_files"] = fixtureFiles;
  const expected = extractExpectedSets(index);
  const modMap = manifestModuleMap(manifestRes.data);
  const { objects, hasCurrent } = buildStateMachineObjects(index, modMap);
  const conflicts: ConsistencyConflictItem[] = [];
  const oosConflicts: ConsistencyConflictItem[] = [];

  try {
    const anchorScan = scanPageAnchorConflicts(protoSrc, root, targetPageKeys);
    conflicts.push(...anchorScan.conflicts);
    oosConflicts.push(...anchorScan.oosConflicts);
    const missScan = scanMissingPageAnchors(protoSrc, routes, index, root, targetPageKeys);
    conflicts.push(...missScan.conflicts);
    oosConflicts.push(...missScan.oosConflicts);
  } catch (err) {
    return makeFatalPayload(err instanceof Error ? err.message : String(err), source);
  }

  const titleInExpected = (rtTitle: string): boolean => {
    if (expected.page.has(rtTitle)) return true;
    const norm = normalizePageMatchKey(rtTitle, true);
    if (!norm) return false;
    for (const expName of expected.page) {
      if (hasConflictingPageCodePrefix(rtTitle, expName)) continue;
      if (normalizePageMatchKey(expName, true) === norm) return true;
    }
    return false;
  };

  const routeInScope = (rt: ParsedProtoRoute): boolean => {
    if (targetPageKeys === null) return true;
    const rPage = (rt.page ?? rt.component ?? "").trim().toLowerCase();
    if (rPage && targetPageKeys.has(rPage)) return true;
    const rTitle = (rt.title ?? "").trim();
    const rNorm = normalizePageMatchKey(rTitle, true);
    if (
      rNorm &&
      targetNormNames.has(rNorm) &&
      [...targetRawNames].some((dn) => normalizePageMatchKey(dn, true) === rNorm && !hasConflictingPageCodePrefix(rTitle, dn))
    ) {
      return true;
    }
    const rMod = (rt.module ?? "").trim();
    return Boolean(rMod && targetAliases.has(rMod));
  };

  const fixtureRoutes: string[] = [];
  const shellHomeRoutes: string[] = [];
  for (const route of routes) {
    if (route.path === "*") continue;
    if (isFixtureRoute(route, fixtureFiles)) { fixtureRoutes.push(route.path); continue; }
    const title = route.title;
    const shellHome =
      (route.path === "/" && title === "首页" && route.pinned && route.module === null && !expected.page.has("首页")) ||
      (route.pinned && route.page === "home" && (!title || !titleInExpected(title)));
    if (shellHome) { shellHomeRoutes.push(route.path); continue; }
    if (!title || !titleInExpected(title)) {
      const item = makeConflictItem("unregistered_route", `路由“${title || route.path}”未登记在 Design 页面索引中`, {
        entity_type: "page",
        name: title || route.path,
        source: route.source,
        path: route.path,
        extra: { module: route.module, component: route.component },
      });
      if (routeInScope(route)) conflicts.push(item);
      else oosConflicts.push(item);
    }
  }

  if (workflows) {
    for (const [flowKey, rawFlow] of Object.entries(workflows)) {
      if (!isPlainRecord(rawFlow)) continue;
      const { matched, conflicts: objConflicts } = matchWorkflowObject(flowKey, rawFlow, objects, hasCurrent, workflowRel);
      let flowInScope = true;
      const activeTargetModIds = targetModIds;
      if (activeTargetModIds !== null) {
        const flowMod = typeof rawFlow["module"] === "string" ? rawFlow["module"].trim() : "";
        if (matched.length > 0) {
          flowInScope = matched.some((m) => activeTargetModIds.has(String(m["source_file_id"] ?? "")));
        } else if (flowMod) {
          flowInScope = targetAliases.has(flowMod);
        }
      }
      const wfBucket = flowInScope ? conflicts : oosConflicts;
      wfBucket.push(...objConflicts);
      const currentMachines = matched.filter((m) => !m["legacy_state_table"]);
      for (const machine of currentMachines) {
        wfBucket.push(...checkVerbatimStateKeys(flowKey, rawFlow, machine, workflowRel));
        wfBucket.push(...checkVerbatimActionLabels(flowKey, rawFlow, machine, workflowRel));
      }
      const statesRaw = rawFlow["states"] ?? {};
      if (!isPlainRecord(statesRaw)) {
        return makeFatalPayload(`workflow.js 中流程“${flowKey}”的 states 必须是对象`, source);
      }
      const definedStateKeys = new Set(Object.keys(statesRaw));
      for (const [stateKey, spec] of Object.entries(statesRaw)) {
        const rawLabel = isPlainRecord(spec) && typeof spec["label"] === "string" ? spec["label"].trim() : "";
        const stateName = (rawLabel || stateKey).trim();
        if (stateName && !expected.state.has(stateName)) {
          wfBucket.push(
            makeConflictItem("unknown_workflow_state", `workflow.js 状态“${stateName}”不在 Design Index 中`, {
              entity_type: "state", name: stateName, source: workflowRel, extra: { flow: flowKey, state_key: stateKey },
            }),
          );
        }
      }
      const actionsRaw = rawFlow["actions"] ?? [];
      if (!Array.isArray(actionsRaw)) {
        return makeFatalPayload(`workflow.js 中流程“${flowKey}”的 actions 必须是数组`, source);
      }
      wfBucket.push(...checkFlowActionInvalid(flowKey, actionsRaw, workflowRel));
      for (const rawAction of actionsRaw) {
        if (!isPlainRecord(rawAction)) continue;
        const opName = [rawAction["operation"], rawAction["label"], rawAction["key"]]
          .find((v): v is string => typeof v === "string" && v.trim().length > 0)?.trim() ?? "";
        if (opName && !expected.operation.has(opName)) {
          wfBucket.push(
            makeConflictItem("unknown_workflow_operation", `workflow.js 操作“${opName}”不在 Design Index 中`, {
              entity_type: "operation", name: opName, source: workflowRel, extra: { flow: flowKey, action_key: typeof rawAction["key"] === "string" ? rawAction["key"] : null },
            }),
          );
        }
        if (Array.isArray(rawAction["from"])) {
          for (const fk of rawAction["from"]) {
            if (typeof fk === "string" && !definedStateKeys.has(fk)) {
              wfBucket.push(
                makeConflictItem("unknown_workflow_transition_state", `workflow.js 动作“${opName || String(rawAction["key"] ?? "")}”引用了未定义状态键“${fk}”`, {
                  entity_type: "state", name: fk, source: workflowRel, extra: { flow: flowKey, action: opName || rawAction["key"] },
                }),
              );
            }
          }
        }
      }
    }
  }

  source["fixture_routes"] = fixtureRoutes;
  source["shell_home_routes"] = shellHomeRoutes;
  const ok = conflicts.length === 0;
  const payload: ConsistencyPayload = {
    ok,
    source,
    classification: { deterministic_conflicts: conflicts },
    summary: { deterministic_conflicts: conflicts.length },
    exit_reason: ok ? "no_static_conflict" : "deterministic_conflict",
    ...(modOpt !== null && oosConflicts.length > 0
      ? {
          out_of_scope_baseline: {
            module: modOpt.trim(),
            count: oosConflicts.length,
            red_count: oosConflicts.length,
            risk_count: 0,
          },
        }
      : {}),
  };
  return { payload, exitCode: ok ? 0 : 1 };
}
