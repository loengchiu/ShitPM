/**
 * `prototype-mark-check` 主校验与报告核心（进程内直调 `design` 与 `context`）。
 */

import { readdirSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import { checkFileProse } from "../../context/index.ts";
import { computeEntityFingerprints } from "../../design/index.ts";
import { isDirPath, isFilePath, readUtf8Safe, toPosixPath } from "../../lib/index.ts";
import {
  exportsMount,
  mergeGeneratedAnchors,
  pageKeyForms,
  parseRoutesForMarkCheck,
  routePageTitles,
  scanDomAnchors,
} from "./anchors-core.ts";
import { collectImportedLibFiles } from "./js-scan-core.ts";
import {
  notesLineToPage,
  pageAtLine,
  parseNotesForCheck,
  resolveMarkCheckModuleScope,
  titleInScope,
} from "./parser-core.ts";
import {
  anchorPairKey,
  createStaticAnchorMap,
  splitAnchorPairKey,
  type DynamicAnchorRecord,
  type MarkCheckIssue,
  type MarkCheckPayload,
  type MarkCheckStats,
  type ParsedRouteEntry,
  type StaticAnchorMap,
} from "./types-core.ts";

function walkJsFiles(dir: string): string[] {
  if (!isDirPath(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJsFiles(abs));
    else if (entry.isFile() && /\.(js|mjs)$/i.test(entry.name)) out.push(abs);
  }
  return out;
}

export function runPrototypeMarkCheck(
  projectRoot: string,
  options: { readonly allowStaleWarn?: boolean; readonly module?: string | null } = {},
): { readonly payload: MarkCheckPayload; readonly exitCode: 0 | 1 | 2 } {
  const root = resolve(projectRoot);
  const prototype = join(root, "output", "prototype");
  const notesPath = join(prototype, "mark", "notes.md");
  const srcDir = join(prototype, "src");
  const allowStaleWarn = Boolean(options.allowStaleWarn);
  const modOpt = options.module ?? null;

  let errors: MarkCheckIssue[] = [];
  let warnings: MarkCheckIssue[] = [];
  const stats: MarkCheckStats = {
    notes: 0,
    pages: 0,
    entries: 0,
    items: 0,
    static_anchors: { field: 0, input: 0, action: 0 },
    dynamic_anchors: 0,
    skipped_entries: 0,
  };

  if (modOpt !== null && !modOpt.trim()) {
    const msg = "--module 不能为空白；请传入有效模块名";
    return {
      payload: { ok: false, skipped: false, error: msg, errors: [{ code: "invalid_module", message: msg }], warnings: [], stats },
      exitCode: 2,
    };
  }
  if (!isFilePath(notesPath)) {
    return {
      payload: { ok: true, skipped: true, errors: [], warnings: [], stats, message: "未找到 output/prototype/mark/notes.md，跳过 Mark 校验" },
      exitCode: 0,
    };
  }

  const routesPaths = [join(srcDir, "routes.js"), join(srcDir, "generated", "routes.generated.js")];
  const existingRoutes = routesPaths.filter((p) => isFilePath(p));
  const routes: ParsedRouteEntry[] = [];
  if (existingRoutes.length === 0) {
    errors.push({ code: "routes_missing", message: `缺少路由文件: ${routesPaths[0]} 或 ${routesPaths[1]}` });
  } else {
    for (const rp of existingRoutes) {
      const rRes = readUtf8Safe(rp);
      if (!rRes.ok) {
        return {
          payload: { ok: false, skipped: false, error: rRes.message, errors: [{ code: "io_error", message: rRes.message }], warnings: [], stats },
          exitCode: 2,
        };
      }
      routes.push(...parseRoutesForMarkCheck(rRes.data));
    }
    if (routes.length === 0) {
      warnings.push({ code: "routes_empty", message: "src/routes.js 与 src/generated/routes.generated.js 均未解析到任何正常页面路由" });
    }
  }

  let targetPageKeys: Set<string> | null = null;
  let targetTitles: Set<string> | null = null;
  if (modOpt !== null) {
    const scope = resolveMarkCheckModuleScope(root, routes, modOpt);
    if (scope.error) {
      return {
        payload: { ok: false, skipped: false, error: scope.error, errors: [{ code: "unknown_module", message: scope.error }], warnings: [], stats },
        exitCode: 2,
      };
    }
    targetPageKeys = scope.pageKeys;
    targetTitles = scope.titles;
  }

  const pageNames = new Set(routes.map((r) => r.title));
  stats.pages = pageNames.size;

  const appPath = join(srcDir, "app.js");
  if (!isFilePath(appPath)) {
    errors.push({ code: "app_missing", message: `缺少应用入口: ${appPath}` });
  } else {
    const appRes = readUtf8Safe(appPath);
    const appText = appRes.ok ? appRes.data : "";
    const pageMechanism = /setAttribute\s*\(\s*["']data-page["']|["']data-page["']\s*:/.test(appText);
    if (!pageMechanism || !appText.includes("title")) {
      errors.push({ code: "app_page_mechanism_missing", message: "src/app.js 未发现从路由 title 写入 data-page 的运行时机制" });
    }
  }

  const pageAnchors = new Map<string, StaticAnchorMap>();
  const pageDynamic = new Map<string, DynamicAnchorRecord[]>();
  const { exact: routeExact, normalized: routeNorm } = routePageTitles(routes);
  const pageFiles = walkJsFiles(join(srcDir, "pages"));

  for (const filePath of pageFiles) {
    const pageKey = basename(filePath, extname(filePath));
    let title = routeExact.get(pageKey);
    if (!title) {
      for (const form of pageKeyForms(pageKey)) {
        const hit = routeNorm.get(form);
        if (hit) { title = hit; break; }
      }
    }
    if (!title && pageNames.has(pageKey)) title = pageKey;
    const pRes = readUtf8Safe(filePath);
    if (!pRes.ok) {
      return {
        payload: { ok: false, skipped: false, error: pRes.message, errors: [{ code: "io_error", message: pRes.message }], warnings: [], stats },
        exitCode: 2,
      };
    }
    const pageSource = pRes.data;
    if (!title) {
      if (!exportsMount(pageSource)) continue;
      warnings.push({
        code: "page_file_unmapped",
        message: `页面文件 ${toPosixPath(relative(root, filePath))} 未匹配 routes.js 的 title`,
        page_key: pageKey,
      });
      continue;
    }
    const scanned = scanDomAnchors(pageSource);
    mergeGeneratedAnchors(srcDir, filePath, pageSource, scanned.staticAnchors);
    // 沿静态相对导入链扩扫 src/lib/**/*.{js,mjs}，仅合并 lib_static（严禁并入 lib_dynamic）
    for (const libPath of collectImportedLibFiles(srcDir, filePath)) {
      const libRes = readUtf8Safe(libPath);
      if (!libRes.ok) continue;
      const libScanned = scanDomAnchors(libRes.data);
      for (const a of ["field", "input", "action"] as const) {
        for (const pair of libScanned.staticAnchors[a]) scanned.staticAnchors[a].add(pair);
      }
    }
    let bucket = pageAnchors.get(title);
    if (!bucket) { bucket = createStaticAnchorMap(); pageAnchors.set(title, bucket); }
    for (const a of ["field", "input", "action"] as const) {
      for (const pair of scanned.staticAnchors[a]) bucket[a].add(pair);
      stats.static_anchors[a] += scanned.staticAnchors[a].size;
    }
    let dynBucket = pageDynamic.get(title);
    if (!dynBucket) { dynBucket = []; pageDynamic.set(title, dynBucket); }
    dynBucket.push(...scanned.dynamicAnchors);
    stats.dynamic_anchors += scanned.dynamicAnchors.length;
    bucket.page.add(anchorPairKey(title, ""));
  }

  const notesRes = readUtf8Safe(notesPath);
  if (!notesRes.ok) {
    return {
      payload: { ok: false, skipped: false, error: notesRes.message, errors: [{ code: "io_error", message: notesRes.message }], warnings: [], stats },
      exitCode: 2,
    };
  }
  const notesRaw = notesRes.data;
  const notesPageLines = notesLineToPage(notesRaw);
  const parsedNotes = parseNotesForCheck(notesRaw);
  errors.push(...parsedNotes.errors);
  warnings.push(...parsedNotes.warnings);
  stats.notes = parsedNotes.entries.length;
  stats.entries = parsedNotes.entries.length;
  stats.items = parsedNotes.entries.reduce((sum, e) => sum + e.items, 0);

  for (const entry of parsedNotes.entries) {
    if (!pageNames.has(entry.page)) {
      errors.push({ code: "notes_page_unknown", message: `页面“${entry.page}”不在 src/routes.js 的正常页面标题中`, line: entry.page_line, page: entry.page });
      continue;
    }
    if (entry.anchor === "page") {
      if (!pageNames.has(entry.label)) {
        errors.push({ code: "page_anchor_unknown", message: `页面锚点“${entry.label}”不是 routes.js 中的正常页面标题`, line: entry.line, page: entry.page });
      }
      continue;
    }
    const staticSet = pageAnchors.get(entry.page)?.[entry.anchor] ?? new Set<string>();
    const exactHit = staticSet.has(anchorPairKey(entry.label, entry.scope));
    const unscopedHit = !entry.scope && [...staticSet].some((pair) => splitAnchorPairKey(pair)[0] === entry.label);
    if (exactHit || unscopedHit) continue;
    const dynMatch = (pageDynamic.get(entry.page) ?? []).some(
      (rec) => rec.type === entry.anchor && rec.scope === entry.scope,
    );
    if (dynMatch) {
      stats.skipped_entries += 1;
      warnings.push({
        code: "entry_dynamic_anchor",
        message: `条目 ${entry.id}“${entry.label}”在页面“${entry.page}”同 scope 内命中动态锚点，运行时值由页面保证`,
        line: entry.line,
        page: entry.page,
        scope: entry.scope,
      });
      continue;
    }
    errors.push({
      code: "anchor_missing",
      message: `页面“${entry.page}”缺少 ${entry.anchor} 锚点“${entry.label}”`,
      line: entry.line,
      page: entry.page,
      anchor: entry.anchor,
      scope: entry.scope,
    });
  }

  const fpBundle = computeEntityFingerprints(root);
  if (fpBundle.index_error) {
    errors.push({ code: "design_index_error", message: `Design 索引加载失败，无法校验 Mark 人话同源：${fpBundle.index_error}`, line: 1 });
  }
  const proseRes = checkFileProse(notesPath, fpBundle.fingerprints, {
    projectRoot: root,
    indexAvailable: fpBundle.index_available,
  });
  stats.stale_prose = proseRes.stale_blocks.length;
  for (const serr of proseRes.syntax_errors) {
    errors.push({
      code: "prose_marker_syntax_error",
      message: serr.message || "notes.md 中 prose 标记语法错误",
      line: serr.line,
      slot_id: serr.slot_id,
      page: pageAtLine(notesPageLines, serr.line),
    });
  }
  for (const item of proseRes.stale_blocks) {
    const issue: MarkCheckIssue = {
      code: "prose_stale",
      message: `Mark 人话槽位「${item.id}」已过期（${item.reason}），请定向重刷并执行 prose-sync.ts --refresh`,
      line: item.line,
      slot_id: item.id,
      refs: item.refs,
      page: pageAtLine(notesPageLines, item.line),
    };
    if (allowStaleWarn) warnings.push(issue);
    else errors.push(issue);
  }

  let outOfScopeBaseline: MarkCheckPayload["out_of_scope_baseline"];
  if (modOpt !== null && targetTitles !== null && targetPageKeys !== null) {
    const inErrors: MarkCheckIssue[] = [];
    const oosErrors: MarkCheckIssue[] = [];
    for (const err of errors) {
      if (err.page && !titleInScope(err.page, targetTitles)) oosErrors.push(err);
      else inErrors.push(err);
    }
    const inWarnings: MarkCheckIssue[] = [];
    const oosWarnings: MarkCheckIssue[] = [];
    for (const warn of warnings) {
      if (warn.code === "page_file_unmapped") {
        const pk = (warn.page_key ?? "").toLowerCase();
        if (pk && !targetPageKeys.has(pk)) { oosWarnings.push(warn); continue; }
      }
      if (warn.page && !titleInScope(warn.page, targetTitles)) oosWarnings.push(warn);
      else inWarnings.push(warn);
    }
    errors = inErrors;
    warnings = inWarnings;
    if (oosErrors.length > 0 || oosWarnings.length > 0) {
      outOfScopeBaseline = {
        module: modOpt.trim(),
        count: oosErrors.length + oosWarnings.length,
        red_count: oosErrors.length,
        risk_count: oosWarnings.length,
      };
    }
  }

  const ok = errors.length === 0;
  const payload: MarkCheckPayload = {
    ok,
    skipped: false,
    errors,
    warnings,
    stats,
    ...(outOfScopeBaseline ? { out_of_scope_baseline: outOfScopeBaseline } : {}),
  };
  return { payload, exitCode: ok ? 0 : 1 };
}
