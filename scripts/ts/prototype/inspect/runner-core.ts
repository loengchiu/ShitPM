/**
 * `prototype-inspect` 浏览器巡检主流程核心（迁自 scripts/prototype-inspect.mjs，4.2.7 T-2 增强）。
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { join, resolve } from "node:path";
import { auditMark, loadBrowserProbes, navigateHash, waitForRouteSettle } from "./browser-core.ts";
import {
  findGlossaryAliasHits,
  loadProjectGlossary,
  readNotesAnnotatedPages,
  resolveModuleScope,
  routeMatchesScope,
} from "./glossary-scope-core.ts";
import {
  loadPlaywright,
  type PlaywrightBrowser,
  type PlaywrightContext,
  type PlaywrightLookupOptions,
} from "./playwright-loader-core.ts";
import type { ExistingPrototypeFiles, RoleRecord } from "./probe-types.ts";
import { normalizeRoutePath, startStaticServer } from "./server-core.ts";
import {
  attachPageListeners,
  clampTimeout,
  filterRoles,
  InspectTimeoutError,
  resolveRouteSelection,
  runInspectTaskPool,
  type InspectSliceMeta,
  type ResolvedRoute,
  type WorkerIssue,
  type WorkerRouteResult,
} from "./slice-worker-core.ts";

const LEGACY_MARKER_MESSAGE =
  "检测到 src/routes.jsx 与 vendor/runtime.js：属 2.1.x 旧模板项目，需人工决定迁移或沿用旧版本分支；本脚本不自动迁移旧项目。";

export interface PrototypeInspectOptions {
  readonly projectRoot: string;
  readonly prototypeDir: string;
  readonly baseUrl: string;
  readonly extraRoutes: readonly string[];
  readonly module: string | null;
  readonly roles?: readonly string[] | null;
  readonly routes?: readonly string[] | null;
  readonly concurrency?: number;
  readonly timeoutMs?: number | null;
  readonly outDir: string;
  readonly screenshots: "none" | "key" | "issues" | "all";
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly headed: boolean;
  readonly probeModals: boolean;
  readonly playwrightLookup?: PlaywrightLookupOptions;
}

export type InspectIssue = WorkerIssue;
export type InspectRouteResult = WorkerRouteResult;

export interface InspectPayload {
  readonly ok: boolean;
  readonly exit_reason?: string;
  readonly error?: string;
  readonly legacy_markers?: readonly string[];
  readonly prototype_dir?: string;
  readonly out_dir?: string | null;
  readonly is_partial?: boolean;
  readonly slice?: InspectSliceMeta;
  readonly initial_landing?: { readonly hash: string };
  readonly summary?: {
    readonly roles_tested: number;
    readonly routes_registered: number;
    readonly console_errors: number;
    readonly page_errors: number;
    readonly routes_audited: number;
    readonly issues_count: number;
  };
  readonly routes?: readonly InspectRouteResult[];
  readonly issues?: readonly InspectIssue[];
  readonly screenshots?: readonly string[];
}

export interface InspectResult {
  readonly exitCode: 0 | 1 | 2;
  readonly payload: InspectPayload;
}

function buildEffectiveFullPath(route: ResolvedRoute): string {
  if (route.inspectPath.trim()) return normalizeRoutePath(route.inspectPath).fullPath;
  if (route.sampleQuery.trim()) {
    const q = route.sampleQuery.trim().replace(/^\?/, "");
    return normalizeRoutePath(`${route.pathOnly}?${q}`).fullPath;
  }
  return route.fullPath;
}

export async function inspectPrototype(options: PrototypeInspectOptions): Promise<InspectResult> {
  const prototypeDir = options.prototypeDir
    ? resolve(options.prototypeDir)
    : resolve(options.projectRoot, "output", "prototype");
  const srcDir = join(prototypeDir, "src");
  if (!existsSync(join(prototypeDir, "index.html")) || !existsSync(srcDir)) {
    return {
      exitCode: 2,
      payload: { ok: false, exit_reason: "fatal_input_error", error: `原型入口或源码目录缺失: ${prototypeDir}` },
    };
  }
  const legacyMarkers = [join(srcDir, "routes.jsx"), join(prototypeDir, "vendor", "runtime.js")];
  if (legacyMarkers.every((marker) => existsSync(marker))) {
    return {
      exitCode: 2,
      payload: {
        ok: false,
        exit_reason: "legacy_project_blocked",
        error: LEGACY_MARKER_MESSAGE,
        legacy_markers: legacyMarkers,
      },
    };
  }
  const concurrency = options.concurrency ?? 1;
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 4) {
    return {
      exitCode: 2,
      payload: { ok: false, exit_reason: "fatal_input_error", error: `--concurrency 必须为 1..4 整数，收到：${String(concurrency)}` },
    };
  }
  const timeoutMs = options.timeoutMs ?? null;
  if (timeoutMs !== null && (!Number.isSafeInteger(timeoutMs) || timeoutMs < 5_000)) {
    return {
      exitCode: 2,
      payload: { ok: false, exit_reason: "fatal_input_error", error: `--timeout-ms 必须为 >= 5000 整数，收到：${String(timeoutMs)}` },
    };
  }
  const deadlineAtMs = timeoutMs !== null ? Date.now() + timeoutMs : null;

  let playwrightMod;
  try {
    playwrightMod = await loadPlaywright(options.playwrightLookup);
  } catch (err) {
    return {
      exitCode: 2,
      payload: {
        ok: false,
        exit_reason: "missing_playwright",
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }

  const probes = await loadBrowserProbes();
  const outDir = options.outDir ? resolve(options.outDir) : null;
  const shotDir = outDir && options.screenshots !== "none" ? outDir : null;
  if (outDir) mkdirSync(outDir, { recursive: true });

  let server: Server | null = null;
  let baseUrl = options.baseUrl;
  if (!baseUrl) {
    const started = await startStaticServer(prototypeDir);
    server = started.server;
    baseUrl = started.baseUrl;
  }

  let browser: PlaywrightBrowser | null = null;
  let initialContext: PlaywrightContext | null = null;
  const issues: InspectIssue[] = [];
  const seenIssues = new Set<string>();
  const addIssue = (kind: string, context: string, detail: string): void => {
    const signature = `${kind}|${context}|${detail}`;
    if (seenIssues.has(signature)) return;
    seenIssues.add(signature);
    issues.push({ kind, context, detail });
  };
  const consoleErrors: Array<{ context: string; text: string }> = [];
  const pageErrors: Array<{ context: string; text: string }> = [];
  const externalRequests: string[] = [];
  const failedRequests: Array<{ status: number; url: string }> = [];
  const sliceMeta: InspectSliceMeta = {
    module: options.module,
    roles: options.roles ?? null,
    routes: options.routes ?? null,
    concurrency,
    timeout_ms: timeoutMs,
  };
  const isPartial = Boolean(
    options.module || (options.roles && options.roles.length > 0) || (options.routes && options.routes.length > 0),
  );

  const existing: ExistingPrototypeFiles = {
    routes: existsSync(join(srcDir, "routes.js")),
    generated: existsSync(join(srcDir, "generated", "routes.generated.js")),
    generatedRoles: existsSync(join(srcDir, "generated", "roles.generated.js")),
    role: existsSync(join(srcDir, "role.js")),
    config: existsSync(join(srcDir, "project.config.js")),
  };
  const annotatedPages = readNotesAnnotatedPages(prototypeDir);

  let initialHash = "#/";
  let rolesTested = 0;
  let routesRegistered = 0;
  let routeResults: Map<string, InspectRouteResult> = new Map();
  let screenshots: string[] = [];

  try {
    browser = await playwrightMod.chromium.launch({ headless: !options.headed });
    initialContext = await browser.newContext({
      viewport: { width: options.viewportWidth, height: options.viewportHeight },
    });
    const page = await initialContext.newPage();
    const origin = new URL(baseUrl).origin;
    const initCollector = attachPageListeners(page, origin);
    try {
      await page.goto(baseUrl, { waitUntil: "load", timeout: clampTimeout(20_000, deadlineAtMs) });
      await waitForRouteSettle(page, probes, clampTimeout(20_000, deadlineAtMs));
    } finally {
      initCollector.detach();
      consoleErrors.push(...initCollector.consoleErrors);
      pageErrors.push(...initCollector.pageErrors);
      externalRequests.push(...initCollector.externalRequests);
      failedRequests.push(...initCollector.failedRequests);
    }

    initialHash = (await page.evaluate(probes.getHashProbe)) || "#/";
    const metadata = await page.evaluate(probes.extractAppMetadataProbe, existing);
    for (const errMsg of metadata.errors) addIssue("app_metadata_error", "initial_load", errMsg);
    const allRoles: readonly RoleRecord[] =
      metadata.roles.length > 0 ? metadata.roles : [{ key: "default", name: "默认角色" }];
    const roleFilter = filterRoles(allRoles, options.roles);
    if (!roleFilter.ok) {
      return {
        exitCode: 2,
        payload: { ok: false, exit_reason: "fatal_input_error", error: roleFilter.error, is_partial: isPartial, slice: sliceMeta },
      };
    }
    const roles = roleFilter.roles;
    rolesTested = roles.length;

    const allRegisteredRoutes: ResolvedRoute[] = metadata.routes
      .filter((item) => item.path && item.path !== "*")
      .map((item) => {
        const norm = normalizeRoutePath(item.path);
        const draft: ResolvedRoute = { ...item, fullPath: norm.fullPath, pathOnly: norm.pathOnly };
        return { ...draft, fullPath: buildEffectiveFullPath(draft) };
      });
    const desktopFallbackRoute =
      allRegisteredRoutes.find((r) => !r.mobile && r.shell !== "mobile" && r.shell !== "cockpit") ??
      allRegisteredRoutes.find((r) => !r.mobile) ??
      null;

    let scopedRoutes = allRegisteredRoutes;
    const activeModule = options.module;
    if (activeModule) {
      const scope = resolveModuleScope(options.projectRoot, activeModule);
      if (scope.error) {
        return {
          exitCode: 2,
          payload: { ok: false, exit_reason: "fatal_input_error", error: scope.error, is_partial: isPartial, slice: sliceMeta },
        };
      }
      scopedRoutes = allRegisteredRoutes.filter((r) => routeMatchesScope(r, scope, activeModule));
      if (!scope.designMode && scopedRoutes.length === 0) {
        return {
          exitCode: 2,
          payload: { ok: false, exit_reason: "fatal_input_error", error: `未知模块（无匹配路由）：${activeModule}`, is_partial: isPartial, slice: sliceMeta },
        };
      }
    }

    const selection = resolveRouteSelection(allRegisteredRoutes, scopedRoutes, options.routes, options.extraRoutes);
    if (!selection.ok) {
      return {
        exitCode: 2,
        payload: { ok: false, exit_reason: "fatal_input_error", error: selection.error, is_partial: isPartial, slice: sliceMeta },
      };
    }
    routesRegistered = selection.registeredSlice.length;

    const glossary = loadProjectGlossary(options.projectRoot);
    for (const gErr of glossary?.errors ?? []) addIssue("glossary_manifest_error", "设计术语表", gErr);
    const checkGlossary = (routePath: string, text: string, source: string, push: (k: string, c: string, d: string) => void): void => {
      for (const hit of findGlossaryAliasHits(text, glossary)) {
        push("glossary_alias_hit", routePath, `${source}使用了禁用别名“${hit.alias}”，应使用规范词“${hit.canonical}”`);
      }
    };

    const poolResult = await runInspectTaskPool({
      browser,
      initialContext,
      initialPage: page,
      baseUrl,
      origin,
      viewportWidth: options.viewportWidth,
      viewportHeight: options.viewportHeight,
      probes,
      hasRegisteredRoles: metadata.roles.length > 0,
      roles,
      candidateRoutes: selection.candidateRoutes,
      desktopFallbackFullPath: desktopFallbackRoute?.fullPath ?? null,
      concurrency,
      deadlineAtMs,
      probeModals: options.probeModals,
      annotatedPages,
      shotDir,
      onGlossaryCheck: checkGlossary,
    });
    for (const issue of poolResult.issues) addIssue(issue.kind, issue.context, issue.detail);
    routeResults = poolResult.routeResults;
    consoleErrors.push(...poolResult.consoleErrors);
    pageErrors.push(...poolResult.pageErrors);
    externalRequests.push(...poolResult.externalRequests);
    failedRequests.push(...poolResult.failedRequests);
    screenshots = poolResult.screenshots;

    if (poolResult.timedOut) {
      throw new InspectTimeoutError(poolResult.timeoutError ?? "原型巡检总耗时已超过 --timeout-ms 上限");
    }

    const postCollector = attachPageListeners(page, origin);
    try {
      if (!poolResult.markChecked && annotatedPages.size > 0) {
        const target = [...routeResults.values()].find((item) => annotatedPages.has(item.page_name));
        if (target) {
          await navigateHash(page, probes, target.path, deadlineAtMs !== null ? clampTimeout(15_000, deadlineAtMs) : undefined);
          await auditMark(page, probes, annotatedPages, addIssue, deadlineAtMs !== null ? clampTimeout(10_000, deadlineAtMs) : undefined);
        }
      }
      await navigateHash(page, probes, "/__shitpm_nonexistent_route__", deadlineAtMs !== null ? clampTimeout(15_000, deadlineAtMs) : undefined);
      const notFoundAudit = await page.evaluate(probes.auditCurrentPageProbe);
      if (notFoundAudit.resultKind !== "404") {
        addIssue("not_found_missing", "not_found_fallback", '访问未注册路由未命中 404 结果页（data-result="404" 缺失）');
      }
      if (notFoundAudit.horizontalOverflow) {
        addIssue("horizontal_overflow", "not_found_fallback", `${options.viewportWidth}×${options.viewportHeight} 视口出现横向溢出`);
      }
    } finally {
      postCollector.detach();
      consoleErrors.push(...postCollector.consoleErrors);
      pageErrors.push(...postCollector.pageErrors);
      externalRequests.push(...postCollector.externalRequests);
      failedRequests.push(...postCollector.failedRequests);
    }

    for (const url of [...new Set(externalRequests)]) addIssue("external_request", "runtime", `出现外部网络请求：${url}`);
    for (const item of failedRequests) addIssue("network_error", "runtime", `HTTP ${item.status}: ${item.url}`);
    for (const item of consoleErrors) addIssue("console_error", item.context, item.text);
    for (const item of pageErrors) addIssue("page_error", item.context, item.text);

    const payload: InspectPayload = {
      ok: issues.length === 0,
      prototype_dir: prototypeDir,
      out_dir: outDir,
      is_partial: isPartial,
      slice: sliceMeta,
      initial_landing: { hash: initialHash },
      summary: {
        roles_tested: rolesTested,
        routes_registered: routesRegistered,
        console_errors: consoleErrors.length,
        page_errors: pageErrors.length,
        routes_audited: routeResults.size,
        issues_count: issues.length,
      },
      routes: [...routeResults.values()],
      issues,
      screenshots,
    };
    if (outDir && existsSync(outDir)) {
      writeFileSync(join(outDir, "report.json"), JSON.stringify(payload, null, 2), "utf8");
    }
    return { exitCode: issues.length === 0 ? 0 : 1, payload };
  } catch (err) {
    const isTimeout = err instanceof InspectTimeoutError || (deadlineAtMs !== null && Date.now() >= deadlineAtMs);
    if (isTimeout) {
      const msg = err instanceof InspectTimeoutError ? err.message : "原型巡检总耗时已超过 --timeout-ms 上限";
      const payload: InspectPayload = {
        ok: false,
        exit_reason: "inspect_timeout",
        error: msg,
        prototype_dir: prototypeDir,
        out_dir: outDir,
        is_partial: isPartial,
        slice: sliceMeta,
        initial_landing: { hash: initialHash },
        summary: {
          roles_tested: rolesTested,
          routes_registered: routesRegistered,
          console_errors: consoleErrors.length,
          page_errors: pageErrors.length,
          routes_audited: routeResults.size,
          issues_count: issues.length,
        },
        routes: [...routeResults.values()],
        issues,
        screenshots,
      };
      return { exitCode: 2, payload };
    }
    throw err;
  } finally {
    if (initialContext) await initialContext.close().catch(() => undefined);
    if (browser) await browser.close().catch(() => undefined);
    const activeServer = server;
    if (activeServer) await new Promise<void>((res) => activeServer.close(() => res()));
  }
}
