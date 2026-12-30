/**
 * `stage-verify` 参数校验、聚合器直调分发与总编排核心（迁自 scripts/python/stage-verify.py）。
 *
 * 进程内直调 Design / PRD / Prototype 三大聚合器，零子进程套娃，
 * 同时支持依赖注入 `aggregators` 供纯内存单测注入受控桩。
 */

import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { runDesignReviewCheck } from "../../design/index.ts";
import { isDirPath, resolveExitCode, type ExitCode } from "../../lib/index.ts";
import { runPrdReviewCheck } from "../../prd/index.ts";
import { runPrototypeVerifyAll, validateVerifyAllOptions } from "../../prototype/index.ts";
import { runScaffoldCheck } from "../scaffold/report-core.ts";
import { normalizePrototypeStage, normalizeReportStage } from "./normalize-core.ts";
import {
  CANONICAL_TARGETS,
  isVerifyTarget,
  makeStageItem,
  type AggregatorCallResult,
  type StageAggregators,
  type StageInfo,
  type StageItem,
  type StageVerifyOptions,
  type StageVerifyResult,
  type VerifyStage,
  type VerifyTarget,
} from "./types-core.ts";

export type ParseTargetsResult =
  | { readonly ok: true; readonly targets: readonly VerifyTarget[] }
  | { readonly ok: false; readonly error: string };

export function parseTargets(
  stage: VerifyStage,
  rawTargets: readonly string[] | null | undefined,
): ParseTargetsResult {
  if (stage !== "fix") {
    if (rawTargets !== undefined && rawTargets !== null && rawTargets.length > 0) {
      return {
        ok: false,
        error: `--targets 仅可在 --stage fix 时使用，当前 --stage=${stage}`,
      };
    }
    if (stage === "all") {
      return { ok: true, targets: [...CANONICAL_TARGETS] };
    }
    if (stage === "design" || stage === "prd" || stage === "prototype") {
      return { ok: true, targets: [stage] };
    }
    return { ok: false, error: `未知阶段：${String(stage)}` };
  }

  if (!rawTargets || rawTargets.length === 0) {
    return {
      ok: false,
      error: "--stage fix 必须显式指定 --targets <design,prd,prototype>（例如 --targets design,prd）",
    };
  }

  const parsed = new Set<VerifyTarget>();
  for (const chunk of rawTargets) {
    const parts = chunk.split(",").map((p) => p.trim());
    if (parts.length === 0 || parts.some((p) => p === "")) {
      return {
        ok: false,
        error: `--targets 包含空项：${JSON.stringify(chunk)}；允许值为 design、prd、prototype`,
      };
    }
    for (const item of parts) {
      if (!isVerifyTarget(item)) {
        return {
          ok: false,
          error: `--targets 包含未知目标：${JSON.stringify(item)}；允许值为 design、prd、prototype`,
        };
      }
      parsed.add(item);
    }
  }

  if (parsed.size === 0) {
    return {
      ok: false,
      error: "--stage fix 必须至少指定一个有效目标（design、prd、prototype）",
    };
  }

  const ordered = CANONICAL_TARGETS.filter((t) => parsed.has(t));
  return { ok: true, targets: ordered };
}

export function validateCrossStageArgs(
  options: StageVerifyOptions,
  targets: readonly VerifyTarget[],
): string | null {
  if (options.requireCurrentFormat && !targets.includes("design")) {
    return "--require-current-format 仅适用于包含 design 目标的检查";
  }
  if (options.strictPending && !targets.includes("design")) {
    return "--strict-pending 仅适用于包含 design 目标的检查";
  }
  if (options.module !== undefined && options.module !== null && !options.module.trim()) {
    return "--module 不能为空白；请传入有效模块名";
  }

  const prdFlags: string[] = [];
  if (options.prdFile !== undefined && options.prdFile !== null) prdFlags.push("--prd-file");
  if (options.iteration !== undefined && options.iteration !== null) prdFlags.push("--iteration");
  if (options.scopeKind !== undefined && options.scopeKind !== null) prdFlags.push("--scope-kind");
  if (prdFlags.length > 0 && !targets.includes("prd")) {
    return `${prdFlags.join(", ")} 仅适用于包含 prd 目标的检查`;
  }

  const protoFlags: string[] = [];
  if (options.extraRoutes !== undefined && options.extraRoutes !== null) {
    protoFlags.push("--extra-routes");
  }
  if (options.roles !== undefined && options.roles !== null) protoFlags.push("--role");
  if (options.routes !== undefined && options.routes !== null) protoFlags.push("--routes");
  if (options.concurrency !== undefined && options.concurrency !== null) {
    protoFlags.push("--concurrency");
  }
  if (options.timeoutMs !== undefined && options.timeoutMs !== null) protoFlags.push("--timeout-ms");
  if (options.skipTone) protoFlags.push("--skip-tone");
  if (options.toneOnly) protoFlags.push("--tone-only");
  if (options.toneAuditTimeoutMs !== undefined && options.toneAuditTimeoutMs !== null) {
    protoFlags.push("--tone-audit-timeout-ms");
  }
  if (options.toneVerifyTimeoutMs !== undefined && options.toneVerifyTimeoutMs !== null) {
    protoFlags.push("--tone-verify-timeout-ms");
  }
  if (options.prototypeOnly) protoFlags.push("--prototype-only");
  if (options.reviewPackDir !== undefined && options.reviewPackDir !== null) {
    protoFlags.push("--review-pack-dir");
  }
  if (options.allViewports) protoFlags.push("--all-viewports");
  if (options.motion) protoFlags.push("--motion");
  if (protoFlags.length > 0 && !targets.includes("prototype")) {
    return `${protoFlags.join(", ")} 仅适用于包含 prototype 目标的检查`;
  }

  const parseCsvFlag = (
    raw: string | null | undefined,
    flag: string,
  ): { readonly ok: true; readonly data: string[] | null } | { readonly ok: false; readonly error: string } => {
    if (raw === undefined || raw === null) return { ok: true, data: null };
    const items = raw.split(",").map((s) => s.trim()).filter(Boolean);
    if (items.length === 0) return { ok: false, error: `${flag} 不能为空白或仅含逗号；请传入有效列表` };
    return { ok: true, data: items };
  };
  const rolesParsed = parseCsvFlag(options.roles, "--role");
  if (!rolesParsed.ok) return rolesParsed.error;
  const routesParsed = parseCsvFlag(options.routes, "--routes");
  if (!routesParsed.ok) return routesParsed.error;
  const extraParsed = parseCsvFlag(options.extraRoutes, "--extra-routes");
  if (!extraParsed.ok) return extraParsed.error;

  if (targets.includes("prototype")) {
    const mutexErr = validateVerifyAllOptions({
      module: options.module ?? null,
      roles: rolesParsed.data,
      routes: routesParsed.data,
      concurrency: options.concurrency ?? null,
      timeoutMs: options.timeoutMs ?? null,
      extraRoutes: extraParsed.data ?? undefined,
      skipTone: options.skipTone,
      toneOnly: options.toneOnly,
      toneAuditTimeoutMs: options.toneAuditTimeoutMs ?? null,
      toneVerifyTimeoutMs: options.toneVerifyTimeoutMs ?? null,
      prototypeOnly: options.prototypeOnly,
      reviewPackDir: options.reviewPackDir ?? null,
      allViewports: options.allViewports,
      motion: options.motion,
      allowStaleWarn: options.allowStaleWarn,
    });
    if (mutexErr !== null) return mutexErr;
  }
  return null;
}

type RootValidationResult =
  | { readonly ok: true; readonly root: string }
  | { readonly ok: false; readonly error: string };

function validateProjectRoot(projectRootStr: string): RootValidationResult {
  if (!projectRootStr || !projectRootStr.trim()) {
    return { ok: false, error: `项目根目录不存在：${projectRootStr}` };
  }
  let existsDir = false;
  try {
    existsDir = isDirPath(projectRootStr);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `项目根目录不可读：${projectRootStr}（${msg}）` };
  }
  if (!existsDir) {
    return { ok: false, error: `项目根目录不存在或不是目录：${projectRootStr}` };
  }
  try {
    readdirSync(projectRootStr);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `项目根目录不可读：${projectRootStr}（${msg}）` };
  }
  return { ok: true, root: resolve(projectRootStr) };
}

function makeErrorResult(
  stage: VerifyStage,
  projectRootStr: string,
  code: string,
  reason: string,
  targets: readonly VerifyTarget[] = [],
): StageVerifyResult {
  const err = makeStageItem(stage, "tool_error", "stage-verify", code, projectRootStr || ".", reason);
  return {
    ok: false,
    exit_code: 2,
    stage,
    targets,
    project_root: projectRootStr,
    is_partial: false,
    execution_scope: "full",
    partial_reasons: [],
    summary: { ok: 0, red: 0, risk: 0, skipped: 0, tool_errors: 1 },
    stages: {},
    failures: [],
    risks: [],
    tool_errors: [err],
  };
}

function defaultDesignCall(projectRoot: string, options: StageVerifyOptions): AggregatorCallResult {
  const report = runDesignReviewCheck(projectRoot, {
    requireCurrentFormat: Boolean(options.requireCurrentFormat),
    strictPending: Boolean(options.strictPending),
    module: options.module ?? null,
  });
  return {
    exitCode: report.exit_code,
    payload: report,
    sourceName: "design-review-check.ts",
  };
}

function defaultPrdCall(projectRoot: string, options: StageVerifyOptions): AggregatorCallResult {
  const report = runPrdReviewCheck({
    projectRoot,
    module: options.module ?? null,
    prdFile: options.prdFile ?? null,
    iteration: options.iteration ?? null,
    scopeKind: options.scopeKind ?? null,
    allowStaleWarn: Boolean(options.allowStaleWarn),
    baseEnv: options.baseEnv,
  });
  return {
    exitCode: report.exit_code,
    payload: report,
    sourceName: "prd-review-check.ts",
  };
}

async function defaultPrototypeCall(
  projectRoot: string,
  options: StageVerifyOptions,
): Promise<AggregatorCallResult> {
  if (!options.toneScriptPath || !options.toneCacheDir) {
    return {
      exitCode: 2,
      payload: {
        ok: false,
        exit_reason: "missing_tone_config",
        error: "缺少 toneScriptPath 或 toneCacheDir 配置",
      },
      sourceName: "prototype-verify-all.ts",
    };
  }
  const extraRaw = options.extraRoutes ?? "";
  const extraRoutes = extraRaw
    ? extraRaw.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const roles = options.roles
    ? options.roles.split(",").map((s) => s.trim()).filter(Boolean)
    : null;
  const routes = options.routes
    ? options.routes.split(",").map((s) => s.trim()).filter(Boolean)
    : null;
  const result = await runPrototypeVerifyAll({
    projectRoot,
    toneScriptPath: options.toneScriptPath,
    toneCacheDir: options.toneCacheDir,
    scaffoldCheck: (root, opts) => {
      const out = runScaffoldCheck(root, {
        target: opts.target,
        module: opts.module ?? null,
        skipConsistency: opts.skipConsistency,
      });
      return { exitCode: out.exitCode, report: out.report };
    },
    module: options.module ?? null,
    extraRoutes,
    roles,
    routes,
    concurrency: options.concurrency ?? null,
    timeoutMs: options.timeoutMs ?? null,
    skipTone: Boolean(options.skipTone),
    toneOnly: Boolean(options.toneOnly),
    toneAuditTimeoutMs: options.toneAuditTimeoutMs ?? null,
    toneVerifyTimeoutMs: options.toneVerifyTimeoutMs ?? null,
    prototypeOnly: Boolean(options.prototypeOnly),
    reviewPackDir: options.reviewPackDir ?? null,
    allViewports: Boolean(options.allViewports),
    motion: Boolean(options.motion),
    allowStaleWarn: Boolean(options.allowStaleWarn),
    baseEnv: options.baseEnv,
    playwrightLookup: options.playwrightLookup,
  });
  return {
    exitCode: result.exitCode,
    payload: result.payload,
    sourceName: "prototype-verify-all.ts",
  };
}

export async function runStageVerify(
  options: StageVerifyOptions,
  aggregators: StageAggregators = {},
): Promise<StageVerifyResult> {
  const parsedTargets = parseTargets(options.stage, options.targets);
  if (!parsedTargets.ok) {
    return makeErrorResult(options.stage, options.projectRoot, "invalid_targets", parsedTargets.error);
  }
  const targets = parsedTargets.targets;

  const crossErr = validateCrossStageArgs(options, targets);
  if (crossErr !== null) {
    return makeErrorResult(
      options.stage,
      options.projectRoot,
      "invalid_stage_option",
      crossErr,
      targets,
    );
  }

  const rootRes = validateProjectRoot(options.projectRoot);
  if (!rootRes.ok) {
    return makeErrorResult(
      options.stage,
      options.projectRoot,
      "invalid_project_root",
      rootRes.error,
      targets,
    );
  }
  const projectRoot = rootRes.root;

  const stagesOut: Record<string, StageInfo> = {};
  const allReds: StageItem[] = [];
  const allRisks: StageItem[] = [];
  const allToolErrors: StageItem[] = [];
  const rawMap: Record<string, unknown> = {};

  let totalOk = 0;
  let totalSkipped = 0;
  let anyExit2 = false;
  let anyExit1 = false;

  for (const target of targets) {
    let callRes: AggregatorCallResult;
    try {
      if (target === "design") {
        callRes = await (aggregators.design ?? defaultDesignCall)(projectRoot, options);
      } else if (target === "prd") {
        callRes = await (aggregators.prd ?? defaultPrdCall)(projectRoot, options);
      } else {
        callRes = await (aggregators.prototype ?? defaultPrototypeCall)(projectRoot, options);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      callRes = {
        exitCode: 2,
        payload: { ok: false, exit_reason: "aggregator_exception", error: msg },
        sourceName: `${target}-aggregator`,
      };
    }

    const normalized =
      target === "prototype"
        ? normalizePrototypeStage(
            callRes.sourceName,
            projectRoot,
            callRes.payload,
            callRes.exitCode,
            callRes.stderr ?? "",
          )
        : normalizeReportStage(
            target,
            callRes.sourceName,
            projectRoot,
            callRes.payload,
            callRes.exitCode,
            callRes.stderr ?? "",
          );

    stagesOut[target] = normalized.stageInfo;
    allReds.push(...normalized.reds);
    allRisks.push(...normalized.risks);
    allToolErrors.push(...normalized.toolErrors);
    rawMap[target] = normalized.rawPayload;

    totalOk += normalized.stageInfo.summary.ok;
    totalSkipped += normalized.stageInfo.summary.skipped;
    if (normalized.stageInfo.exit_code === 2) {
      anyExit2 = true;
    } else if (normalized.stageInfo.exit_code === 1) {
      anyExit1 = true;
    }
  }

  const overallExit: ExitCode = resolveExitCode({
    hasToolError: anyExit2 || allToolErrors.length > 0,
    hasBusinessFailure: anyExit1 || allReds.length > 0,
  });

  const partialStages = Object.values(stagesOut).filter((s) => s.is_partial === true);
  const isPartial = partialStages.length > 0;
  const scopePriority = (scope: string | undefined): number =>
    scope === "tone-only" ? 3 : scope === "skip-tone" ? 2 : scope === "sliced" ? 1 : 0;
  let executionScope = "full";
  const partialReasons: string[] = [];
  for (const ps of partialStages) {
    if (ps.execution_scope && scopePriority(ps.execution_scope) > scopePriority(executionScope)) {
      executionScope = ps.execution_scope;
    }
    for (const r of ps.partial_reasons ?? []) {
      if (!partialReasons.includes(r)) partialReasons.push(r);
    }
  }

  const result: StageVerifyResult = {
    ok: overallExit === 0,
    exit_code: overallExit,
    stage: options.stage,
    targets,
    project_root: projectRoot,
    is_partial: isPartial,
    execution_scope: executionScope,
    partial_reasons: partialReasons,
    summary: {
      ok: totalOk,
      red: allReds.length,
      risk: allRisks.length,
      skipped: totalSkipped,
      tool_errors: allToolErrors.length,
    },
    stages: stagesOut,
    failures: allReds,
    risks: allRisks,
    tool_errors: allToolErrors,
    ...(options.verbose && options.format === "json" ? { raw: rawMap } : {}),
  };

  return result;
}
