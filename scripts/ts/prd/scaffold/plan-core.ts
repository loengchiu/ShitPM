/**
 * prd-scaffold 计划构建与顶层运行核心（已拆分槽位 I/O 至 slots-io-core.ts）。
 */

import { join, resolve } from "node:path";
import {
  DEFAULT_MANIFEST_POSIX,
  DEFAULT_PRD_POSIX,
  isDirPath,
  isFilePath,
  isPlainRecord,
  readUtf8Safe,
  resolvePrdTarget,
  scaffoldRuntimePaths,
  writeUtf8,
} from "../../lib/index.ts";
import { loadScaffoldContext } from "./context-core.ts";
import { cleanupStaleBlocks, extractDocDate, mergeExisting } from "./merge-core.ts";
import { docMeta } from "./render-core.ts";
import { blocksForContext, initialDocument } from "./render-sections-core.ts";
import {
  SCAFFOLD_SCHEMA_VERSION,
  SCAFFOLD_TOOL_VERSION,
  makeScaffoldError,
  readJsonObject,
  sha25612,
  todayIsoDate,
  type ScaffoldIssue,
  type ScaffoldPlan,
  type ScaffoldWarning,
} from "./types-core.ts";

export interface PrdScaffoldRunOptions {
  readonly projectRoot: string;
  readonly mode: "check" | "dry-run" | "write";
  readonly module?: string | null;
  readonly prdFile?: string | null;
  readonly iteration?: string | null;
  readonly scopeKind?: string | null;
  readonly date?: string | null;
}

export function stableJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** 键序无关的深比较（避免 Python sort_keys 与 TS 插入序差异导致假漂移）。 */
export function canonicalEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, idx) => canonicalEqual(item, b[idx]));
  }
  if (!isPlainRecord(a) || !isPlainRecord(b)) return false;
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    const ka = keysA[i] ?? "";
    const kb = keysB[i] ?? "";
    if (ka !== kb || !canonicalEqual(a[ka], b[kb])) return false;
  }
  return true;
}

export function buildScaffoldPlan(
  root: string,
  dateArg: string | null | undefined,
  moduleFilter: string | null | undefined,
  prdRel: string = DEFAULT_PRD_POSIX,
  manifestRel: string = DEFAULT_MANIFEST_POSIX,
): { readonly plan: ScaffoldPlan | null; readonly errors: ScaffoldIssue[] } {
  const { context, errors } = loadScaffoldContext(root, moduleFilter);
  if (errors.length > 0 || !context) {
    return { plan: null, errors };
  }
  const manifestPath = join(root, manifestRel);
  const oldManifestRes = readJsonObject(manifestPath);
  if (!oldManifestRes.ok) {
    return {
      plan: null,
      errors: [
        makeScaffoldError(
          "manifest_corrupt",
          `PRD 脚手架 manifest 损坏或不可读（fail-closed）：${oldManifestRes.message}`,
        ),
      ],
    };
  }
  const oldManifest = oldManifestRes.data ?? {};
  const warnings: ScaffoldWarning[] = [];
  const blocks = blocksForContext(context, warnings);
  const oldBlocks = isPlainRecord(oldManifest["blocks"]) ? oldManifest["blocks"] : {};
  if (moduleFilter && Object.keys(oldManifest).length > 0) {
    const activeIds = new Set(context.modules.map((e) => String(e["id"] ?? "")));
    const allIds = new Set(context.allModules.map((e) => String(e["id"] ?? "")));
    for (const info of Object.values(oldBlocks)) {
      if (isPlainRecord(info)) {
        const mid = String(info["module_id"] ?? "");
        if (allIds.has(mid)) activeIds.add(mid);
      }
    }
    blocks["doc:meta"] = docMeta(context, activeIds);
  }
  const prdPath = join(root, prdRel);
  let oldContent = "";
  if (isFilePath(prdPath)) {
    const oldContentRes = readUtf8Safe(prdPath);
    if (!oldContentRes.ok) {
      return {
        plan: null,
        errors: [
          makeScaffoldError("prd_unreadable", `PRD 文件不可读（fail-closed）：${oldContentRes.message}`),
        ],
      };
    }
    oldContent = oldContentRes.data;
  }
  const fallbackDate = dateArg || todayIsoDate();
  let docDate = typeof oldManifest["doc_date"] === "string" ? oldManifest["doc_date"].trim() : "";
  if (!docDate && oldContent) docDate = extractDocDate(oldContent, fallbackDate);
  docDate = docDate || fallbackDate;

  let content: string;
  let changed: string[];
  if (oldContent) {
    const merged = mergeExisting(context, oldContent, blocks, warnings);
    content = merged.content;
    changed = [...merged.changed];
  } else {
    content = initialDocument(context, docDate, blocks, warnings);
    changed = Object.keys(blocks).sort();
  }
  if (oldContent) {
    const cleaned = cleanupStaleBlocks(content, context, oldBlocks, blocks, moduleFilter);
    content = cleaned.content;
    changed.push(...cleaned.changed);
    if (cleaned.errors.length > 0) {
      return { plan: null, errors: cleaned.errors };
    }
  }

  let manifestBlocks: Record<string, unknown> = {};
  for (const [blockId, body] of Object.entries(blocks)) {
    let scope = "doc";
    let pageKey: string | null = null;
    let moduleId: string | null = null;
    if (blockId.startsWith("page:")) {
      scope = "page";
      pageKey = blockId.split(":", 3)[1] ?? null;
      const owner = context.pages.find((p) => {
        const proj = context.projections.get(String(p["id"] ?? ""));
        return proj && blockId.includes(`page:${proj.page_key}:`);
      });
      moduleId = owner ? String(owner["source_file_id"] ?? "") : "";
    } else if (blockId.startsWith("doc:states:") || blockId.startsWith("doc:rules:")) {
      scope = "module";
      moduleId = blockId.split(":", 3)[2] ?? null;
    }
    manifestBlocks[blockId] = {
      scope,
      page_key: pageKey,
      module_id: moduleId,
      sha256_12: sha25612(body),
    };
  }
  if (moduleFilter) {
    const mergedBlocks: Record<string, unknown> = { ...oldBlocks };
    const modIds = new Set(context.modules.map((e) => String(e["id"] ?? "")));
    for (const blockId of Object.keys(mergedBlocks)) {
      const info = mergedBlocks[blockId];
      let modId = isPlainRecord(info) ? String(info["module_id"] ?? "") : "";
      if (blockId.startsWith("doc:states:") || blockId.startsWith("doc:rules:")) {
        modId = blockId.split(":", 3)[2] ?? "";
      }
      if (modIds.has(modId) && !(blockId in blocks)) {
        delete mergedBlocks[blockId];
      }
    }
    Object.assign(mergedBlocks, manifestBlocks);
    manifestBlocks = mergedBlocks;
  }

  const manifest: Record<string, unknown> = {
    schema_version: SCAFFOLD_SCHEMA_VERSION,
    tool_version: SCAFFOLD_TOOL_VERSION,
    doc_date: docDate,
    design_file_sha256: context.designFileSha256,
    blocks: manifestBlocks,
  };
  if (Object.keys(oldManifest).length === 0) {
    changed.push("manifest:missing");
  } else {
    if (String(oldManifest["doc_date"] ?? "") !== docDate) changed.push("manifest:doc_date");
    if (!canonicalEqual(oldManifest["design_file_sha256"], manifest["design_file_sha256"])) {
      changed.push("manifest:design_file_sha256");
    }
    if (!canonicalEqual(oldManifest["blocks"], manifestBlocks)) changed.push("manifest:blocks");
  }
  return {
    plan: {
      context,
      blocks,
      content,
      changed: [...new Set(changed)].sort(),
      warnings,
      manifest,
      prdPath,
      manifestPath,
      initialized: isFilePath(prdPath),
    },
    errors: [],
  };
}

export function runPrdScaffold(options: PrdScaffoldRunOptions): {
  readonly report: Record<string, unknown>;
  readonly exitCode: 0 | 1 | 2;
} {
  const root = resolve(options.projectRoot);
  const errors: ScaffoldIssue[] = [];
  const warnings: ScaffoldWarning[] = [];
  const report: Record<string, unknown> = {
    ok: false,
    command: options.mode,
    project_root: root,
    prd: join(root, DEFAULT_PRD_POSIX),
    manifest: join(root, DEFAULT_MANIFEST_POSIX),
    errors,
    warnings,
  };
  if (!isDirPath(root)) {
    errors.push(makeScaffoldError("project_root_missing", `项目根目录不存在：${root}`));
    return { report, exitCode: 2 };
  }
  if (options.date && !/^\d{4}-\d{2}-\d{2}$/.test(options.date)) {
    errors.push(makeScaffoldError("invalid_date", `--date 必须是 YYYY-MM-DD：${options.date}`));
    return { report, exitCode: 2 };
  }
  if (options.date) {
    const parsedDate = new Date(`${options.date}T00:00:00Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== options.date) {
      errors.push(makeScaffoldError("invalid_date", `--date 必须是 YYYY-MM-DD：${options.date}`));
      return { report, exitCode: 2 };
    }
  }
  const resolved = resolvePrdTarget(root, {
    prdFile: options.prdFile,
    module: options.module,
    iteration: options.iteration,
    scopeKind: options.scopeKind,
  });
  if (!resolved.ok) {
    errors.push(makeScaffoldError("prd_target_invalid", resolved.error));
    return { report, exitCode: 2 };
  }
  const { manifestRel } = scaffoldRuntimePaths(resolved.prdRel);
  report["prd"] = join(root, resolved.prdRel);
  report["manifest"] = join(root, manifestRel);
  report["scope_kind"] = resolved.scopeKind;
  if (resolved.isSplit && !options.module) {
    errors.push(
      makeScaffoldError(
        "module_required_for_split_prd",
        `非默认拆分 PRD（${resolved.prdRel}）必须显式传入 --module`,
      ),
    );
    return { report, exitCode: 2 };
  }
  const { plan, errors: planErrors } = buildScaffoldPlan(
    root,
    options.date,
    options.module,
    resolved.prdRel,
    manifestRel,
  );
  if (planErrors.length > 0 || !plan) {
    errors.push(...(planErrors.length > 0 ? planErrors : [makeScaffoldError("prd_scaffold_preflight_failed", "前置门禁失败")]));
    return { report, exitCode: 2 };
  }
  report["doc_date"] = plan.manifest["doc_date"];
  report["blocks"] = Object.keys(plan.blocks).length;
  report["changed"] = plan.changed;
  warnings.push(...plan.warnings);
  report["initialized"] = plan.initialized;
  report["would_initialize"] = !plan.initialized;

  if (options.mode === "dry-run") {
    report["ok"] = true;
    return { report, exitCode: 0 };
  }
  if (options.mode === "check") {
    if (plan.changed.length > 0) {
      errors.push(
        makeScaffoldError(
          "prd_scaffold_drift",
          `PRD 或 manifest 有 ${plan.changed.length} 处与 Design 投影不一致`,
          { changed: plan.changed },
        ),
      );
    }
    report["ok"] = errors.length === 0;
    return { report, exitCode: errors.length === 0 ? 0 : 1 };
  }
  try {
    writeUtf8(plan.prdPath, plan.content);
    writeUtf8(plan.manifestPath, stableJson(plan.manifest));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    errors.push(makeScaffoldError("prd_scaffold_write_failed", `PRD 写入失败：${msg}`));
    return { report, exitCode: 2 };
  }
  report["written"] = [resolved.prdRel, manifestRel];
  report["ok"] = true;
  return { report, exitCode: 0 };
}
