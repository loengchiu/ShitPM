/**
 * `prototype-inspect` 切片过滤、受控并发任务池与超时预算核心（4.2.7 T-2）。
 */

import { join } from "node:path";
import { auditMark, navigateHash, probePortalDialogs, RoleSwitchError, switchRoleUi, waitForRouteSettle, type AddIssueFn } from "./browser-core.ts";
import type {
  PlaywrightBrowser,
  PlaywrightConsoleMessage,
  PlaywrightContext,
  PlaywrightPage,
  PlaywrightRequest,
  PlaywrightResponse,
} from "./playwright-loader-core.ts";
import type { BrowserProbesModule, NormalizedRouteRecord, RoleRecord } from "./probe-types.ts";
import { normalizeRoutePath, sanitizeFileSlug } from "./server-core.ts";

export interface ResolvedRoute extends NormalizedRouteRecord {
  readonly fullPath: string;
  readonly pathOnly: string;
}

export interface InspectSliceMeta {
  readonly module: string | null;
  readonly roles: readonly string[] | null;
  readonly routes: readonly string[] | null;
  readonly concurrency: number;
  readonly timeout_ms: number | null;
}

export interface WorkerIssue {
  readonly kind: string;
  readonly context: string;
  readonly detail: string;
}

export interface WorkerRouteResult {
  readonly path: string;
  readonly title: string;
  readonly page_name: string;
  readonly modals_probed: readonly string[];
  readonly result_kind?: string;
}

export class InspectTimeoutError extends Error {
  readonly code = "inspect_timeout";
  constructor(message: string) {
    super(message);
    this.name = "InspectTimeoutError";
  }
}

export function assertNotTimedOut(deadlineAtMs: number | null): void {
  if (deadlineAtMs !== null && Date.now() >= deadlineAtMs) {
    throw new InspectTimeoutError("原型巡检总耗时已超过 --timeout-ms 上限");
  }
}

export function clampTimeout(defaultMs: number, deadlineAtMs: number | null): number {
  if (deadlineAtMs === null) return defaultMs;
  const remaining = deadlineAtMs - Date.now();
  if (remaining <= 0) throw new InspectTimeoutError("原型巡检总耗时已超过 --timeout-ms 上限");
  return Math.min(defaultMs, Math.max(1, remaining));
}

export function filterRoles(
  allRoles: readonly RoleRecord[],
  requestedRoles: readonly string[] | null | undefined,
): { readonly ok: true; readonly roles: readonly RoleRecord[] } | { readonly ok: false; readonly error: string } {
  if (!requestedRoles || requestedRoles.length === 0) return { ok: true, roles: allRoles };
  const missing: string[] = [];
  const matchedKeys = new Set<string>();
  for (const token of requestedRoles) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    const hit = allRoles.find((r) => r.key === trimmed || r.name === trimmed);
    if (!hit) missing.push(trimmed);
    else matchedKeys.add(hit.key);
  }
  if (missing.length > 0) return { ok: false, error: `未知角色（未在原型注册）：${missing.join("、")}` };
  const filtered = allRoles.filter((r) => matchedKeys.has(r.key));
  return filtered.length > 0 ? { ok: true, roles: filtered } : { ok: false, error: "按 --role 过滤后无可执行角色" };
}

export function resolveRouteSelection(
  allRegisteredRoutes: readonly ResolvedRoute[],
  scopedRoutes: readonly ResolvedRoute[],
  requestedRoutes: readonly string[] | null | undefined,
  extraRoutes: readonly string[],
):
  | { readonly ok: true; readonly registeredSlice: readonly ResolvedRoute[]; readonly candidateRoutes: readonly ResolvedRoute[] }
  | { readonly ok: false; readonly error: string } {
  const unknown: string[] = [];
  const baseRoutes: ResolvedRoute[] = [];
  const seenBase = new Set<string>();

  if (requestedRoutes && requestedRoutes.length > 0) {
    const requestedPathSet = new Set<string>();
    for (const raw of requestedRoutes) {
      const norm = normalizeRoutePath(raw);
      if (allRegisteredRoutes.some((r) => r.pathOnly === norm.pathOnly)) requestedPathSet.add(norm.pathOnly);
      else unknown.push(raw);
    }
    for (const route of allRegisteredRoutes) {
      if (requestedPathSet.has(route.pathOnly) && !seenBase.has(route.fullPath)) {
        seenBase.add(route.fullPath);
        baseRoutes.push(route);
      }
    }
  } else {
    for (const route of scopedRoutes) {
      if (!seenBase.has(route.fullPath)) {
        seenBase.add(route.fullPath);
        baseRoutes.push(route);
      }
    }
  }

  const extraEntries: ResolvedRoute[] = [];
  for (const raw of extraRoutes) {
    const norm = normalizeRoutePath(raw);
    const def = allRegisteredRoutes.find((item) => item.pathOnly === norm.pathOnly);
    if (!def) {
      unknown.push(raw);
      continue;
    }
    extraEntries.push({
      path: norm.pathOnly,
      fullPath: norm.fullPath,
      pathOnly: norm.pathOnly,
      title: def.title || norm.fullPath,
      page: def.page,
      menu: Boolean(def.menu),
      module: def.module,
      roles: def.roles,
      pinned: Boolean(def.pinned),
      mode: def.mode,
      shell: def.shell,
      mobile: Boolean(def.mobile),
      inspectPath: "",
      sampleQuery: "",
    });
  }
  if (unknown.length > 0) {
    return { ok: false, error: `未知路由（未在原型注册）：${[...new Set(unknown)].join("、")}` };
  }

  const candidateRoutes: ResolvedRoute[] = [];
  const seenCandidate = new Set<string>();
  for (const item of [...baseRoutes, ...extraEntries]) {
    if (!seenCandidate.has(item.fullPath)) {
      seenCandidate.add(item.fullPath);
      candidateRoutes.push(item);
    }
  }
  return { ok: true, registeredSlice: baseRoutes, candidateRoutes };
}

export interface PageEventCollector {
  readonly consoleErrors: Array<{ context: string; text: string }>;
  readonly pageErrors: Array<{ context: string; text: string }>;
  readonly externalRequests: string[];
  readonly failedRequests: Array<{ status: number; url: string }>;
  detach(): void;
}

export function attachPageListeners(page: PlaywrightPage, origin: string): PageEventCollector {
  const consoleErrors: Array<{ context: string; text: string }> = [];
  const pageErrors: Array<{ context: string; text: string }> = [];
  const externalRequests: string[] = [];
  const failedRequests: Array<{ status: number; url: string }> = [];
  const onConsole = (msg: PlaywrightConsoleMessage): void => {
    if (msg.type() === "error") consoleErrors.push({ context: page.url(), text: msg.text() });
  };
  const onPageError = (err: Error): void => {
    pageErrors.push({ context: page.url(), text: err.message || String(err) });
  };
  const onRequest = (req: PlaywrightRequest): void => {
    const url = req.url();
    if (/^(data|blob|about):/.test(url)) return;
    try {
      if (new URL(url).origin !== origin) externalRequests.push(url);
    } catch (err) {
      if (!(err instanceof TypeError)) throw err;
    }
  };
  const onResponse = (res: PlaywrightResponse): void => {
    if (res.status() >= 400) failedRequests.push({ status: res.status(), url: res.url() });
  };
  page.on("console", onConsole);
  page.on("pageerror", onPageError);
  page.on("request", onRequest);
  page.on("response", onResponse);
  return {
    consoleErrors,
    pageErrors,
    externalRequests,
    failedRequests,
    detach(): void {
      page.off("console", onConsole);
      page.off("pageerror", onPageError);
      page.off("request", onRequest);
      page.off("response", onResponse);
    },
  };
}

interface OrderedRecord<T> {
  readonly roleIndex: number;
  readonly routeIndex: number;
  readonly item: T;
}

export interface TaskPoolParams {
  readonly browser: PlaywrightBrowser;
  readonly initialContext: PlaywrightContext;
  readonly initialPage: PlaywrightPage;
  readonly baseUrl: string;
  readonly origin: string;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly probes: BrowserProbesModule;
  readonly hasRegisteredRoles: boolean;
  readonly roles: readonly RoleRecord[];
  readonly candidateRoutes: readonly ResolvedRoute[];
  readonly desktopFallbackFullPath: string | null;
  readonly concurrency: number;
  readonly deadlineAtMs: number | null;
  readonly probeModals: boolean;
  readonly annotatedPages: ReadonlySet<string>;
  readonly shotDir: string | null;
  readonly onGlossaryCheck: (routePath: string, text: string, source: string, addIssue: AddIssueFn) => void;
}

export interface TaskPoolResult {
  readonly issues: WorkerIssue[];
  readonly routeResults: Map<string, WorkerRouteResult>;
  readonly consoleErrors: Array<{ context: string; text: string }>;
  readonly pageErrors: Array<{ context: string; text: string }>;
  readonly externalRequests: string[];
  readonly failedRequests: Array<{ status: number; url: string }>;
  readonly screenshots: string[];
  readonly markChecked: boolean;
  readonly timedOut: boolean;
  readonly timeoutError?: string;
}

export async function runInspectTaskPool(params: TaskPoolParams): Promise<TaskPoolResult> {
  const tasks: Array<{ roleIndex: number; routeIndex: number; role: RoleRecord; routeItem: ResolvedRoute }> = [];
  for (let roleIndex = 0; roleIndex < params.roles.length; roleIndex += 1) {
    const role = params.roles[roleIndex];
    if (!role) continue;
    for (let routeIndex = 0; routeIndex < params.candidateRoutes.length; routeIndex += 1) {
      const routeItem = params.candidateRoutes[routeIndex];
      if (routeItem) tasks.push({ roleIndex, routeIndex, role, routeItem });
    }
  }
  const workerCount = tasks.length === 0 ? 0 : Math.min(Math.max(1, params.concurrency), tasks.length);
  const orderedIssues: OrderedRecord<WorkerIssue>[] = [];
  const orderedRoutes: OrderedRecord<WorkerRouteResult>[] = [];
  const allConsoleErrors: Array<{ context: string; text: string }> = [];
  const allPageErrors: Array<{ context: string; text: string }> = [];
  const allExternalRequests: string[] = [];
  const allFailedRequests: Array<{ status: number; url: string }> = [];
  const allScreenshots: string[] = [];
  const failedRoles = new Set<string>();
  const markState = { claimed: false, checked: false };
  const timeoutState = { timedOut: false, message: "" };
  let nextIdx = 0;

  const optBudget = (defaultMs: number): number | undefined =>
    params.deadlineAtMs !== null ? clampTimeout(defaultMs, params.deadlineAtMs) : undefined;

  const runWorker = async (workerId: number): Promise<void> => {
    let borrowed = workerId === 0;
    let context: PlaywrightContext | null = borrowed ? params.initialContext : null;
    let page: PlaywrightPage | null = borrowed ? params.initialPage : null;
    let collector: PageEventCollector | null = null;
    let currentRoleKey: string | null = null;

    const flushCollector = (): void => {
      if (!collector) return;
      collector.detach();
      allConsoleErrors.push(...collector.consoleErrors);
      allPageErrors.push(...collector.pageErrors);
      allExternalRequests.push(...collector.externalRequests);
      allFailedRequests.push(...collector.failedRequests);
      collector = null;
    };
    const ensureContext = async (): Promise<PlaywrightPage> => {
      if (context && page && collector) return page;
      flushCollector();
      if (!borrowed && context) await context.close().catch(() => undefined);
      borrowed = false;
      context = await params.browser.newContext({ viewport: { width: params.viewportWidth, height: params.viewportHeight } });
      page = await context.newPage();
      collector = attachPageListeners(page, params.origin);
      await page.goto(params.baseUrl, { waitUntil: "load", timeout: clampTimeout(20_000, params.deadlineAtMs) });
      await waitForRouteSettle(page, params.probes, clampTimeout(15_000, params.deadlineAtMs));
      currentRoleKey = null;
      return page;
    };

    try {
      if (borrowed && page) collector = attachPageListeners(page, params.origin);
      else await ensureContext();

      while (!timeoutState.timedOut) {
        const task = tasks[nextIdx++];
        if (!task) break;
        if (failedRoles.has(task.role.key)) continue;
        try {
          assertNotTimedOut(params.deadlineAtMs);
          const activePage = await ensureContext();
          const pushIssue: AddIssueFn = (kind, contextLabel, detail) => {
            orderedIssues.push({ roleIndex: task.roleIndex, routeIndex: task.routeIndex, item: { kind, context: contextLabel, detail } });
          };
          if (params.hasRegisteredRoles && currentRoleKey !== task.role.key) {
            try {
              await switchRoleUi(activePage, params.probes, task.role, params.desktopFallbackFullPath, optBudget(15_000));
              currentRoleKey = task.role.key;
            } catch (err) {
              if (err instanceof InspectTimeoutError) throw err;
              if (params.deadlineAtMs !== null && Date.now() >= params.deadlineAtMs) {
                throw new InspectTimeoutError("原型巡检总耗时已超过 --timeout-ms 上限");
              }
              const code = err instanceof RoleSwitchError ? err.code : "role_switch_missing";
              pushIssue(code, `role_switch -> ${task.role.name}`, err instanceof Error ? err.message : String(err));
              failedRoles.add(task.role.key);
              continue;
            }
          }
          assertNotTimedOut(params.deadlineAtMs);
          const routeContext = `${task.role.name} -> ${task.routeItem.fullPath}`;
          await navigateHash(activePage, params.probes, task.routeItem.fullPath, optBudget(15_000));
          const audit = await activePage.evaluate(params.probes.auditCurrentPageProbe);
          const expectedAllowed = !task.routeItem.roles || task.routeItem.roles.includes(task.role.key);
          if (audit.horizontalOverflow) {
            pushIssue("horizontal_overflow", routeContext, `${params.viewportWidth}×${params.viewportHeight} 视口出现横向溢出`);
          }
          if (!expectedAllowed) {
            if (audit.resultKind !== "403") {
              pushIssue("auth_not_blocked", routeContext, '无权限角色访问受限路由未触发 403 结果页（data-result="403" 缺失）');
            }
            if (params.shotDir) {
              const filePath = join(params.shotDir, `issue-auth-${sanitizeFileSlug(task.role.key)}-${sanitizeFileSlug(task.routeItem.fullPath)}.png`);
              await activePage.screenshot({ path: filePath, fullPage: true });
              allScreenshots.push(filePath);
            }
            continue;
          }
          if (audit.resultKind === "403") {
            pushIssue("unexpected_403", routeContext, "有权限角色访问路由意外出现 403 拦截");
            continue;
          }
          if (audit.resultKind === "empty" || audit.resultKind === "param-missing") {
            orderedRoutes.push({
              roleIndex: task.roleIndex,
              routeIndex: task.routeIndex,
              item: { path: task.routeItem.fullPath, title: task.routeItem.title, page_name: audit.pageName, modals_probed: [], result_kind: audit.resultKind },
            });
            continue;
          }
          params.onGlossaryCheck(task.routeItem.fullPath, task.routeItem.title, "路由标题", pushIssue);
          params.onGlossaryCheck(task.routeItem.fullPath, await activePage.evaluate(params.probes.visiblePageTextProbe), "页面可见文案", pushIssue);
          if (!markState.claimed && params.annotatedPages.size > 0) {
            markState.claimed = true;
            if (await auditMark(activePage, params.probes, params.annotatedPages, pushIssue, optBudget(10_000))) markState.checked = true;
            else markState.claimed = false;
          }
          const probed = params.probeModals && audit.resultKind !== "404"
            ? await probePortalDialogs(activePage, params.probes, routeContext, pushIssue, optBudget(15_000))
            : [];
          orderedRoutes.push({
            roleIndex: task.roleIndex,
            routeIndex: task.routeIndex,
            item: { path: task.routeItem.fullPath, title: task.routeItem.title, page_name: audit.pageName, modals_probed: probed },
          });
        } catch (err) {
          if (err instanceof InspectTimeoutError || (params.deadlineAtMs !== null && Date.now() >= params.deadlineAtMs)) {
            timeoutState.timedOut = true;
            timeoutState.message = err instanceof InspectTimeoutError ? err.message : "原型巡检总耗时已超过 --timeout-ms 上限";
            break;
          }
          flushCollector();
          if (!borrowed && context) await context.close().catch(() => undefined);
          borrowed = false;
          context = null;
          page = null;
          currentRoleKey = null;
          throw err;
        }
      }
    } finally {
      flushCollector();
      if (!borrowed && context) await context.close().catch(() => undefined);
    }
  };

  await Promise.all(Array.from({ length: workerCount }, (_, idx) => runWorker(idx)));
  const cmp = (a: OrderedRecord<unknown>, b: OrderedRecord<unknown>): number =>
    a.roleIndex !== b.roleIndex ? a.roleIndex - b.roleIndex : a.routeIndex - b.routeIndex;
  orderedIssues.sort(cmp);
  orderedRoutes.sort(cmp);
  const routeResults = new Map<string, WorkerRouteResult>();
  for (const entry of orderedRoutes) {
    if (!routeResults.has(entry.item.path)) routeResults.set(entry.item.path, entry.item);
  }
  return {
    issues: orderedIssues.map((e) => e.item),
    routeResults,
    consoleErrors: allConsoleErrors,
    pageErrors: allPageErrors,
    externalRequests: allExternalRequests,
    failedRequests: allFailedRequests,
    screenshots: [...new Set(allScreenshots)].sort(),
    markChecked: markState.checked,
    timedOut: timeoutState.timedOut,
    timeoutError: timeoutState.timedOut ? timeoutState.message : undefined,
  };
}
