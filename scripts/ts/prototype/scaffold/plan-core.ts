/**
 * `prototype-scaffold` 项目前置加载与编译计划核心。
 *
 * **修复第 2 批缺陷（`prototype-scaffold.py:1299-1317`）**：
 * 1. 跨模块同名实体状态机不再静默覆写 `workflow_records`（自动按 `<source_file_id>-<entity>` 隔离）；
 * 2. 页面绑定状态机优先按 `core_object` 精确匹配；仅当模块只有 1 台状态机时允许默认回退，
 *    多台状态机且页面未声明 `core_object` 时不再盲绑第一台状态机。
 */

import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import {
  RESERVED_PAGE_KEYS,
  checkDesignGlossary,
  checkManifest,
  compileIndex,
  resolvePageProjection,
  type PageProjection,
} from "../../design/index.ts";
import {
  generatedPageKey,
  isDirPath,
  isFilePath,
  isPlainRecord,
  loadDesignManifest,
  readJsonFile,
  readUtf8Safe,
  splitLines,
  toPosixPath,
} from "../../lib/index.ts";
import {
  buildDetailSpec,
  buildExpressiveMeta,
  buildFormSpec,
  buildLedgerSpec,
  buildPageMeta,
  extractStateNames,
  uniqueFields,
  uniqueOperations,
} from "./specs-core.ts";
import {
  FIXTURE_DATA_SOURCE,
  buildRouteRecords,
  buildWorkflowRecords,
  renderAssemblyConfig,
  renderAssemblyRoles,
  renderAssemblyRoutes,
  renderAssemblyWorkflow,
  renderMetaModule,
  renderPageShell,
  renderSpecModule,
  safeJsIdent,
} from "./templates-core.ts";
import {
  ENGINE_ROUTE_KEYS,
  PROTOTYPE_REL_POSIX,
  SCAFFOLD_MANIFEST_REL_POSIX,
  SCAFFOLD_SCHEMA_VERSION,
  SCAFFOLD_TOOL_VERSION,
  jsLiteral,
  layoutTier,
  makeScaffoldIssue,
  sha256Utf8,
  splitScaffoldRoles,
  standardEngineKind,
  type ScaffoldIssue,
  type ScaffoldPlan,
} from "./types-core.ts";

export interface ScaffoldProjectContext {
  readonly root: string;
  readonly manifest: Record<string, unknown>;
  readonly files: Record<string, unknown>[];
  readonly index: Record<string, unknown>;
  readonly module_entries: Record<string, unknown>[];
  readonly pages: Record<string, unknown>[];
  readonly machines: Record<string, unknown>[];
  readonly all_module_entries: Record<string, unknown>[];
  readonly all_pages: Record<string, unknown>[];
  readonly all_machines: Record<string, unknown>[];
  readonly all_design_page_keys: Set<string>;
  readonly projections: Map<string, PageProjection>;
  readonly selected_page_keys: Set<string>;
  readonly module_filter: string | null;
}

function findActiveTransaction(root: string): string | null {
  const changeRoot = join(root, ".workflow", "runtime", "design-change");
  if (!isDirPath(changeRoot)) return null;
  const walk = (dir: string): string | null => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) {
        const hit = walk(abs);
        if (hit) return hit;
      } else if (entry.isFile() && entry.name === "active.json") {
        return toPosixPath(relative(root, abs));
      }
    }
    return null;
  };
  return walk(changeRoot);
}

/** 精确按 `core_object` 为页面匹配所属模块内状态机，杜绝多机盲绑首机。 */
export function resolveMachineForPage(
  page: Readonly<Record<string, unknown>>,
  projection: PageProjection,
  moduleMachines: readonly Record<string, unknown>[],
  entityKeyMap: ReadonlyMap<string, string>,
): { readonly machine: Record<string, unknown> | null; readonly workflowKey: string | null } {
  const attrs = isPlainRecord(page["attributes"]) ? page["attributes"] : {};
  const coreObject = (projection.core_object || String(attrs["core_object"] ?? "")).trim();
  if (coreObject) {
    const exact = moduleMachines.find((m) => String(m["entity"] ?? "").trim() === coreObject) ?? null;
    if (exact) {
      const entity = String(exact["entity"] ?? "").trim();
      return { machine: exact, workflowKey: entityKeyMap.get(entity) ?? entity };
    }
    return { machine: null, workflowKey: null };
  }
  if (moduleMachines.length === 1 && moduleMachines[0]) {
    const only = moduleMachines[0];
    const entity = String(only["entity"] ?? "").trim();
    return { machine: only, workflowKey: entityKeyMap.get(entity) ?? entity };
  }
  return { machine: null, workflowKey: null };
}

export function loadScaffoldProject(
  root: string,
  moduleFilter: string | null,
): { readonly context: ScaffoldProjectContext | null; readonly errors: ScaffoldIssue[] } {
  const errors: ScaffoldIssue[] = [];
  const active = findActiveTransaction(root);
  if (active) {
    errors.push(
      makeScaffoldIssue(
        "legacy_transaction_detected",
        `检测到遗留 Design 事务文件：${active}。请人工确认 Design 当前状态完整后，清理 .workflow/runtime/design-change/ 目录。`,
      ),
    );
  }
  const proto = join(root, PROTOTYPE_REL_POSIX);
  if (isFilePath(join(proto, "src", "routes.jsx")) && isFilePath(join(proto, "vendor", "runtime.js"))) {
    errors.push(makeScaffoldIssue("legacy_react_prototype_unsupported", "检测到旧 React 原型，脚手架不自动迁移"));
  }
  if (isFilePath(join(proto, "src", "routes.js")) && !isFilePath(join(proto, SCAFFOLD_MANIFEST_REL_POSIX))) {
    errors.push(makeScaffoldIssue("uninitialized_legacy_template", "检测到未初始化的旧原型目录，缺少 scaffold-manifest.json"));
  }

  const manifestRes = loadDesignManifest(root);
  if (!manifestRes.ok) {
    errors.push(makeScaffoldIssue("design_manifest_invalid", manifestRes.message));
    return { context: null, errors };
  }
  const rawManifest = manifestRes.data;
  const manifestObj: Record<string, unknown> = { ...rawManifest.raw };
  const files = rawManifest.files.map((f): Record<string, unknown> => ({ ...f }));
  try {
    for (const problem of checkManifest(root, manifestObj)) {
      errors.push(makeScaffoldIssue("design_set_error", problem));
    }
  } catch (err) {
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    errors.push(makeScaffoldIssue("design_set_error", `设计集校验异常：${detail}`));
  }

  const indexRes = compileIndex(root);
  if (!indexRes.ok) {
    errors.push(makeScaffoldIssue("design_index_invalid", `Design 索引编译异常：${indexRes.message}`));
    return { context: null, errors };
  }
  const index = indexRes.data;
  for (const item of Array.isArray(index["errors"]) ? index["errors"] : []) {
    const msg = isPlainRecord(item) ? String(item["message"] ?? item) : String(item);
    errors.push(makeScaffoldIssue("design_index_error", msg));
  }
  for (const m of Array.isArray(index["state_machines"]) ? index["state_machines"].filter(isPlainRecord) : []) {
    if (m["legacy_state_table"]) {
      errors.push(makeScaffoldIssue("legacy_state_table_unsupported", `状态机“${String(m["entity"] ?? "")}”仍是旧六列表格，请先升级为 8+7 格式`));
    }
  }
  try {
    const glossary = checkDesignGlossary(root);
    for (const gerr of glossary.errors) errors.push(makeScaffoldIssue("design_glossary_error", gerr.message));
  } catch (err) {
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    errors.push(makeScaffoldIssue("design_glossary_error", `术语表校验异常：${detail}`));
  }

  const allModuleEntries = files.filter((e) => e["type"] === "module");
  if (allModuleEntries.length === 0) {
    errors.push(makeScaffoldIssue("no_module_design", "设计集中没有可编译的模块设计"));
  }
  allModuleEntries.sort((a, b) => String(a["id"] ?? "").localeCompare(String(b["id"] ?? "")));
  const allModuleIds = new Set(allModuleEntries.map((e) => String(e["id"] ?? "")));

  const allPages = (Array.isArray(index["pages"]) ? index["pages"].filter(isPlainRecord) : []).filter((p) =>
    allModuleIds.has(String(p["source_file_id"] ?? "")),
  );
  allPages.sort(
    (a, b) =>
      String(a["source_file_id"] ?? "").localeCompare(String(b["source_file_id"] ?? "")) ||
      String(a["name"] ?? "").localeCompare(String(b["name"] ?? "")) ||
      String(a["id"] ?? "").localeCompare(String(b["id"] ?? "")),
  );
  const allMachines = (Array.isArray(index["state_machines"]) ? index["state_machines"].filter(isPlainRecord) : []).filter((m) =>
    allModuleIds.has(String(m["source_file_id"] ?? "")),
  );
  allMachines.sort(
    (a, b) =>
      String(a["source_file_id"] ?? "").localeCompare(String(b["source_file_id"] ?? "")) ||
      String(a["entity"] ?? "").localeCompare(String(b["entity"] ?? "")),
  );

  const projections = new Map<string, PageProjection>();
  const pageKeys = new Map<string, string>();
  const routePaths = new Map<string, string>();
  for (const page of allPages) {
    const moduleId = String(page["source_file_id"] ?? "");
    const proj = resolvePageProjection(page, moduleId);
    projections.set(String(page["id"] ?? ""), proj);
    if (RESERVED_PAGE_KEYS.has(proj.page_key)) {
      errors.push(makeScaffoldIssue("reserved_page_key", `页面“${String(page["name"] ?? "")}”解析为保留键“${proj.page_key}”`, { page: page["name"] }));
    }
    const existingPk = pageKeys.get(proj.page_key);
    if (existingPk !== undefined) {
      errors.push(makeScaffoldIssue("duplicate_page_key", `页面“${String(page["name"] ?? "")}”与“${existingPk}”解析为重复页面键“${proj.page_key}”`, { page: page["name"] }));
    }
    pageKeys.set(proj.page_key, String(page["name"] ?? ""));
    const existingRp = routePaths.get(proj.route_path);
    if (existingRp !== undefined) {
      errors.push(makeScaffoldIssue("duplicate_route_path", `页面“${String(page["name"] ?? "")}”与“${existingRp}”解析为重复路由“${proj.route_path}”`, { page: page["name"] }));
    }
    routePaths.set(proj.route_path, String(page["name"] ?? ""));
  }

  let selectedModuleEntries = allModuleEntries;
  if (moduleFilter) {
    selectedModuleEntries = allModuleEntries.filter(
      (e) => moduleFilter === String(e["module"] ?? "") || moduleFilter === String(e["id"] ?? ""),
    );
    if (selectedModuleEntries.length === 0) {
      errors.push(makeScaffoldIssue("module_not_found", `未找到模块：${moduleFilter}`));
    }
  }
  const selectedModIds = new Set(selectedModuleEntries.map((e) => String(e["id"] ?? "")));
  const selectedPages = allPages.filter((p) => selectedModIds.has(String(p["source_file_id"] ?? "")));
  const selectedMachines = allMachines.filter((m) => selectedModIds.has(String(m["source_file_id"] ?? "")));
  if (selectedPages.length === 0) errors.push(makeScaffoldIssue("no_page_design", "选中的模块没有页面设计"));

  if (errors.length > 0) return { context: null, errors };
  const selectedPageKeys = new Set<string>();
  for (const p of selectedPages) {
    const proj = projections.get(String(p["id"] ?? ""));
    if (proj) selectedPageKeys.add(proj.page_key);
  }
  return {
    errors: [],
    context: {
      root,
      manifest: manifestObj,
      files,
      index,
      module_entries: selectedModuleEntries,
      pages: selectedPages,
      machines: selectedMachines,
      all_module_entries: allModuleEntries,
      all_pages: allPages,
      all_machines: allMachines,
      all_design_page_keys: new Set(pageKeys.keys()),
      projections,
      selected_page_keys: selectedPageKeys,
      module_filter: moduleFilter,
    },
  };
}

export function compileScaffoldPlan(context: ScaffoldProjectContext): ScaffoldPlan {
  const oldManifestRes = readJsonFile(join(context.root, PROTOTYPE_REL_POSIX, SCAFFOLD_MANIFEST_REL_POSIX));
  const oldManifest = oldManifestRes.ok && isPlainRecord(oldManifestRes.data) ? oldManifestRes.data : {};
  const oldKeys = new Set(
    Array.isArray(oldManifest["page_keys"]) ? oldManifest["page_keys"].filter((v): v is string => typeof v === "string") : [],
  );
  const activePageKeys = context.module_filter
    ? new Set([...context.selected_page_keys, ...[...oldKeys].filter((k) => context.all_design_page_keys.has(k))])
    : new Set(context.all_design_page_keys);

  const pages = context.all_pages.filter((p) => {
    const proj = context.projections.get(String(p["id"] ?? ""));
    return proj ? activePageKeys.has(proj.page_key) : false;
  });
  const activeModIds = new Set(pages.map((p) => String(p["source_file_id"] ?? "")));
  const moduleEntries = context.all_module_entries.filter((e) => activeModIds.has(String(e["id"] ?? "")));
  const machines = context.all_machines.filter((m) => activeModIds.has(String(m["source_file_id"] ?? "")));
  const moduleById = new Map(moduleEntries.map((e) => [String(e["id"] ?? ""), e]));

  const pagesByModule = new Map<string, Record<string, unknown>[]>();
  for (const p of pages) {
    const mid = String(p["source_file_id"] ?? "");
    let list = pagesByModule.get(mid);
    if (!list) { list = []; pagesByModule.set(mid, list); }
    list.push(p);
  }
  const machinesByModule = new Map<string, Record<string, unknown>[]>();
  for (const m of machines) {
    const mid = String(m["source_file_id"] ?? "");
    let list = machinesByModule.get(mid);
    if (!list) { list = []; machinesByModule.set(mid, list); }
    list.push(m);
  }

  let generated: Record<string, string> = {};
  const allRoutes: Record<string, unknown>[] = [];
  let pageList: Record<string, unknown>[] = [];
  const pageMetaByKey = new Map<string, Record<string, unknown>>();
  const roles: Array<{ key: string; name: string }> = [];
  const needsSemanticFill: Record<string, unknown>[] = [];
  const workflowRecords: Record<string, Record<string, unknown>> = {};

  for (const [moduleId, modulePages] of pagesByModule) {
    const modEntry = moduleById.get(moduleId) ?? {};
    const moduleName = String(modEntry["module"] ?? moduleId);
    const kindPaths: Record<string, string> = {};
    for (const page of modulePages) {
      const ek = standardEngineKind(page);
      const proj = context.projections.get(String(page["id"] ?? ""));
      if (!ek || !proj) continue;
      const rk = ENGINE_ROUTE_KEYS[ek];
      if (rk && !(rk in kindPaths)) kindPaths[rk] = proj.route_path;
    }
    allRoutes.push(...buildRouteRecords(context.projections, moduleName, modulePages));

    const modMachines = machinesByModule.get(moduleId) ?? [];
    const { records: modWorkflows, entityKeyMap } = buildWorkflowRecords(modMachines, moduleName, workflowRecords);
    Object.assign(workflowRecords, modWorkflows);

    for (const page of modulePages) {
      const proj = context.projections.get(String(page["id"] ?? ""));
      if (!proj) continue;
      const blocks = Array.isArray(page["blocks"]) ? page["blocks"] : [];
      const fields = uniqueFields(blocks);
      const ops = uniqueOperations(blocks);
      const { machine, workflowKey } = resolveMachineForPage(page, proj, modMachines, entityKeyMap);
      const states = extractStateNames(page, machine);
      const attrs = isPlainRecord(page["attributes"]) ? page["attributes"] : {};
      for (const role of splitScaffoldRoles(attrs["roles"])) {
        if (!roles.some((r) => r.key === role)) roles.push({ key: role, name: role });
      }
      const baseMeta = buildPageMeta(page, proj, moduleName, fields, states, workflowKey, kindPaths);
      const ek = standardEngineKind(page);
      const tier = ek ? "standard" : "expressive";
      let meta: Record<string, unknown>;
      let source: string;
      let suffix: string;
      if (ek === "standard_ledger") {
        const res = buildLedgerSpec(fields, ops, states, baseMeta);
        meta = res.meta;
        source = renderSpecModule(res.spec, meta);
        suffix = ".spec.js";
      } else if (ek === "standard_detail") {
        const res = buildDetailSpec(page, fields, ops, states, baseMeta);
        meta = res.meta;
        source = renderSpecModule(res.spec, meta);
        suffix = ".spec.js";
      } else if (ek === "standard_form") {
        const res = buildFormSpec(page, fields, ops, states, baseMeta);
        meta = res.meta;
        source = renderSpecModule(res.spec, meta);
        suffix = ".spec.js";
      } else {
        meta = buildExpressiveMeta(page, proj, moduleName, fields, states, workflowKey, kindPaths);
        source = renderMetaModule(meta);
        suffix = ".meta.js";
      }
      const nsf = Array.isArray(meta["needs_semantic_fill"]) ? meta["needs_semantic_fill"] : [];
      if (nsf.length > 0) {
        needsSemanticFill.push({ page_key: proj.page_key, page: page["name"], items: nsf });
      }
      generated[`src/generated/pages/${proj.page_key}${suffix}`] = source;
      pageMetaByKey.set(proj.page_key, meta);
      pageList.push({
        page_key: proj.page_key,
        name: page["name"],
        module: moduleName,
        kind: ek ?? "expressive",
        layout_tier: tier,
        engine_kind: ek,
        route_path: proj.route_path,
        needs_semantic_fill: nsf,
      });
    }
  }

  if (roles.length === 0) roles.push({ key: "业务用户", name: "业务用户" });
  for (const modMachines of machinesByModule.values()) {
    for (const m of modMachines) {
      for (const tr of Array.isArray(m["transitions"]) ? m["transitions"].filter(isPlainRecord) : []) {
        for (const role of splitScaffoldRoles(tr["operator"])) {
          if (!roles.some((r) => r.key === role)) roles.push({ key: role, name: role });
        }
      }
    }
  }

  generated["src/generated/routes.generated.js"] = `export const generatedRoutes = ${jsLiteral(allRoutes)};\n\nexport default generatedRoutes;\n`;
  const sortedForRegistry = [...pages].sort((a, b) => {
    const ka = context.projections.get(String(a["id"] ?? ""))?.page_key ?? "";
    const kb = context.projections.get(String(b["id"] ?? ""))?.page_key ?? "";
    return ka.localeCompare(kb);
  });
  const imports: string[] = [];
  const registry: string[] = [];
  for (const page of sortedForRegistry) {
    const proj = context.projections.get(String(page["id"] ?? ""));
    if (!proj) continue;
    const ident = safeJsIdent(proj.page_key);
    imports.push(`import * as ${ident} from "../pages/${proj.page_key}.js";`);
    registry.push(`  ${jsLiteral(proj.page_key)}: ${ident}.default || ${ident}`);
  }
  generated["src/generated/pages-registry.generated.js"] =
    `${imports.join("\n")}\n\nexport const generatedPages = {\n${registry.join(",\n")}\n};\n\nexport default generatedPages;\n`;
  generated["src/generated/roles.generated.js"] = `export const generatedRoles = ${jsLiteral(roles)};\n\nexport default generatedRoles;\n`;
  generated["src/generated/workflow.generated.js"] = `export const generatedWorkflows = ${jsLiteral(workflowRecords)};\n\nexport default generatedWorkflows;\n`;

  const mapEntry = context.files.find((f) => f["type"] === "map");
  let projectName = "";
  if (mapEntry && typeof mapEntry["path"] === "string") {
    const mapRes = readUtf8Safe(join(context.root, "output", "design", mapEntry["path"]));
    if (mapRes.ok) {
      const firstLine = splitLines(mapRes.data)[0] ?? "";
      projectName = firstLine.replace(/^#+\s*/, "").replace("设计地图", "").trim();
    }
  }
  if (!projectName) {
    const firstMod = moduleById.values().next().value;
    projectName = `${String(firstMod?.["module"] ?? "业务")}系统`;
  }
  const shortName = projectName.slice(0, 4) || "业务";
  const firstMenuRoute = allRoutes.find((r) => Boolean(r["menu"])) ?? allRoutes[0];
  const homePath = typeof firstMenuRoute?.["path"] === "string" ? firstMenuRoute["path"] : "/";

  const assembly: Record<string, string> = {
    "src/routes.js": renderAssemblyRoutes(),
    "src/role.js": renderAssemblyRoles(),
    "src/workflow.js": renderAssemblyWorkflow(),
    "src/project.config.js": renderAssemblyConfig(projectName, shortName, homePath),
  };

  if (context.module_filter) {
    const filtered: Record<string, string> = {};
    for (const [rel, content] of Object.entries(generated)) {
      const pk = generatedPageKey(rel);
      if (!rel.startsWith("src/generated/pages/") || (pk !== null && context.selected_page_keys.has(pk))) {
        filtered[rel] = content;
      }
    }
    generated = filtered;
    pageList = pageList.filter((item) => context.selected_page_keys.has(String(item["page_key"] ?? "")));
  }

  const custom: Record<string, string> = {};
  for (const page of pages) {
    const proj = context.projections.get(String(page["id"] ?? ""));
    if (!proj || !context.selected_page_keys.has(proj.page_key)) continue;
    custom[`src/pages/${proj.page_key}.js`] = renderPageShell(
      proj.page_key,
      layoutTier(page),
      pageMetaByKey.get(proj.page_key),
    );
  }
  custom["src/fixtures/business-data.js"] = FIXTURE_DATA_SOURCE;

  const generatedHashes: Record<string, string> = {};
  for (const rel of Object.keys(generated).sort()) generatedHashes[rel] = sha256Utf8(generated[rel] ?? "");
  const designFileSha256: Record<string, string> = {};
  for (const f of context.files) {
    if (typeof f["id"] === "string" && typeof f["sha256"] === "string") {
      designFileSha256[f["id"]] = f["sha256"];
    }
  }
  const manifest: Record<string, unknown> = {
    schema_version: SCAFFOLD_SCHEMA_VERSION,
    tool_version: SCAFFOLD_TOOL_VERSION,
    module_ids: [...moduleById.keys()].sort(),
    page_keys: pages
      .map((p) => context.projections.get(String(p["id"] ?? ""))?.page_key ?? "")
      .filter(Boolean)
      .sort(),
    design_file_sha256: designFileSha256,
    generated_files: generatedHashes,
    needs_semantic_fill: needsSemanticFill,
  };
  generated[SCAFFOLD_MANIFEST_REL_POSIX] = `${JSON.stringify(manifest, null, 2)}\n`;
  return { generated, assembly, custom, pages: pageList, roles, project_name: projectName, manifest };
}
