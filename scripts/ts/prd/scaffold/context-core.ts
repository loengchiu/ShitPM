/**
 * prd-scaffold 上下文加载核心：校验设计集清单、编译 Design Index、投影页面与指纹。
 */

import { join } from "node:path";
import {
  DESIGN_ROOT_POSIX,
  RESERVED_PAGE_KEYS,
  checkDesignGlossary,
  checkManifest,
  compileIndex,
  computeEntityFingerprints,
  resolvePageProjection,
  type PageProjection,
} from "../../design/index.ts";
import {
  isFilePath,
  isPlainRecord,
  loadDesignManifest,
  readUtf8Safe,
  splitLines,
} from "../../lib/index.ts";
import {
  activeTransaction,
  makeScaffoldError,
  moduleName,
  type ScaffoldContext,
  type ScaffoldIssue,
} from "./types-core.ts";

function resolveProjectName(
  root: string,
  files: readonly Record<string, unknown>[],
  modules: readonly Record<string, unknown>[],
): string {
  const mapEntry = files.find((entry) => entry["type"] === "map");
  if (mapEntry && typeof mapEntry["path"] === "string") {
    const mapPath = join(root, DESIGN_ROOT_POSIX, mapEntry["path"]);
    if (isFilePath(mapPath)) {
      const readRes = readUtf8Safe(mapPath);
      if (readRes.ok) {
        const firstLine = splitLines(readRes.data)[0] ?? "";
        const name = firstLine.replace(/^#+\s*/, "").replace("设计地图", "").trim();
        if (name) return name;
      }
    }
  }
  if (modules[0]) {
    return `${moduleName(modules[0])}系统`;
  }
  return "业务系统";
}

export function loadScaffoldContext(
  root: string,
  moduleFilter?: string | null,
): { readonly context: ScaffoldContext | null; readonly errors: ScaffoldIssue[] } {
  const errors: ScaffoldIssue[] = [];
  const tx = activeTransaction(root);
  if (tx) {
    errors.push(
      makeScaffoldError(
        "legacy_transaction_detected",
        `检测到遗留 Design 事务文件：${tx}。请人工确认 Design 当前状态完整后，清理 .workflow/runtime/design-change/ 目录。`,
      ),
    );
  }

  const manifestRes = loadDesignManifest(root);
  if (!manifestRes.ok) {
    errors.push(makeScaffoldError("design_manifest_invalid", manifestRes.message));
    return { context: null, errors };
  }
  const rawManifest = manifestRes.data.raw;
  for (const problem of checkManifest(root, rawManifest)) {
    errors.push(makeScaffoldError("design_manifest_invalid", problem));
  }

  const indexRes = compileIndex(root);
  if (!indexRes.ok) {
    errors.push(makeScaffoldError("design_index_unavailable", `Design 索引不可用：${indexRes.message}`));
    return { context: null, errors };
  }
  const index = indexRes.data;
  const idxErrors = Array.isArray(index["errors"]) ? index["errors"] : [];
  if (idxErrors.length > 0) {
    errors.push(
      makeScaffoldError("design_index_error", `Design 索引存在 ${idxErrors.length} 个 error`, {
        details: idxErrors,
      }),
    );
  }
  const glossary = checkDesignGlossary(root);
  if (glossary.errors.length > 0) {
    errors.push(
      makeScaffoldError("design_glossary_error", `Design 术语表存在 ${glossary.errors.length} 个 error`, {
        details: glossary.errors,
      }),
    );
  }

  const rawMachines = Array.isArray(index["state_machines"])
    ? index["state_machines"].filter(isPlainRecord)
    : [];
  const legacyMachines = rawMachines.filter((m) => Boolean(m["legacy_state_table"]));
  if (legacyMachines.length > 0) {
    errors.push(
      makeScaffoldError(
        "legacy_state_table_unsupported",
        `检测到旧 6 列状态机 ${legacyMachines.length} 个，先迁移为当前格式`,
      ),
    );
  }

  const rawFiles = Array.isArray(rawManifest["files"]) ? rawManifest["files"].filter(isPlainRecord) : [];
  const allModules = rawFiles.filter(
    (entry) => entry["type"] === "module" && typeof entry["path"] === "string",
  );
  const allModuleIds = new Set(allModules.map((e) => String(e["id"] ?? "")));
  const rawPages = Array.isArray(index["pages"]) ? index["pages"].filter(isPlainRecord) : [];
  const allPages = rawPages.filter((p) => allModuleIds.has(String(p["source_file_id"] ?? "")));

  let modules = allModules;
  if (moduleFilter) {
    modules = allModules.filter((entry) => {
      const id = String(entry["id"] ?? "");
      const mName = moduleName(entry);
      const rawMod = typeof entry["module"] === "string" ? entry["module"] : "";
      return moduleFilter === id || moduleFilter === mName || moduleFilter === rawMod;
    });
    if (modules.length === 0) {
      errors.push(makeScaffoldError("module_not_found", `未找到模块：${moduleFilter}`));
    }
  }
  if (modules.length === 0) {
    errors.push(makeScaffoldError("design_module_missing", "设计集中没有可编译的业务模块"));
    return { context: null, errors };
  }

  const moduleIds = new Set(modules.map((e) => String(e["id"] ?? "")));
  const pages = allPages.filter((p) => moduleIds.has(String(p["source_file_id"] ?? "")));
  if (pages.length === 0) {
    errors.push(makeScaffoldError("design_page_missing", "目标模块没有任何页面"));
  }

  const projections = new Map<string, PageProjection>();
  const seenKeys = new Map<string, string>();
  const seenRoutes = new Map<string, string>();
  for (const page of pages) {
    const modId = String(page["source_file_id"] ?? "");
    const projection = resolvePageProjection(page, modId);
    const key = projection.page_key;
    const pName = String(page["name"] ?? page["id"] ?? "");
    const prevKeyPage = seenKeys.get(key);
    if (prevKeyPage !== undefined) {
      errors.push(
        makeScaffoldError("duplicate_page_key", `页面键重复：${key}`, {
          pages: [prevKeyPage, pName],
        }),
      );
    }
    seenKeys.set(key, pName);
    if (RESERVED_PAGE_KEYS.has(key)) {
      errors.push(
        makeScaffoldError("reserved_page_key", `页面键命中保留字：${key}`, { page: pName }),
      );
    }
    const routePath = projection.route_path.replace(/\/+/g, "/").replace(/\/+$/, "") || "/";
    const prevRoutePage = seenRoutes.get(routePath);
    if (prevRoutePage !== undefined) {
      errors.push(
        makeScaffoldError("duplicate_route_path", `路由路径重复：${routePath}`, {
          pages: [prevRoutePage, pName],
        }),
      );
    }
    seenRoutes.set(routePath, pName);
    projections.set(String(page["id"] ?? ""), projection);
  }

  if (errors.length > 0) {
    return { context: null, errors };
  }

  const moduleById = new Map<string, Record<string, unknown>>();
  for (const entry of modules) {
    moduleById.set(String(entry["id"] ?? ""), entry);
  }
  const machinesByModule = new Map<string, Record<string, unknown>[]>();
  for (const modId of moduleIds) {
    machinesByModule.set(modId, []);
  }
  for (const machine of rawMachines) {
    const modId = String(machine["source_file_id"] ?? "");
    const list = machinesByModule.get(modId);
    if (list) list.push(machine);
  }

  const fpBundle = computeEntityFingerprints(root, index);
  const rules = Array.isArray(index["rules"]) ? index["rules"].filter(isPlainRecord) : [];
  const designFileSha256: Record<string, string> = {};
  for (const entry of rawFiles) {
    const id = typeof entry["id"] === "string" ? entry["id"] : "";
    const sha = typeof entry["sha256"] === "string" ? entry["sha256"] : "";
    if (id && sha) designFileSha256[id] = sha;
  }

  return {
    context: {
      root,
      files: manifestRes.data.files,
      rawFiles,
      modules,
      allModules,
      allPages,
      moduleById,
      pages,
      projections,
      machinesByModule,
      rules,
      verificationCases: fpBundle.verification_cases,
      fingerprints: fpBundle.fingerprints,
      projectName: resolveProjectName(root, rawFiles, allModules),
      designFileSha256,
    },
    errors: [],
  };
}
