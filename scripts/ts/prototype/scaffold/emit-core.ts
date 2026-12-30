/**
 * `prototype-scaffold` 模板初始化、清单对账、只读检查/写入编排核心。
 */

import { copyFileSync, existsSync, mkdirSync, readdirSync, rmdirSync, symlinkSync, unlinkSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import {
  generatedPageBundlesFor,
  generatedPageKey,
  isDirPath,
  isFilePath,
  isPlainRecord,
  readJsonFile,
  readUtf8Safe,
  toPosixPath,
  writeUtf8,
} from "../../lib/index.ts";
import { compileScaffoldPlan, loadScaffoldProject, type ScaffoldProjectContext } from "./plan-core.ts";
import {
  CORE_TEMPLATE_FILES,
  PROTOTYPE_REL_POSIX,
  SCAFFOLD_MANIFEST_REL_POSIX,
  isExcludedTemplateFile,
  makeScaffoldIssue,
  sha256Utf8,
  type ScaffoldIssue,
  type ScaffoldPlan,
} from "./types-core.ts";

export interface RunPrototypeScaffoldOptions {
  readonly projectRoot: string;
  readonly mode: "check" | "dry-run" | "write";
  readonly templateDir: string;
  readonly module?: string | null;
  readonly reportPath?: string | null;
  readonly linkVendorTone?: boolean;
}

function listFilesRelative(baseDir: string): string[] {
  if (!isDirPath(baseDir)) return [];
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) out.push(toPosixPath(relative(baseDir, abs)));
    }
  };
  walk(baseDir);
  return out;
}

export function listTemplateFiles(templateDir: string): string[] {
  return listFilesRelative(templateDir).filter((rel) => !isExcludedTemplateFile(rel)).sort();
}

function pageImportsGeneratedFile(prototypeDir: string, key: string, rel: string): boolean {
  const pagePath = join(prototypeDir, "src", "pages", `${key}.js`);
  const target = join(prototypeDir, rel);
  if (!isFilePath(pagePath) || !isFilePath(target)) return false;
  const readRes = readUtf8Safe(pagePath);
  if (!readRes.ok) return false;
  const resolvedTarget = resolve(target);
  return generatedPageBundlesFor(join(prototypeDir, "src"), pagePath, readRes.data).some(
    (entry) => resolve(entry.path) === resolvedTarget,
  );
}

function diskGeneratedHash(prototypeDir: string, rel: string, fallback: string): string {
  const target = join(prototypeDir, rel);
  if (!isFilePath(target)) return fallback;
  const readRes = readUtf8Safe(target);
  return readRes.ok ? sha256Utf8(readRes.data) : fallback;
}

function linkVendorTone(sourceDir: string, targetDir: string): boolean {
  if (!isDirPath(sourceDir) || existsSync(targetDir)) return false;
  mkdirSync(dirname(targetDir), { recursive: true });
  try {
    symlinkSync(resolve(sourceDir), targetDir, process.platform === "win32" ? "junction" : "dir");
    return true;
  } catch {
    return false;
  }
}

function initializeTemplate(prototypeDir: string, templateDir: string, shouldLinkVendor: boolean): string[] {
  if (isDirPath(prototypeDir) && readdirSync(prototypeDir).length > 0) {
    throw new Error("原型目录不是空目录，且缺少 scaffold-manifest.json");
  }
  const linked = shouldLinkVendor ? linkVendorTone(join(templateDir, "vendor", "tone"), join(prototypeDir, "vendor", "tone")) : false;
  const copied: string[] = [];
  for (const rel of listTemplateFiles(templateDir)) {
    if (linked && (rel === "vendor/tone" || rel.startsWith("vendor/tone/"))) {
      copied.push(rel);
      continue;
    }
    const src = join(templateDir, rel);
    const dst = join(prototypeDir, rel);
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(src, dst);
    copied.push(rel);
  }
  return copied;
}

function reconcileManifest(prototypeDir: string, plan: ScaffoldPlan, context: ScaffoldProjectContext): void {
  const oldRes = readJsonFile(join(prototypeDir, SCAFFOLD_MANIFEST_REL_POSIX));
  const oldManifest = oldRes.ok && isPlainRecord(oldRes.data) ? oldRes.data : {};
  const oldGenerated = isPlainRecord(oldManifest["generated_files"]) ? oldManifest["generated_files"] : {};
  const oldKeys = new Set(
    Array.isArray(oldManifest["page_keys"]) ? oldManifest["page_keys"].filter((v): v is string => typeof v === "string") : [],
  );
  const currentKeys = new Set(
    Array.isArray(plan.manifest["page_keys"]) ? plan.manifest["page_keys"].filter((v): v is string => typeof v === "string") : [],
  );
  const staleKeys = new Set([...oldKeys].filter((k) => !context.all_design_page_keys.has(k)));
  const moduleFilter = Boolean(context.module_filter);
  const selectedKeys = moduleFilter ? new Set(context.selected_page_keys) : new Set(currentKeys);

  const planGenerated: Record<string, string> = { ...plan.generated };
  const plannedHashes: Record<string, string> = {};
  if (isPlainRecord(plan.manifest["generated_files"])) {
    for (const [k, v] of Object.entries(plan.manifest["generated_files"])) plannedHashes[k] = String(v);
  }
  const preservedOld: Record<string, string> = {};
  const warnings: ScaffoldIssue[] = [];

  for (const rel of Object.keys(oldGenerated).sort()) {
    const key = generatedPageKey(rel);
    if (!key || !rel.endsWith(".generated.js") || rel in planGenerated) continue;
    if (!pageImportsGeneratedFile(prototypeDir, key, rel)) continue;
    preservedOld[rel] = diskGeneratedHash(prototypeDir, rel, String(oldGenerated[rel] ?? ""));
    for (const suffix of [".spec.js", ".meta.js"]) {
      const cand = `src/generated/pages/${key}${suffix}`;
      delete planGenerated[cand];
      delete plannedHashes[cand];
    }
    warnings.push(
      makeScaffoldIssue(
        "legacy_generated_page_preserved",
        `页面 src/pages/${key}.js 仍静态导入旧生成文件 ${rel}，已保留只读兼容，不删除；迁移到新入口后重跑即可清理。`,
        { page_key: key, file: rel },
      ),
    );
  }

  if (moduleFilter) {
    for (const rel of Object.keys(oldGenerated).sort()) {
      if (rel in planGenerated || rel in preservedOld) continue;
      const key = generatedPageKey(rel);
      if (key && currentKeys.has(key) && !selectedKeys.has(key)) {
        preservedOld[rel] = diskGeneratedHash(prototypeDir, rel, String(oldGenerated[rel] ?? ""));
      }
    }
  }

  const removedGenerated: string[] = [];
  for (const rel of Object.keys(oldGenerated).sort()) {
    if (rel in planGenerated || rel in preservedOld || !rel.startsWith("src/generated/")) continue;
    const key = generatedPageKey(rel);
    if (key === null) {
      if (!moduleFilter) removedGenerated.push(rel);
      continue;
    }
    if (moduleFilter && !selectedKeys.has(key) && !staleKeys.has(key)) {
      preservedOld[rel] = diskGeneratedHash(prototypeDir, rel, String(oldGenerated[rel] ?? ""));
      continue;
    }
    removedGenerated.push(rel);
  }

  const mergedHashes: Record<string, string> = { ...plannedHashes, ...preservedOld };
  const sortedHashes: Record<string, string> = {};
  for (const rel of Object.keys(mergedHashes).sort()) sortedHashes[rel] = mergedHashes[rel] ?? "";
  plan.manifest["generated_files"] = sortedHashes;
  const managed = new Set<string>([...Object.keys(planGenerated), ...Object.keys(preservedOld), SCAFFOLD_MANIFEST_REL_POSIX]);
  planGenerated[SCAFFOLD_MANIFEST_REL_POSIX] = `${JSON.stringify(plan.manifest, null, 2)}\n`;

  for (const k of Object.keys(plan.generated)) delete plan.generated[k];
  Object.assign(plan.generated, planGenerated);
  plan.managed_generated = managed;
  plan.removed_generated = [...new Set(removedGenerated)].sort();
  plan.warnings = warnings;
  plan.removed_pages = [...staleKeys].filter((k) => isFilePath(join(prototypeDir, "src", "pages", `${k}.js`))).sort();
}

function pruneEmptyDirs(root: string): void {
  if (!isDirPath(root)) return;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const sub = join(root, entry.name);
    pruneEmptyDirs(sub);
    if (readdirSync(sub).length === 0) rmdirSync(sub);
  }
}

function fileMatchesContent(filePath: string, expected: string): boolean {
  if (!isFilePath(filePath)) return false;
  const readRes = readUtf8Safe(filePath);
  if (!readRes.ok) return false;
  return readRes.data === expected;
}

export function runPrototypeScaffold(
  options: RunPrototypeScaffoldOptions,
): { readonly exitCode: 0 | 1 | 2; readonly report: Record<string, unknown> } {
  const root = resolve(options.projectRoot);
  const mode = options.mode;
  const prototypeDir = join(root, PROTOTYPE_REL_POSIX);
  const templateFiles = listTemplateFiles(options.templateDir);
  const errors: ScaffoldIssue[] = [];
  const warnings: ScaffoldIssue[] = [];
  const report: Record<string, unknown> = {
    ok: false,
    command: mode,
    project_root: root,
    prototype_dir: prototypeDir,
    template_files: templateFiles.length,
    errors,
    warnings,
  };

  const emitReport = (exitCode: 0 | 1 | 2): { exitCode: 0 | 1 | 2; report: Record<string, unknown> } => {
    if (options.reportPath) {
      writeUtf8(resolve(options.reportPath), `${JSON.stringify(report, null, 2)}\n`);
    }
    return { exitCode, report };
  };

  if (!isDirPath(root)) {
    errors.push(makeScaffoldIssue("project_root_missing", `项目根目录不存在：${root}`));
    return emitReport(2);
  }
  const tplSet = new Set(templateFiles);
  const missingCore = CORE_TEMPLATE_FILES.filter((rel) => !tplSet.has(rel));
  if (missingCore.length > 0) {
    warnings.push(makeScaffoldIssue("core_template_file_missing", `模板缺少 ${missingCore.length} 个核心必选文件`, { files: missingCore }));
  }

  const loaded = loadScaffoldProject(root, options.module ?? null);
  if (loaded.errors.length > 0 || !loaded.context) {
    errors.push(...(loaded.errors.length > 0 ? loaded.errors : [makeScaffoldIssue("scaffold_preflight_failed", "前置门禁失败")]));
    return emitReport(2);
  }

  let plan: ScaffoldPlan;
  try {
    plan = compileScaffoldPlan(loaded.context);
    reconcileManifest(prototypeDir, plan, loaded.context);
  } catch (err) {
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    errors.push(makeScaffoldIssue("scaffold_compile_failed", `生成层编译失败：${detail}`));
    return emitReport(2);
  }
  warnings.push(...(plan.warnings ?? []));
  report["project_name"] = plan.project_name;
  report["pages"] = plan.pages;
  report["roles"] = plan.roles;
  const nsfList = Array.isArray(plan.manifest["needs_semantic_fill"]) ? plan.manifest["needs_semantic_fill"] : [];
  report["summary"] = {
    pages: plan.pages.length,
    roles: plan.roles.length,
    generated_files: Object.keys(plan.generated).length,
    needs_semantic_fill: nsfList.length,
  };

  try {
    const initialized = isFilePath(join(prototypeDir, SCAFFOLD_MANIFEST_REL_POSIX));
    if (mode === "dry-run") {
      const changed = Object.entries(plan.generated)
        .filter(([rel, content]) => !fileMatchesContent(join(prototypeDir, rel), content))
        .map(([rel]) => rel);
      const assemblyMissing = Object.keys(plan.assembly).filter((rel) => !isFilePath(join(prototypeDir, rel)));
      const customMissing = Object.keys(plan.custom).filter((rel) => !isFilePath(join(prototypeDir, rel)));
      report["initialized"] = initialized;
      report["would_initialize"] = !initialized;
      report["would_write"] = [...(initialized ? [] : templateFiles), ...assemblyMissing, ...customMissing, ...changed];
      report["changed"] = changed;
      report["removed_generated"] = plan.removed_generated ?? [];
      report["removed_pages"] = plan.removed_pages ?? [];
      report["ok"] = true;
      return emitReport(0);
    }
    if (!initialized) {
      if (mode === "check") {
        errors.push(makeScaffoldIssue("prototype_not_initialized", "原型尚未初始化，先运行 --write"));
        return emitReport(1);
      }
      report["initialized"] = true;
      report["copied_template_files"] = initializeTemplate(prototypeDir, options.templateDir, Boolean(options.linkVendorTone));
    } else {
      report["initialized"] = false;
    }

    if (mode === "check") {
      const changed = Object.entries(plan.generated)
        .filter(([rel, content]) => !fileMatchesContent(join(prototypeDir, rel), content))
        .map(([rel]) => rel);
      const missingAssembly = Object.keys(plan.assembly).filter((rel) => !isFilePath(join(prototypeDir, rel)));
      const missingCustom = Object.keys(plan.custom).filter((rel) => !isFilePath(join(prototypeDir, rel)));
      const managed = plan.managed_generated ?? new Set<string>();
      const unexpected = listFilesRelative(join(prototypeDir, "src", "generated"))
        .map((rel) => `src/generated/${rel}`)
        .filter((rel) => !managed.has(rel))
        .sort();
      if (changed.length > 0) errors.push(makeScaffoldIssue("generated_layer_drift", `生成层有 ${changed.length} 个文件缺失或与 Design 不一致`, { files: changed }));
      if (missingAssembly.length > 0) errors.push(makeScaffoldIssue("missing_assembly_file", `薄组装层缺少 ${missingAssembly.length} 个文件`, { files: missingAssembly }));
      if (missingCustom.length > 0) errors.push(makeScaffoldIssue("dangling_custom_page", `定制层缺少 ${missingCustom.length} 个文件，生成层存在悬空引用`, { files: missingCustom }));
      if (unexpected.length > 0) errors.push(makeScaffoldIssue("unexpected_generated_file", `生成层有 ${unexpected.length} 个无来源文件`, { files: unexpected }));
      report["changed"] = changed;
      report["unexpected"] = unexpected;
    } else {
      const written: string[] = [];
      const kept: string[] = [];
      for (const [rel, content] of Object.entries(plan.assembly)) {
        const target = join(prototypeDir, rel);
        if (existsSync(target)) { kept.push(rel); continue; }
        writeUtf8(target, content);
        written.push(rel);
      }
      for (const [rel, content] of Object.entries(plan.custom)) {
        const target = join(prototypeDir, rel);
        if (existsSync(target)) { kept.push(rel); continue; }
        writeUtf8(target, content);
        written.push(rel);
      }
      for (const [rel, content] of Object.entries(plan.generated)) {
        writeUtf8(join(prototypeDir, rel), content);
      }
      for (const rel of plan.removed_generated ?? []) {
        const target = join(prototypeDir, rel);
        if (isFilePath(target)) unlinkSync(target);
      }
      pruneEmptyDirs(join(prototypeDir, "src", "generated"));
      report["written"] = written;
      report["kept"] = kept;
      report["removed_generated"] = plan.removed_generated ?? [];
      report["removed_pages"] = plan.removed_pages ?? [];
      if (nsfList.length > 0) report["needs_semantic_fill"] = nsfList;
    }
    report["ok"] = errors.length === 0;
    return emitReport(errors.length === 0 ? 0 : 1);
  } catch (err) {
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    errors.push(makeScaffoldIssue("scaffold_write_failed", `原型写入失败：${detail}`));
    return emitReport(2);
  }
}
