/**
 * 原型 7 合 1 编排核心共享类型、选项校验与反假绿范围计算（4.2.7 T-3 叶子模块，禁回指）。
 */

import type { PlaywrightLookupOptions } from "../inspect/playwright-loader-core.ts";

export const DEFAULT_TONE_AUDIT_TIMEOUT_MS = 60_000;
export const DEFAULT_TONE_VERIFY_TIMEOUT_MS = 120_000;

export const EXECUTION_SCOPES = ["full", "sliced", "skip-tone", "tone-only"] as const;
export type ExecutionScope = (typeof EXECUTION_SCOPES)[number];

export interface PrototypeScaffoldCheckOutcome {
  readonly exitCode: 0 | 1 | 2;
  readonly report: Readonly<Record<string, unknown>>;
}

export type PrototypeScaffoldChecker = (
  projectRoot: string,
  options: { readonly target: "prototype"; readonly module?: string | null; readonly skipConsistency?: boolean },
) => PrototypeScaffoldCheckOutcome;

export interface PrototypeVerifyAllOptions {
  readonly projectRoot: string;
  readonly toneScriptPath: string;
  readonly toneCacheDir: string;
  readonly scaffoldCheck: PrototypeScaffoldChecker;
  readonly module?: string | null;
  readonly extraRoutes?: readonly string[];
  readonly roles?: readonly string[] | null;
  readonly routes?: readonly string[] | null;
  readonly concurrency?: number | null;
  readonly timeoutMs?: number | null;
  readonly skipTone?: boolean;
  readonly toneOnly?: boolean;
  readonly toneAuditTimeoutMs?: number | null;
  readonly toneVerifyTimeoutMs?: number | null;
  readonly prototypeOnly?: boolean;
  readonly reviewPackDir?: string | null;
  readonly allViewports?: boolean;
  readonly motion?: boolean;
  readonly allowStaleWarn?: boolean;
  readonly baseEnv?: Readonly<Record<string, string | undefined>>;
  readonly playwrightLookup?: PlaywrightLookupOptions;
}

export interface VerifyAllSliceMeta {
  readonly module: string | null;
  readonly roles: readonly string[] | null;
  readonly routes: readonly string[] | null;
  readonly concurrency: number;
  readonly timeout_ms: number | null;
  readonly skip_tone: boolean;
  readonly tone_only: boolean;
  readonly tone_audit_timeout_ms: number;
  readonly tone_verify_timeout_ms: number;
  readonly motion: boolean;
}

export interface VerifyAllStep {
  readonly id: string;
  readonly name: string;
  readonly status: "passed" | "failed" | "skipped";
  readonly exit_code?: number;
  readonly seconds?: number;
  readonly error?: string;
  readonly reason?: string;
  readonly [extra: string]: unknown;
}

export interface VerifyAllResult {
  readonly exitCode: 0 | 1 | 2;
  readonly payload: Readonly<Record<string, unknown>>;
}

export function validateVerifyAllOptions(options: {
  readonly module?: string | null;
  readonly roles?: readonly string[] | null;
  readonly routes?: readonly string[] | null;
  readonly concurrency?: number | null;
  readonly timeoutMs?: number | null;
  readonly extraRoutes?: readonly string[];
  readonly skipTone?: boolean;
  readonly toneOnly?: boolean;
  readonly toneAuditTimeoutMs?: number | null;
  readonly toneVerifyTimeoutMs?: number | null;
  readonly prototypeOnly?: boolean;
  readonly reviewPackDir?: string | null;
  readonly allViewports?: boolean;
  readonly motion?: boolean;
  readonly allowStaleWarn?: boolean;
}): string | null {
  const skipTone = Boolean(options.skipTone);
  const toneOnly = Boolean(options.toneOnly);
  if (skipTone && toneOnly) {
    return "--skip-tone 与 --tone-only 互斥，不可同时传入";
  }
  if (skipTone) {
    const bad: string[] = [];
    if (options.reviewPackDir) bad.push("--review-pack-dir");
    if (options.allViewports) bad.push("--all-viewports");
    if (options.motion) bad.push("--motion");
    if (bad.length > 0) return `--skip-tone 与 ${bad.join("、")} 互斥，不可同时传入`;
  }
  if (toneOnly) {
    const bad: string[] = [];
    if (options.module) bad.push("--module");
    if (options.roles && options.roles.length > 0) bad.push("--role");
    if (options.routes && options.routes.length > 0) bad.push("--routes");
    if (options.concurrency !== undefined && options.concurrency !== null) bad.push("--concurrency");
    if (options.timeoutMs !== undefined && options.timeoutMs !== null) bad.push("--timeout-ms");
    if (options.extraRoutes && options.extraRoutes.length > 0) bad.push("--extra-routes");
    if (options.allowStaleWarn) bad.push("--allow-stale-warn");
    if (options.prototypeOnly) bad.push("--prototype-only");
    if (bad.length > 0) return `--tone-only 与 ${bad.join("、")} 互斥，不可同时传入`;
  }
  if (
    options.concurrency !== undefined &&
    options.concurrency !== null &&
    (!Number.isSafeInteger(options.concurrency) || options.concurrency < 1 || options.concurrency > 4)
  ) {
    return `--concurrency 必须为 1..4 整数，收到：${String(options.concurrency)}`;
  }
  if (
    options.timeoutMs !== undefined &&
    options.timeoutMs !== null &&
    (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 5_000)
  ) {
    return `--timeout-ms 必须为 >= 5000 整数，收到：${String(options.timeoutMs)}`;
  }
  if (
    options.toneAuditTimeoutMs !== undefined &&
    options.toneAuditTimeoutMs !== null &&
    (!Number.isSafeInteger(options.toneAuditTimeoutMs) || options.toneAuditTimeoutMs <= 0)
  ) {
    return `--tone-audit-timeout-ms 必须为正整数，收到：${String(options.toneAuditTimeoutMs)}`;
  }
  if (
    options.toneVerifyTimeoutMs !== undefined &&
    options.toneVerifyTimeoutMs !== null &&
    (!Number.isSafeInteger(options.toneVerifyTimeoutMs) || options.toneVerifyTimeoutMs <= 0)
  ) {
    return `--tone-verify-timeout-ms 必须为正整数，收到：${String(options.toneVerifyTimeoutMs)}`;
  }
  return null;
}

export interface ResolvedExecutionScope {
  readonly isPartial: boolean;
  readonly isSliced: boolean;
  readonly executionScope: ExecutionScope;
  readonly partialReasons: readonly string[];
  readonly slice: VerifyAllSliceMeta;
}

export function resolveExecutionScope(options: PrototypeVerifyAllOptions): ResolvedExecutionScope {
  const mod = options.module ?? null;
  const roles = options.roles && options.roles.length > 0 ? options.roles : null;
  const routes = options.routes && options.routes.length > 0 ? options.routes : null;
  const skipTone = Boolean(options.skipTone);
  const toneOnly = Boolean(options.toneOnly);
  const isSliced = Boolean(mod || roles || routes);
  const partialReasons: string[] = [];
  if (toneOnly) partialReasons.push("tone-only");
  if (skipTone) partialReasons.push("skip-tone");
  if (mod) partialReasons.push(`module:${mod}`);
  if (roles) partialReasons.push(`role:${roles.join(",")}`);
  if (routes) partialReasons.push(`routes:${routes.join(",")}`);
  // 固定优先级：tone-only > skip-tone > sliced > full
  const executionScope: ExecutionScope = toneOnly
    ? "tone-only"
    : skipTone
      ? "skip-tone"
      : isSliced
        ? "sliced"
        : "full";
  return {
    isPartial: executionScope !== "full",
    isSliced,
    executionScope,
    partialReasons,
    slice: {
      module: mod,
      roles,
      routes,
      concurrency: options.concurrency ?? 1,
      timeout_ms: options.timeoutMs ?? null,
      skip_tone: skipTone,
      tone_only: toneOnly,
      tone_audit_timeout_ms: options.toneAuditTimeoutMs ?? DEFAULT_TONE_AUDIT_TIMEOUT_MS,
      tone_verify_timeout_ms: options.toneVerifyTimeoutMs ?? DEFAULT_TONE_VERIFY_TIMEOUT_MS,
      motion: Boolean(options.motion),
    },
  };
}
