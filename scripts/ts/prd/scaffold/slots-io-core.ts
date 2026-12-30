/**
 * prd-scaffold 三层槽位导出/合并 I/O 执行核心（已拆分并补齐 fail-closed 与路径穿越校验）。
 */

import { readdirSync, rmSync, unlinkSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import {
  DEFAULT_MANIFEST_POSIX,
  DEFAULT_PRD_POSIX,
  DEFAULT_SLOTS_POSIX,
  isDirPath,
  isFilePath,
  isPlainRecord,
  readUtf8Safe,
  resolvePrdTarget,
  scaffoldRuntimePaths,
  sha256Text,
  splitLines,
  toPosixPath,
  writeUtf8,
} from "../../lib/index.ts";
import { buildScaffoldPlan, canonicalEqual, stableJson } from "./plan-core.ts";
import {
  cleanEmptyOptionalBlocks,
  fieldNotesBody,
  fieldNotesConflict,
  insertFieldNotesBlock,
  moduleDesignFingerprint,
  moduleSlotKeys,
  optionalSlotPending,
  pageSlotKeys,
  parseSlotFile,
  renderSlotFile,
  replaceFieldNotesBody,
  safeSlotFilePath,
  slotDirPath,
  slotDocFilePath,
  slotFileUnfilled,
  slotValueOrPlaceholder,
  verifyReadonlyBlocks,
} from "./slots-core.ts";
import {
  DOC_META_SLOT_FILE,
  DOC_SLOT_KEYS,
  MODULE_COMMON_SLOT_FILE,
  OPTIONAL_SLOT_KEYS,
  REQUIRED_MARKER,
  SCAFFOLD_TOOL_VERSION,
  SLOTS_MANIFEST_FILE,
  isOptionalSlotKey,
  makeScaffoldError,
  moduleName,
  nowIsoSeconds,
  pageDisplayName,
  readJsonObject,
  slotPlaceholder,
  type ScaffoldIssue,
  type ScaffoldWarning,
  type SlotContext,
} from "./types-core.ts";

export interface SlotsRunOptions {
  readonly command: "export-slots" | "merge-slots";
  readonly projectRoot: string;
  readonly module: string;
  readonly prdFile?: string | null;
  readonly iteration?: string | null;
  readonly scopeKind?: string | null;
  readonly write: boolean;
  readonly cleanSlots?: boolean;
}

export function buildSlotContext(
  root: string,
  moduleFilter: string,
  prdRel: string = DEFAULT_PRD_POSIX,
  manifestRel: string = DEFAULT_MANIFEST_POSIX,
): { readonly slotCtx: SlotContext | null; readonly errors: ScaffoldIssue[] } {
  const { plan, errors } = buildScaffoldPlan(root, null, moduleFilter, prdRel, manifestRel);
  if (errors.length > 0 || !plan) return { slotCtx: null, errors };
  if (plan.context.modules.length !== 1 || !plan.context.modules[0]) {
    return { slotCtx: null, errors: [makeScaffoldError("module_not_found", `未找到唯一模块：${moduleFilter}`)] };
  }
  const modEntry = plan.context.modules[0];
  const modId = String(modEntry["id"] ?? "");
  const pages = plan.context.pages.filter((p) => String(p["source_file_id"] ?? "") === modId);
  const pageKeys: Record<string, string[]> = {};
  for (const page of pages) {
    const proj = plan.context.projections.get(String(page["id"] ?? ""));
    if (proj) pageKeys[proj.page_key] = pageSlotKeys(proj.page_key);
  }
  return {
    slotCtx: {
      context: plan.context,
      module: modEntry,
      moduleId: modId,
      moduleName: moduleName(modEntry),
      pages,
      blocks: plan.blocks,
      moduleKeys: moduleSlotKeys(plan.context, modEntry),
      pageKeys,
      fingerprint: moduleDesignFingerprint(plan.context, modEntry),
    },
    errors: [],
  };
}

function resolveSlotPaths(
  root: string,
  moduleId: string,
  slotsRel: string,
): { readonly slotDir: string; readonly docPath: string; readonly modulePath: string; readonly manifestPath: string } | { readonly error: ScaffoldIssue } {
  const dirRes = slotDirPath(root, moduleId, slotsRel);
  if (!dirRes.ok) return { error: makeScaffoldError("slot_path_invalid", `槽位目录路径非法：${dirRes.message}`) };
  const docRes = slotDocFilePath(root, slotsRel);
  if (!docRes.ok) return { error: makeScaffoldError("slot_path_invalid", `文档槽位路径非法：${docRes.message}`) };
  const modRes = safeSlotFilePath(root, dirRes.data, MODULE_COMMON_SLOT_FILE, "module_slot_file");
  if (!modRes.ok) return { error: makeScaffoldError("slot_path_invalid", `模块槽位路径非法：${modRes.message}`) };
  const manRes = safeSlotFilePath(root, dirRes.data, SLOTS_MANIFEST_FILE, "slots_manifest_file");
  if (!manRes.ok) return { error: makeScaffoldError("slot_path_invalid", `槽位清单路径非法：${manRes.message}`) };
  return { slotDir: dirRes.data, docPath: docRes.data, modulePath: modRes.data, manifestPath: manRes.data };
}

function writeChecked(filePath: string, content: string, errors: ScaffoldIssue[]): boolean {
  try {
    writeUtf8(filePath, content);
    return true;
  } catch (err) {
    errors.push(makeScaffoldError("slot_write_failed", `槽位文件写入失败（${filePath}）：${err instanceof Error ? err.message : String(err)}`));
    return false;
  }
}

export function exportSlots(
  root: string,
  moduleFilter: string,
  write: boolean,
  prdRel: string = DEFAULT_PRD_POSIX,
  manifestRel: string = DEFAULT_MANIFEST_POSIX,
  slotsRel: string = DEFAULT_SLOTS_POSIX,
): { readonly report: Record<string, unknown>; readonly exitCode: 0 | 1 | 2 } {
  const errors: ScaffoldIssue[] = [];
  const warnings: ScaffoldWarning[] = [];
  const removedStalePages: string[] = [];
  const report: Record<string, unknown> = {
    ok: false, command: "export-slots", project_root: root, prd: join(root, prdRel),
    module: moduleFilter, written: false, files: [], removed_stale_pages: removedStalePages, errors, warnings,
  };
  const { slotCtx, errors: ctxErrors } = buildSlotContext(root, moduleFilter, prdRel, manifestRel);
  if (ctxErrors.length > 0 || !slotCtx) {
    errors.push(...(ctxErrors.length > 0 ? ctxErrors : [makeScaffoldError("slot_context_failed", "槽位前置门禁失败")]));
    return { report, exitCode: 2 };
  }
  const paths = resolveSlotPaths(root, slotCtx.moduleId, slotsRel);
  if ("error" in paths) {
    errors.push(paths.error);
    return { report, exitCode: 2 };
  }
  const { slotDir, docPath, modulePath, manifestPath } = paths;

  const existingDocRes = parseSlotFile(docPath);
  if (!existingDocRes.ok) {
    errors.push(makeScaffoldError("slot_file_unreadable", `文档槽位不可读：${existingDocRes.message}`));
    return { report, exitCode: 2 };
  }
  const existingModRes = parseSlotFile(modulePath);
  if (!existingModRes.ok) {
    errors.push(makeScaffoldError("slot_file_unreadable", `模块槽位不可读：${existingModRes.message}`));
    return { report, exitCode: 2 };
  }
  const docText = renderSlotFile("文档级槽位", "scope=doc", DOC_SLOT_KEYS.map((k) => [k, slotValueOrPlaceholder(existingDocRes.data, k)]));
  const moduleText = renderSlotFile(
    `模块级槽位：${slotCtx.moduleName}`,
    `scope=module module_id=${slotCtx.moduleId}`,
    slotCtx.moduleKeys.map((k) => [k, slotValueOrPlaceholder(existingModRes.data, k)]),
  );
  const pageTexts: Record<string, string> = {};
  const pageFilePaths: Record<string, string> = {};
  const pageNames: Record<string, string> = {};
  for (const page of slotCtx.pages) {
    const proj = slotCtx.context.projections.get(String(page["id"] ?? ""));
    if (!proj) continue;
    const pk = proj.page_key;
    const pFileRes = safeSlotFilePath(root, slotDir, `${pk}.md`, "page_key");
    if (!pFileRes.ok) {
      errors.push(makeScaffoldError("slot_path_invalid", `页面槽位路径非法：${pFileRes.message}`));
      return { report, exitCode: 2 };
    }
    pageFilePaths[pk] = pFileRes.data;
    const pn = pageDisplayName(slotCtx.context, page) || pk;
    pageNames[pk] = pn;
    const existingPageRes = parseSlotFile(pFileRes.data);
    if (!existingPageRes.ok) {
      errors.push(makeScaffoldError("slot_file_unreadable", `页面槽位不可读：${existingPageRes.message}`));
      return { report, exitCode: 2 };
    }
    pageTexts[pk] = renderSlotFile(
      `页面级槽位：${pn}`,
      `scope=page page_key=${pk} module_id=${slotCtx.moduleId}`,
      (slotCtx.pageKeys[pk] ?? []).map((k) => [k, slotValueOrPlaceholder(existingPageRes.data, k)]),
    );
  }
  const optionalKeys = Object.keys(pageNames)
    .flatMap((pk) => OPTIONAL_SLOT_KEYS.map((name) => `page:${pk}:${name}`))
    .sort();
  const readonlyBlocks: Record<string, unknown> = {};
  for (const [blockId, body] of Object.entries(slotCtx.blocks)) {
    readonlyBlocks[blockId] = {
      scope: blockId.startsWith("page:") ? "page" : blockId.startsWith("doc:states:") ? "module" : "doc",
      page_key: blockId.startsWith("page:") ? (blockId.split(":", 3)[1] ?? null) : null,
      sha256: sha256Text(body),
    };
  }
  const manifest: Record<string, unknown> = {
    schema_version: "shitpm-prd-slots/v1",
    tool_version: SCAFFOLD_TOOL_VERSION,
    module: { id: slotCtx.moduleId, name: slotCtx.moduleName },
    source_design_sha256: slotCtx.fingerprint,
    doc_meta_slot_rel: `../${DOC_META_SLOT_FILE}`,
    module_slot_file: MODULE_COMMON_SLOT_FILE,
    pages: Object.keys(pageNames).sort().map((pk) => ({ page_key: pk, page_name: pageNames[pk], slot_file: `${pk}.md` })),
    readonly_blocks: readonlyBlocks,
    optional_keys: optionalKeys,
  };
  const prevRes = readJsonObject(manifestPath);
  if (!prevRes.ok) {
    errors.push(makeScaffoldError("slots_manifest_corrupt", `槽位清单损坏或不可读：${prevRes.message}`));
    return { report, exitCode: 2 };
  }
  const planned = [docPath, modulePath, ...Object.values(pageFilePaths), manifestPath];
  report["files"] = planned.map((p) => toPosixPath(relative(root, p)));
  if (!write) {
    report["ok"] = true;
    return { report, exitCode: 0 };
  }
  if (!isFilePath(docPath)) {
    if (!writeChecked(docPath, docText, errors)) return { report, exitCode: 2 };
  } else {
    warnings.push({ code: "doc_meta_slots_preserved", message: "文档级槽位文件已存在，保留现有填写内容不覆盖" });
  }
  if (!writeChecked(modulePath, moduleText, errors)) return { report, exitCode: 2 };
  const activePageKeys = new Set(Object.keys(pageTexts));
  if (isDirPath(slotDir)) {
    for (const name of readdirSync(slotDir).sort()) {
      if (!name.endsWith(".md") || name === MODULE_COMMON_SLOT_FILE) continue;
      if (!activePageKeys.has(basename(name, ".md"))) {
        const rmRes = safeSlotFilePath(root, slotDir, name, "stale_slot_file");
        if (!rmRes.ok) {
          errors.push(makeScaffoldError("slot_path_invalid", `过期槽位路径非法：${rmRes.message}`));
          return { report, exitCode: 2 };
        }
        unlinkSync(rmRes.data);
        removedStalePages.push(name);
      }
    }
  }
  for (const [pk, text] of Object.entries(pageTexts)) {
    const dest = pageFilePaths[pk];
    if (!dest || !writeChecked(dest, text, errors)) return { report, exitCode: 2 };
  }
  const previous = prevRes.data;
  if (previous) {
    for (const field of ["merged", "merged_at", "merged_keys"] as const) {
      if (field in previous) manifest[field] = previous[field];
    }
    const prevMerged = new Set(Array.isArray(previous["merged_keys"]) ? previous["merged_keys"].filter((x): x is string => typeof x === "string") : []);
    const currentRequired = new Set<string>([...Object.values(slotCtx.pageKeys).flat(), ...slotCtx.moduleKeys, ...DOC_SLOT_KEYS]);
    const prdPath = join(root, prdRel);
    let prdContent = "";
    if (isFilePath(prdPath)) {
      const prdRes = readUtf8Safe(prdPath);
      if (!prdRes.ok) {
        errors.push(makeScaffoldError("prd_unreadable", `PRD 不可读：${prdRes.message}`));
        return { report, exitCode: 2 };
      }
      prdContent = prdRes.data;
    }
    const prevPageKeys = new Set(Array.isArray(previous["pages"]) ? previous["pages"].filter(isPlainRecord).map((it) => String(it["page_key"] ?? "")) : []);
    const hasNew = Object.keys(slotCtx.pageKeys).some((pk) => !prevPageKeys.has(pk)) ||
      [...currentRequired].some((key) => !isOptionalSlotKey(key) && !prevMerged.has(key) && prdContent.includes(slotPlaceholder(key)));
    if (hasNew) manifest["merged"] = false;
  }
  if (!writeChecked(manifestPath, stableJson(manifest), errors)) return { report, exitCode: 2 };
  report["written"] = true;
  report["ok"] = true;
  return { report, exitCode: 0 };
}

export function mergeSlots(
  root: string,
  moduleFilter: string,
  write: boolean,
  cleanSlots: boolean,
  prdRel: string = DEFAULT_PRD_POSIX,
  manifestRel: string = DEFAULT_MANIFEST_POSIX,
  slotsRel: string = DEFAULT_SLOTS_POSIX,
): { readonly report: Record<string, unknown>; readonly exitCode: 0 | 1 | 2 } {
  const errors: ScaffoldIssue[] = [];
  const warnings: ScaffoldWarning[] = [];
  let replacedKeys: string[] = [];
  let skippedKeys: string[] = [];
  const report: Record<string, unknown> = {
    ok: false, command: "merge-slots", project_root: root, prd: join(root, prdRel),
    module: moduleFilter, written: false, slots_cleaned: false,
    replaced_keys: replacedKeys, skipped_keys: skippedKeys, errors, warnings,
  };
  const { slotCtx, errors: ctxErrors } = buildSlotContext(root, moduleFilter, prdRel, manifestRel);
  if (ctxErrors.length > 0 || !slotCtx) {
    errors.push(...(ctxErrors.length > 0 ? ctxErrors : [makeScaffoldError("slot_context_failed", "槽位前置门禁失败")]));
    return { report, exitCode: 2 };
  }
  const paths = resolveSlotPaths(root, slotCtx.moduleId, slotsRel);
  if ("error" in paths) {
    errors.push(paths.error);
    return { report, exitCode: 2 };
  }
  const { slotDir, docPath, modulePath, manifestPath } = paths;

  const manifestRes = readJsonObject(manifestPath);
  if (!manifestRes.ok) {
    errors.push(makeScaffoldError("slots_manifest_corrupt", `槽位清单损坏或不可读：${manifestRes.message}`));
    return { report, exitCode: 2 };
  }
  const manifest = manifestRes.data;
  if (!manifest) {
    errors.push(makeScaffoldError("slots_manifest_missing", `槽位清单不存在：${manifestPath}`));
    return { report, exitCode: 2 };
  }
  const prdPath = join(root, prdRel);
  if (!isFilePath(prdPath)) {
    errors.push(makeScaffoldError("prd_missing", `PRD 不存在：${prdPath}`));
    return { report, exitCode: 2 };
  }
  const prdRead = readUtf8Safe(prdPath);
  if (!prdRead.ok) {
    errors.push(makeScaffoldError("prd_unreadable", `PRD 不可读：${prdRead.message}`));
    return { report, exitCode: 2 };
  }
  let prdContent = prdRead.data;
  const originalPrd = prdContent;
  if (String(manifest["source_design_sha256"] ?? "") !== slotCtx.fingerprint) {
    errors.push(makeScaffoldError("design_fingerprint_drift", "当前 Design 指纹与 slots-manifest.json 不一致，请重新 export-slots"));
    return { report, exitCode: 1 };
  }
  const recordedBlocks = isPlainRecord(manifest["readonly_blocks"]) ? manifest["readonly_blocks"] : {};
  const recordedHashes: Record<string, string> = {};
  for (const [bid, info] of Object.entries(recordedBlocks)) {
    recordedHashes[bid] = isPlainRecord(info) ? String(info["sha256"] ?? "") : "";
  }
  const expectedHashes: Record<string, string> = {};
  for (const [bid, body] of Object.entries(slotCtx.blocks)) expectedHashes[bid] = sha256Text(body);
  if (!canonicalEqual(recordedHashes, expectedHashes)) {
    errors.push(makeScaffoldError("readonly_block_tampered", "slots-manifest.json 的只读块哈希与当前 Design 投影不一致"));
  }
  errors.push(...verifyReadonlyBlocks(prdContent, recordedBlocks));
  if (errors.length > 0) return { report, exitCode: 1 };

  const optionalKeys = new Set<string>(Array.isArray(manifest["optional_keys"]) ? manifest["optional_keys"].filter((x): x is string => typeof x === "string") : []);
  for (const keys of Object.values(slotCtx.pageKeys)) {
    for (const key of keys) if (isOptionalSlotKey(key)) optionalKeys.add(key);
  }
  const requiredKeys = [...DOC_SLOT_KEYS, ...slotCtx.moduleKeys, ...Object.values(slotCtx.pageKeys).flat()];
  const remainingRequired = requiredKeys.filter((key) => !optionalKeys.has(key) && prdContent.includes(slotPlaceholder(key)));
  const pendingRes = optionalSlotPending(root, slotDir, slotCtx.pageKeys, prdContent);
  if (!pendingRes.ok) {
    errors.push(makeScaffoldError("slot_file_unreadable", `检查可选槽位失败：${pendingRes.message}`));
    return { report, exitCode: 2 };
  }
  if (remainingRequired.length === 0 && manifest["merged"] === true && !pendingRes.data) {
    const prevMerged = Array.isArray(manifest["merged_keys"]) ? manifest["merged_keys"].filter((x): x is string => typeof x === "string") : [];
    if (cleanSlots && isDirPath(slotDir)) {
      rmSync(slotDir, { recursive: true, force: true });
      report["slots_cleaned"] = true;
    }
    report["ok"] = true;
    report["written"] = false;
    report["replaced_keys"] = [];
    report["skipped_keys"] = prevMerged;
    warnings.push({ code: "already_merged", message: cleanSlots ? "全部槽位已合并；按 --clean-slots 优先清理槽位目录" : "全部槽位已合并；未传 --clean-slots，PRD 保持不变" });
    return { report, exitCode: 0 };
  }

  const values: Record<string, string> = {};
  if (prdContent.includes(`${REQUIRED_MARKER}doc:`)) {
    const docSlotsRes = parseSlotFile(docPath);
    if (!docSlotsRes.ok) {
      errors.push(makeScaffoldError("slot_file_unreadable", `文档槽位不可读：${docSlotsRes.message}`));
      return { report, exitCode: 2 };
    }
    errors.push(...slotFileUnfilled(docPath, DOC_SLOT_KEYS, docSlotsRes.data));
    if (docSlotsRes.data) for (const k of DOC_SLOT_KEYS) values[k] = docSlotsRes.data[k] ?? "";
  }
  const modSlotsRes = parseSlotFile(modulePath);
  if (!modSlotsRes.ok) {
    errors.push(makeScaffoldError("slot_file_unreadable", `模块槽位不可读：${modSlotsRes.message}`));
    return { report, exitCode: 2 };
  }
  errors.push(...slotFileUnfilled(modulePath, slotCtx.moduleKeys, modSlotsRes.data));
  if (modSlotsRes.data) for (const k of slotCtx.moduleKeys) values[k] = modSlotsRes.data[k] ?? "";
  for (const [pk, keys] of Object.entries(slotCtx.pageKeys)) {
    const pFileRes = safeSlotFilePath(root, slotDir, `${pk}.md`, "page_key");
    if (!pFileRes.ok) {
      errors.push(makeScaffoldError("slot_path_invalid", `页面槽位路径非法：${pFileRes.message}`));
      return { report, exitCode: 2 };
    }
    const pageSlotsRes = parseSlotFile(pFileRes.data);
    if (!pageSlotsRes.ok) {
      errors.push(makeScaffoldError("slot_file_unreadable", `页面槽位不可读：${pageSlotsRes.message}`));
      return { report, exitCode: 2 };
    }
    errors.push(...slotFileUnfilled(pFileRes.data, keys, pageSlotsRes.data, { optionalKeys }));
    if (pageSlotsRes.data) for (const k of keys) values[k] = pageSlotsRes.data[k] ?? "";
  }
  if (errors.length > 0) return { report, exitCode: 1 };

  for (const [key, value] of Object.entries(values)) {
    const token = slotPlaceholder(key);
    if (optionalKeys.has(key) && (!value.trim() || value.includes(REQUIRED_MARKER))) continue;
    if (isOptionalSlotKey(key) && value.trim()) {
      const conflict = fieldNotesConflict(prdContent, key, value);
      if (conflict === "conflict") {
        warnings.push({ code: "optional_slot_conflict", key, message: "槽位与 PRD 已有不同人工正文冲突，保留 PRD 正文" });
        skippedKeys.push(key);
        continue;
      }
      const body = fieldNotesBody(value);
      prdContent = conflict === "missing" ? insertFieldNotesBlock(prdContent, key, body) : replaceFieldNotesBody(prdContent, key, body);
      replacedKeys.push(key);
      continue;
    }
    if (!prdContent.includes(token)) { skippedKeys.push(key); continue; }
    let cleaned = value.trim();
    const inline = !splitLines(prdContent).some((line) => line.trim() === token);
    if (inline && cleaned.includes("\n")) cleaned = cleaned.replace(/\s*\n\s*/g, " ");
    prdContent = prdContent.replaceAll(token, cleaned);
    replacedKeys.push(key);
  }
  const remaining = Object.keys(values).filter((key) => prdContent.includes(slotPlaceholder(key)));
  if (remaining.length > 0) {
    errors.push(makeScaffoldError("slot_merge_incomplete", `合并后仍有 ${remaining.length} 个槽位占位未回填`, { keys: remaining }));
    report["replaced_keys"] = [];
    return { report, exitCode: 1 };
  }
  skippedKeys = [...new Set(skippedKeys)].sort();
  replacedKeys = [...new Set(replacedKeys)].sort();
  report["skipped_keys"] = skippedKeys;
  report["replaced_keys"] = replacedKeys;
  if (!write) {
    report["ok"] = true;
    return { report, exitCode: 0 };
  }
  prdContent = cleanEmptyOptionalBlocks(prdContent, values, optionalKeys, warnings);
  if (prdContent !== originalPrd && !writeChecked(prdPath, prdContent, errors)) return { report, exitCode: 2 };
  report["written"] = true;
  if (cleanSlots && isDirPath(slotDir)) {
    rmSync(slotDir, { recursive: true, force: true });
    report["slots_cleaned"] = true;
  } else if (isFilePath(manifestPath)) {
    const prevKeys = Array.isArray(manifest["merged_keys"]) ? manifest["merged_keys"].filter((x): x is string => typeof x === "string") : [];
    const nextManifest = { ...manifest, merged: true, merged_at: nowIsoSeconds(), merged_keys: [...new Set([...replacedKeys, ...prevKeys])].sort() };
    if (!writeChecked(manifestPath, stableJson(nextManifest), errors)) return { report, exitCode: 2 };
  }
  report["ok"] = true;
  return { report, exitCode: 0 };
}

export function runPrdSlots(options: SlotsRunOptions): {
  readonly report: Record<string, unknown>;
  readonly exitCode: 0 | 1 | 2;
} {
  const root = resolve(options.projectRoot);
  if (!isDirPath(root)) {
    return { report: { ok: false, command: options.command, errors: [makeScaffoldError("project_root_missing", `项目根目录不存在：${root}`)] }, exitCode: 2 };
  }
  const resolved = resolvePrdTarget(root, { prdFile: options.prdFile, module: options.module, iteration: options.iteration, scopeKind: options.scopeKind });
  if (!resolved.ok) {
    return { report: { ok: false, command: options.command, errors: [makeScaffoldError("prd_target_invalid", resolved.error)] }, exitCode: 2 };
  }
  const { manifestRel, slotsRel } = scaffoldRuntimePaths(resolved.prdRel);
  return options.command === "export-slots"
    ? exportSlots(root, options.module, options.write, resolved.prdRel, manifestRel, slotsRel)
    : mergeSlots(root, options.module, options.write, Boolean(options.cleanSlots), resolved.prdRel, manifestRel, slotsRel);
}
