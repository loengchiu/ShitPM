/**
 * PRD 双区投影脚手架只读检查核心（迁自 scripts/python/scaffold-check.py `_check_prd`）。
 *
 * 全部进程内直调 `design`、`context` 与 `prd`，零子进程。
 */

import { join } from "node:path";
import { checkFileProse } from "../../context/index.ts";
import { cleanRefToken, computeEntityFingerprints } from "../../design/index.ts";
import {
  DEFAULT_PRD_POSIX,
  PAGE_CODE_PREFIX_RE,
  isFilePath,
  isPlainRecord,
  modulePrdAliases,
  normalizePageMatchKey,
  parseHeadings,
  readJsonFile,
  readUtf8Safe,
  resolvePageDisplayName,
  resolvePrdTarget,
  scaffoldRuntimePaths,
  splitLines,
  stripPageCodePrefix,
  titleMatchesAliases,
} from "../../lib/index.ts";
import { runPrdConsistencyCheck } from "../consistency/pipeline-core.ts";
import { buildScaffoldPlan } from "../scaffold/plan-core.ts";
import { docMeta } from "../scaffold/render-core.ts";
import {
  FAILURE_UNDECLARED,
  moduleName,
  pageCollisionKeys,
  type ScaffoldPlan,
} from "../scaffold/types-core.ts";
import {
  buildModuleAliasLookup,
  checkAcceptanceTables,
  checkKeyFields,
  checkScaffoldMarkers,
  resolveModuleLineRange,
  type LineRange,
} from "./markers-core.ts";
import {
  SCAFFOLD_PLACEHOLDER,
  makeScaffoldCheckIssue,
  scopeHintWarnings,
  type ScaffoldCheckIssue,
} from "./types-core.ts";

export interface CheckPrdScaffoldOptions {
  readonly module?: string | null;
  readonly prdFile?: string | null;
  readonly iteration?: string | null;
  readonly scopeKind?: string | null;
  readonly allowStaleWarn?: boolean;
  readonly skipConsistency?: boolean;
}

export interface CheckPrdScaffoldResult {
  readonly errors: ScaffoldCheckIssue[];
  readonly warnings: ScaffoldCheckIssue[];
  readonly details: Record<string, unknown>;
}

function expectedBlocks(
  root: string,
  mod: string | null,
  prdRel: string,
  manifestRel: string,
  isSplit: boolean,
): { readonly plan: ScaffoldPlan | null; readonly fullPlan: ScaffoldPlan | null; readonly errors: ScaffoldCheckIssue[] } {
  const { plan, errors } = buildScaffoldPlan(root, null, mod, prdRel, manifestRel);
  if (errors.length > 0 || !plan) {
    return {
      plan: null,
      fullPlan: null,
      errors: errors.map((item) => makeScaffoldCheckIssue("error", `prd_${item.code}`, item.message)),
    };
  }
  let fullPlan: ScaffoldPlan | null = null;
  if (mod && !isSplit) {
    const fullRes = buildScaffoldPlan(root, null, null, prdRel, manifestRel);
    if (fullRes.errors.length > 0 || !fullRes.plan) {
      return {
        plan: null,
        fullPlan: null,
        errors: fullRes.errors.map((item) => makeScaffoldCheckIssue("error", `prd_${item.code}`, item.message)),
      };
    }
    fullPlan = fullRes.plan;
  }
  return { plan, fullPlan, errors: [] };
}

export function checkPrdScaffold(
  root: string,
  options: CheckPrdScaffoldOptions = {},
): CheckPrdScaffoldResult {
  const errors: ScaffoldCheckIssue[] = [];
  const warnings: ScaffoldCheckIssue[] = [];
  const mod = options.module ?? null;
  const resolved = resolvePrdTarget(root, {
    prdFile: options.prdFile,
    module: mod,
    iteration: options.iteration,
    scopeKind: options.scopeKind,
  });
  if (!resolved.ok || !resolved.prdRel) {
    return {
      errors: [makeScaffoldCheckIssue("error", "prd_target_invalid", resolved.ok ? "PRD 目标解析失败" : resolved.error)],
      warnings,
      details: { exists: false },
    };
  }
  const prdRel = resolved.prdRel;
  const { manifestRel } = scaffoldRuntimePaths(prdRel);
  const isSplit = resolved.isSplit;
  const isDefaultFallback = resolved.isDefaultFallback;
  const resolvedScopeKind = resolved.scopeKind;
  if (isSplit && !mod) {
    return {
      errors: [makeScaffoldCheckIssue("error", "module_required_for_split_prd", `非默认拆分 PRD（${prdRel}）必须显式传入 --module`)],
      warnings,
      details: { exists: false },
    };
  }

  const prdPath = join(root, prdRel || DEFAULT_PRD_POSIX);
  if (!isFilePath(prdPath)) {
    return {
      errors: [makeScaffoldCheckIssue("error", "prd_missing", `PRD 不存在：${prdRel}`)],
      warnings,
      details: { exists: false },
    };
  }
  const contentRes = readUtf8Safe(prdPath);
  if (!contentRes.ok) {
    return {
      errors: [makeScaffoldCheckIssue("error", "prd_unreadable", `PRD 不可读：${contentRes.message}`)],
      warnings,
      details: { exists: false },
    };
  }
  const content = contentRes.data.replace(/\r\n?/g, "\n");
  const headings = parseHeadings(content);
  if (content.includes(FAILURE_UNDECLARED)) {
    warnings.push(
      makeScaffoldCheckIssue(
        "warning",
        "transition_failure_undeclared",
        `状态迁移表存在“${FAILURE_UNDECLARED}”：Design 未声明失败保留，须回写 Design 后重跑脚手架`,
      ),
    );
  }

  const manifestPath = join(root, manifestRel);
  const manifestRes = readJsonFile(manifestPath);
  let manifest: Readonly<Record<string, unknown>> = {};
  if (!manifestRes.ok || !isPlainRecord(manifestRes.data)) {
    errors.push(makeScaffoldCheckIssue("error", "prd_scaffold_manifest_missing", `PRD scaffold manifest 不可读：${manifestRel}`));
  } else {
    manifest = manifestRes.data;
  }

  const { plan, fullPlan, errors: planErrors } = expectedBlocks(root, mod, prdRel, manifestRel, isSplit);
  const expected: Record<string, string> = plan ? plan.blocks : {};
  errors.push(...planErrors);
  const context = plan ? plan.context : null;

  if (!mod && context) {
    const pageModuleIds = new Set(context.pages.map((p) => String(p["source_file_id"] ?? "")));
    const modulesWithPages = context.modules
      .filter((item) => pageModuleIds.has(String(item["id"] ?? "")))
      .map((item) => moduleName(item))
      .filter(Boolean);
    const headingTitles = headings
      .filter((h) => h.level === 3)
      .map((h) => h.title.replace(/^\d+(?:\.\d+)*\s+/, "").trim());
    const covered = modulesWithPages.filter((name) => {
      const info = modulePrdAliases(root, name);
      return headingTitles.includes(name) || headingTitles.some((t) => titleMatchesAliases(t, info.targetAliases));
    });
    warnings.push(...scopeHintWarnings("prd", modulesWithPages, covered));
  }

  let scopeRange: LineRange | null = null;
  if (mod) {
    const info = modulePrdAliases(root, mod);
    if (context && context.modules[0]) {
      const resolvedModName = moduleName(context.modules[0]);
      scopeRange = resolveModuleLineRange(content, headings, resolvedModName, {
        targetAliases: info.targetAliases,
        otherAliases: info.otherAliases,
        isDefaultFallback,
        designLocked: info.matchedEntry !== null,
      });
    }
    if (!scopeRange) {
      errors.push(makeScaffoldCheckIssue("error", "module_not_found", `PRD 中未找到模块章节：${mod}`));
    }
  }

  const lines = splitLines(content);
  const placeholders = scopeRange
    ? lines.slice(scopeRange[0] - 1, scopeRange[1] - 1).reduce((s, line) => s + line.split(SCAFFOLD_PLACEHOLDER).length - 1, 0)
    : content.split(SCAFFOLD_PLACEHOLDER).length - 1;
  if (placeholders > 0) {
    errors.push(
      makeScaffoldCheckIssue("error", "scaffold_placeholder_remaining", `PRD 仍有 ${placeholders} 个 ${SCAFFOLD_PLACEHOLDER} 占位`),
    );
  }

  const fullBlocks = fullPlan ? fullPlan.blocks : null;
  const markerSourceBlocks = fullPlan ? fullPlan.blocks : expected;
  const activePageKeys = new Set(
    Object.keys(markerSourceBlocks).filter((bid) => bid.startsWith("page:")).map((bid) => bid.split(":")[1] ?? ""),
  );
  const manifestBlocks = isPlainRecord(manifest["blocks"]) ? manifest["blocks"] : {};
  let checkExpected: Record<string, string> = expected;
  let deltaAllowedPages: Set<string> | undefined;

  if (resolvedScopeKind === "delta" && context) {
    const rawH4Titles = headings
      .filter((h) => h.level === 4)
      .map((h) => h.title.replace(/^\d+(?:\.\d+)*\s+/, "").trim())
      .filter(Boolean);
    const collidingDelta = pageCollisionKeys(context);
    const h4Titles = new Set(rawH4Titles.map((t) => t.replace(/\s+/g, "").toLowerCase()));
    const h4RawKeys = new Set(rawH4Titles.map((t) => normalizePageMatchKey(t, false)).filter(Boolean));
    const h4UnprefixedKeys = new Set(
      rawH4Titles.filter((t) => !PAGE_CODE_PREFIX_RE.test(t)).map((t) => normalizePageMatchKey(t, true)).filter(Boolean),
    );
    const h4StrippedAll = new Set(rawH4Titles.map((t) => normalizePageMatchKey(t, true)).filter(Boolean));
    const matchedPageKeys = new Set<string>();
    const allowedProsePages = new Set<string>();
    for (const t of rawH4Titles) {
      allowedProsePages.add(t);
      allowedProsePages.add(cleanRefToken(t));
      if (!PAGE_CODE_PREFIX_RE.test(t)) {
        const stripped = stripPageCodePrefix(t);
        if (stripped) {
          allowedProsePages.add(stripped);
          allowedProsePages.add(cleanRefToken(stripped));
        }
      }
    }
    for (const page of context.pages) {
      const rawName = String(page["name"] ?? "").trim();
      const modId = String(page["source_file_id"] ?? "");
      const displayName = resolvePageDisplayName(rawName, modId, collidingDelta, true);
      const pName = rawName.replace(/\s+/g, "").toLowerCase();
      const pRawKey = normalizePageMatchKey(rawName, false);
      const pStrippedKey = normalizePageMatchKey(rawName, true);
      const isColliding = collidingDelta.has(`${modId}\u0000${pStrippedKey}`);
      const proj = context.projections.get(String(page["id"] ?? ""));
      const pKey = proj?.page_key ?? "";
      const rawHit = Boolean(pName && h4Titles.has(pName)) || Boolean(pRawKey && h4RawKeys.has(pRawKey));
      const targetStripped = PAGE_CODE_PREFIX_RE.test(rawName) ? h4UnprefixedKeys : h4StrippedAll;
      const unprefixedHit = !isColliding && Boolean(pStrippedKey && targetStripped.has(pStrippedKey));
      if (pKey && (rawHit || unprefixedHit)) {
        matchedPageKeys.add(pKey);
        allowedProsePages.add(pKey);
        allowedProsePages.add(rawName);
        allowedProsePages.add(cleanRefToken(rawName));
        if (!isColliding && displayName) {
          allowedProsePages.add(displayName);
          allowedProsePages.add(cleanRefToken(displayName));
        }
      }
    }
    deltaAllowedPages = allowedProsePages;
    const filtered: Record<string, string> = {};
    for (const [bid, body] of Object.entries(expected)) {
      if (bid in manifestBlocks || (bid.startsWith("page:") && matchedPageKeys.has(bid.split(":")[1] ?? ""))) {
        filtered[bid] = body;
      }
    }
    checkExpected = filtered;
  }

  const docMetaAlts: string[] = [];
  if (!isSplit && fullBlocks && "doc:meta" in fullBlocks) docMetaAlts.push(fullBlocks["doc:meta"] ?? "");
  if (context) docMetaAlts.push(docMeta(context, null, false));
  if (!isSplit && fullPlan) docMetaAlts.push(docMeta(fullPlan.context, null, false));

  const markerRes = checkScaffoldMarkers(content, checkExpected, activePageKeys, manifestBlocks, {
    fullBlocks: mod && !isSplit ? fullBlocks : null,
    scopeRange,
    docMetaAlternatives: [...new Set(docMetaAlts)],
  });
  errors.push(...markerRes.issues);

  if (!options.skipConsistency) {
    const moduleRuns: Array<string | null> = mod
      ? [mod]
      : (context?.modules.map((item) => moduleName(item)).filter(Boolean) ?? []);
    const consistencyRuns: Array<string | null> = moduleRuns.length > 0 ? moduleRuns : [null];
    for (const mName of consistencyRuns) {
      const consRes = runPrdConsistencyCheck({
        projectRoot: root,
        prdFile: prdRel,
        module: mName,
        iteration: options.iteration ?? null,
        scopeKind: options.scopeKind ?? (resolvedScopeKind === "delta" ? "delta" : null),
      });
      const payload = consRes.report;
      const classification = isPlainRecord(payload["classification"]) ? payload["classification"] : {};
      const det = isPlainRecord(classification["deterministic_conflicts"]) ? classification["deterministic_conflicts"] : {};
      const detCount = Number(det["count"] ?? 0);
      if (detCount > 0 || payload["exit_reason"] === "deterministic_conflict") {
        errors.push(
          makeScaffoldCheckIssue("error", "prd_deterministic_conflict", `PRD 与 Design 存在 ${detCount} 个确定性冲突`),
        );
      }
      const omissions = isPlainRecord(classification["possible_omissions"]) ? classification["possible_omissions"] : {};
      const missingRoles = Array.isArray(omissions["roles"]) ? omissions["roles"] : [];
      if (missingRoles.length > 0) {
        errors.push(
          makeScaffoldCheckIssue("error", "missing_design_role", `PRD 缺少 Design 角色：${missingRoles.map(String).join("、")}`),
        );
      }
      if (payload["exit_reason"] === "not_evaluated") {
        errors.push(
          makeScaffoldCheckIssue("error", "prd_consistency_not_evaluated", `PRD 一致性检查未实际评估模块：${mName ?? "全部模块"}`),
        );
      }
    }
  }

  errors.push(...checkKeyFields(content, headings, scopeRange));
  const collidingKeys = context ? pageCollisionKeys(context) : new Set<string>();
  const pagesByModule = new Map<string, string[]>();
  for (const page of context?.pages ?? []) {
    const pname = String(page["name"] ?? "").trim();
    if (!pname) continue;
    const mid = String(page["source_file_id"] ?? "");
    const list = pagesByModule.get(mid) ?? [];
    list.push(pname);
    pagesByModule.set(mid, list);
  }
  const aliasLookup = context ? buildModuleAliasLookup(root, context) : [];
  const accRes = checkAcceptanceTables(content, headings, pagesByModule, collidingKeys, aliasLookup);
  errors.push(...accRes.errors);
  warnings.push(...accRes.warnings);

  const fpBundle = computeEntityFingerprints(root);
  if (fpBundle.index_error) {
    errors.push(
      makeScaffoldCheckIssue("error", "design_index_error", `Design 索引加载失败，无法校验人话同源：${fpBundle.index_error}`, { file: prdRel }),
    );
  }
  const proseRes = checkFileProse(prdPath, fpBundle.fingerprints, {
    projectRoot: root,
    indexAvailable: fpBundle.index_available,
    allowedPages: deltaAllowedPages,
  });
  for (const serr of proseRes.syntax_errors) {
    errors.push(
      makeScaffoldCheckIssue("error", "prose_marker_syntax_error", serr.message || "prose 标记语法错误", {
        file: prdRel,
        line: serr.line,
        slot_id: serr.slot_id,
      }),
    );
  }
  for (const item of proseRes.stale_blocks) {
    const sev = options.allowStaleWarn ? "warning" : "error";
    const bucket = options.allowStaleWarn ? warnings : errors;
    bucket.push(
      makeScaffoldCheckIssue(
        sev,
        "prose_stale",
        `人话槽位「${item.id}」已过期（${item.reason}），请定向重刷并执行 prose-sync.ts --refresh`,
        { file: prdRel, line: item.line, slot_id: item.id, refs: item.refs },
      ),
    );
  }

  return {
    errors,
    warnings,
    details: {
      exists: true,
      blocks: Object.keys(markerRes.parsed).length,
      expected_blocks: Object.keys(checkExpected).length,
      placeholders,
      stale_prose_count: proseRes.stale_blocks.length,
    },
  };
}
