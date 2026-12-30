/**
 * 原型双层脚手架只读检查核心（迁自 scripts/python/scaffold-check.py `_check_prototype`）。
 *
 * 全部进程内直调 `design`、`prd` 与 `prototype`，零子进程。
 */

import { readdirSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";
import { compileIndex, resolvePageProjection } from "../../design/index.ts";
import {
  generatedPageKey,
  isDirPath,
  isFilePath,
  isPlainRecord,
  loadDesignManifest,
  modulePrdAliases,
  readGeneratedPageBundle,
  readJsonFile,
  readUtf8Safe,
  toPosixPath,
} from "../../lib/index.ts";
import {
  loadScaffoldContext,
  makeScaffoldCheckIssue,
  moduleName,
  scopeHintWarnings,
  sha256Hex,
  type ScaffoldCheckIssue,
  type ScaffoldContext,
} from "../../prd/index.ts";
import { runPrototypeConsistencyCheck } from "../../prototype/index.ts";

const PROTOTYPE_REL = "output/prototype";
const PROTOTYPE_MANIFEST_REL = "src/generated/scaffold-manifest.json";
const SHARED_GENERATED: ReadonlySet<string> = new Set([
  "src/generated/routes.generated.js",
  "src/generated/pages-registry.generated.js",
  "src/generated/roles.generated.js",
  "src/generated/workflow.generated.js",
]);

function walkFiles(baseDir: string, currentDir: string, out: string[]): void {
  if (!isDirPath(currentDir)) return;
  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    const abs = join(currentDir, entry.name);
    if (entry.isDirectory()) walkFiles(baseDir, abs, out);
    else if (entry.isFile()) out.push(toPosixPath(relative(baseDir, abs)));
  }
}

function shallowRecordEqual(
  a: Readonly<Record<string, unknown>>,
  b: Readonly<Record<string, unknown>>,
): boolean {
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k, i) => k === keysB[i] && String(a[k] ?? "") === String(b[k] ?? ""));
}

export interface CheckPrototypeScaffoldResult {
  readonly errors: ScaffoldCheckIssue[];
  readonly warnings: ScaffoldCheckIssue[];
  readonly details: Record<string, unknown>;
}

export function checkPrototypeScaffold(
  root: string,
  targetAll: boolean,
  moduleArg: string | null = null,
  options: { readonly skipConsistency?: boolean } = {},
): CheckPrototypeScaffoldResult {
  const errors: ScaffoldCheckIssue[] = [];
  const warnings: ScaffoldCheckIssue[] = [];
  const prototypeDir = join(root, PROTOTYPE_REL);
  if (!isDirPath(prototypeDir)) {
    const msg = `原型尚未初始化：${PROTOTYPE_REL}`;
    if (targetAll) warnings.push(makeScaffoldCheckIssue("warning", "prototype_not_initialized", msg));
    else errors.push(makeScaffoldCheckIssue("error", "prototype_not_initialized", msg));
    return { errors, warnings, details: { exists: false } };
  }

  const manifestRes = readJsonFile(join(prototypeDir, PROTOTYPE_MANIFEST_REL));
  if (!manifestRes.ok || !isPlainRecord(manifestRes.data)) {
    return {
      errors: [makeScaffoldCheckIssue("error", "prototype_manifest_missing", "原型缺少 scaffold-manifest.json")],
      warnings,
      details: { exists: true },
    };
  }
  const manifest = manifestRes.data;

  let mod = moduleArg;
  let moduleContext: ScaffoldContext | null = null;
  const selectedKeys = new Set<string>();
  const targetModuleIds = new Set<string>();

  if (mod !== null) {
    const modClean = mod.trim();
    if (!modClean) {
      return {
        errors: [makeScaffoldCheckIssue("error", "invalid_module", "--module 不能为空白；请传入有效模块名")],
        warnings,
        details: { exists: true, fatal_exit_2: true },
      };
    }
    const aliasesInfo = modulePrdAliases(root, modClean);
    let canonicalMod = modClean;
    if (aliasesInfo.matchedEntry?.id) {
      canonicalMod = aliasesInfo.matchedEntry.id;
    } else {
      for (const item of aliasesInfo.allModules) {
        if (modClean === item.id || modClean === item.module || item.aliases.has(modClean)) {
          canonicalMod = item.id || item.module;
          break;
        }
      }
    }
    const ctxRes = loadScaffoldContext(root, canonicalMod);
    if (ctxRes.errors.length > 0 || !ctxRes.context) {
      for (const item of ctxRes.errors) {
        errors.push(makeScaffoldCheckIssue("error", `design_${item.code}`, item.message));
      }
      const isUnknown = ctxRes.errors.some((i) => i.code === "module_not_found" || i.code === "unknown_module");
      return {
        errors,
        warnings,
        details: { exists: true, ...(isUnknown ? { fatal_exit_2: true } : {}) },
      };
    }
    moduleContext = ctxRes.context;
    for (const entry of moduleContext.modules) {
      const id = String(entry["id"] ?? "");
      if (id) targetModuleIds.add(id);
    }
    for (const page of moduleContext.pages) {
      const proj = moduleContext.projections.get(String(page["id"] ?? ""));
      if (proj?.page_key) selectedKeys.add(proj.page_key);
    }
    mod = modClean;
  }

  const generated = isPlainRecord(manifest["generated_files"]) ? manifest["generated_files"] : {};
  for (const [rel, expectedHash] of Object.entries(generated)) {
    const pageKey = generatedPageKey(rel);
    if (mod && !SHARED_GENERATED.has(rel) && (!pageKey || !selectedKeys.has(pageKey))) continue;
    const filePath = join(prototypeDir, rel);
    if (!isFilePath(filePath)) {
      errors.push(makeScaffoldCheckIssue("error", "generated_layer_drift", `生成层文件缺失：${rel}`, { file: rel }));
      continue;
    }
    const contentRes = readUtf8Safe(filePath);
    if (!contentRes.ok || sha256Hex(contentRes.data) !== String(expectedHash)) {
      errors.push(makeScaffoldCheckIssue("error", "generated_layer_drift", `生成层文件哈希漂移：${rel}`, { file: rel }));
    }
    if (pageKey !== null) {
      const bundle = readGeneratedPageBundle(filePath);
      if (Object.keys(bundle.meta).length === 0) {
        warnings.push(makeScaffoldCheckIssue("warning", "generated_page_metadata_missing", `生成页元数据无法读取：{rel}`.replace("{rel}", rel), { file: rel }));
      } else {
        const metaKey = String(bundle.meta["page_key"] ?? "").trim();
        if (metaKey && metaKey !== pageKey) {
          warnings.push(
            makeScaffoldCheckIssue("warning", "generated_page_metadata_mismatch", `生成页元数据页面键“${metaKey}”与文件名“${pageKey}”不一致：${rel}`, { file: rel }),
          );
        }
      }
    }
  }

  const currentGenerated: string[] = [];
  walkFiles(prototypeDir, join(prototypeDir, "src", "generated"), currentGenerated);
  for (const rel of currentGenerated.sort()) {
    if (rel in generated || rel === PROTOTYPE_MANIFEST_REL) continue;
    const pageKey = generatedPageKey(rel);
    if (mod && !SHARED_GENERATED.has(rel) && (!pageKey || !selectedKeys.has(pageKey))) continue;
    errors.push(makeScaffoldCheckIssue("error", "generated_layer_drift", `生成层存在无来源文件：${rel}`, { file: rel }));
  }

  const idxRes = compileIndex(root);
  let index: Readonly<Record<string, unknown>> = {};
  if (!idxRes.ok) {
    errors.push(makeScaffoldCheckIssue("error", "design_index_unavailable", `Design 索引不可用：${idxRes.message}`));
  } else {
    index = idxRes.data;
  }
  const currentHashes = isPlainRecord(index["file_sha256"]) ? index["file_sha256"] : {};
  const storedHashes = isPlainRecord(manifest["design_file_sha256"]) ? manifest["design_file_sha256"] : {};

  if (mod && moduleContext) {
    const allowedIds = new Set<string>();
    const rawFiles = moduleContext.rawFiles.length > 0 ? moduleContext.rawFiles : [];
    for (const entry of rawFiles) {
      const id = String(entry["id"] ?? "");
      if (id && (entry["type"] !== "module" || targetModuleIds.has(id))) allowedIds.add(id);
    }
    if (allowedIds.size === 0) {
      const mRes = loadDesignManifest(root);
      if (mRes.ok) {
        for (const entry of mRes.data.files) {
          if (entry.type !== "module" || targetModuleIds.has(entry.id)) allowedIds.add(entry.id);
        }
      }
    }
    if (allowedIds.size > 0) {
      const curScoped: Record<string, unknown> = {};
      const stoScoped: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(currentHashes)) if (allowedIds.has(k)) curScoped[k] = v;
      for (const [k, v] of Object.entries(storedHashes)) if (allowedIds.has(k)) stoScoped[k] = v;
      if (!shallowRecordEqual(stoScoped, curScoped)) {
        errors.push(makeScaffoldCheckIssue("error", "design_fingerprint_stale", "原型 manifest 的公共层或目标模块 Design 指纹已过期"));
      }
    } else if (!shallowRecordEqual(storedHashes, currentHashes)) {
      errors.push(makeScaffoldCheckIssue("error", "design_fingerprint_stale", "原型 manifest 的 Design 指纹已过期"));
    }
  } else if (!shallowRecordEqual(storedHashes, currentHashes)) {
    errors.push(makeScaffoldCheckIssue("error", "design_fingerprint_stale", "原型 manifest 的 Design 指纹已过期"));
  }

  const currentKeys = new Set<string>();
  const rawPages = Array.isArray(index["pages"]) ? index["pages"].filter(isPlainRecord) : [];
  for (const page of rawPages) {
    const proj = resolvePageProjection(page, String(page["source_file_id"] ?? ""));
    if (proj.page_key) currentKeys.add(proj.page_key);
  }
  const oldKeys = new Set(
    Array.isArray(manifest["page_keys"]) ? manifest["page_keys"].filter((k): k is string => typeof k === "string") : [],
  );

  const oosIssues: ScaffoldCheckIssue[] = [];
  const pagesDir = join(prototypeDir, "src", "pages");
  for (const key of [...currentKeys].sort()) {
    if (!isFilePath(join(pagesDir, `${key}.js`))) {
      const issue = makeScaffoldCheckIssue("error", "custom_layer_drift", `悬空定制页缺少文件：src/pages/${key}.js`, { page_key: key });
      if (mod && !selectedKeys.has(key)) oosIssues.push(issue);
      else errors.push(issue);
    }
  }
  if (isDirPath(pagesDir)) {
    for (const entry of readdirSync(pagesDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile() || extname(entry.name) !== ".js") continue;
      const stem = basename(entry.name, ".js");
      if (!currentKeys.has(stem)) {
        const issue = makeScaffoldCheckIssue("error", "custom_layer_drift", `定制页在 Design 中不存在：src/pages/${entry.name}`, { page_key: stem });
        if (mod && !selectedKeys.has(stem)) oosIssues.push(issue);
        else errors.push(issue);
      }
    }
  }
  for (const key of [...oldKeys].filter((k) => !currentKeys.has(k)).sort()) {
    if (isFilePath(join(pagesDir, `${key}.js`))) {
      const issue = makeScaffoldCheckIssue("error", "custom_layer_drift", `Design 已删页但仍残留定制文件：src/pages/${key}.js`, { page_key: key });
      if (mod && !selectedKeys.has(key)) oosIssues.push(issue);
      else errors.push(issue);
    }
  }

  if (!mod) {
    const fullCtxRes = loadScaffoldContext(root, null);
    if (fullCtxRes.errors.length === 0 && fullCtxRes.context) {
      const pageFiles = new Set<string>();
      if (isDirPath(pagesDir)) {
        for (const entry of readdirSync(pagesDir, { withFileTypes: true })) {
          if (entry.isFile() && extname(entry.name) === ".js") pageFiles.add(basename(entry.name, ".js"));
        }
      }
      const modKeys: Array<{ readonly name: string; readonly keys: Set<string> }> = [];
      for (const entry of fullCtxRes.context.modules) {
        const eid = String(entry["id"] ?? "");
        const keys = new Set<string>();
        for (const page of fullCtxRes.context.pages) {
          if (String(page["source_file_id"] ?? "") === eid) {
            const proj = fullCtxRes.context.projections.get(String(page["id"] ?? ""));
            if (proj?.page_key) keys.add(proj.page_key);
          }
        }
        if (keys.size > 0) modKeys.push({ name: moduleName(entry), keys });
      }
      const modNames = modKeys.map((m) => m.name).filter(Boolean);
      const covered = modKeys.filter((m) => m.name && [...m.keys].some((k) => pageFiles.has(k))).map((m) => m.name);
      warnings.push(...scopeHintWarnings("prototype", modNames, covered));
    }
  }

  const shouldRunConsistency =
    !options.skipConsistency && (!mod || [...selectedKeys].every((k) => oldKeys.has(k)));
  if (shouldRunConsistency) {
    const consRes = runPrototypeConsistencyCheck({ projectRoot: root, module: mod });
    const data = consRes.payload;
    const conflicts = Number(data.summary["deterministic_conflicts"] ?? 0);
    if (conflicts > 0 || !data.ok) {
      const detail = typeof data.error === "string" && data.error ? data.error : `原型存在 ${conflicts} 个确定性冲突`;
      errors.push(makeScaffoldCheckIssue("error", "prototype_deterministic_conflict", detail));
    }
  }

  const outOfScopeBaseline =
    mod && oosIssues.length > 0
      ? { module: mod, count: oosIssues.length, red_count: oosIssues.length, risk_count: 0 }
      : null;

  return {
    errors,
    warnings,
    details: {
      exists: true,
      generated_files: Object.keys(generated).length,
      page_keys: mod ? selectedKeys.size : currentKeys.size,
      ...(outOfScopeBaseline ? { out_of_scope_baseline: outOfScopeBaseline } : {}),
    },
  };
}
