/**
 * PRD 3 合 1 只读聚合检查：报告汇总与文本渲染核心（迁自 scripts/python/prd-review-check.py）。
 *
 * 保真默认 `json` / `--format text` 与退出码 `2 > 1 > 0`。
 */

import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  DEFAULT_PRD_POSIX,
  isDirPath,
  isFilePath,
  readUtf8Safe,
  resolveExitCode,
  resolvePrdTarget,
} from "../../lib/index.ts";
import {
  collectPrdConsistency,
  collectPrdScaffold,
  collectPrdStyleLint,
} from "./collect-core.ts";
import {
  makeToolError,
  type PrdReviewFinding,
  type PrdReviewToolError,
} from "./dedupe-core.ts";

export interface PrdReviewReport {
  readonly ok: boolean;
  readonly exit_code: 0 | 1 | 2;
  readonly project_root: string;
  readonly prd_path: string;
  readonly prd_rel: string;
  readonly module: string | null;
  readonly scope_kind: string;
  readonly summary: {
    readonly red: number;
    readonly risk: number;
    readonly tool_errors: number;
    readonly checks_total: 3;
    readonly checks_failed: number;
    readonly checks_skipped: number;
  };
  readonly checks: Readonly<Record<string, Record<string, unknown>>>;
  readonly findings: readonly PrdReviewFinding[];
  readonly tool_errors: readonly PrdReviewToolError[];
}

export interface PrdReviewOptions {
  readonly projectRoot: string;
  readonly module?: string | null;
  readonly prdFile?: string | null;
  readonly iteration?: string | null;
  readonly scopeKind?: string | null;
  readonly allowStaleWarn?: boolean;
  readonly baseEnv?: Readonly<Record<string, string | undefined>>;
}

export function runPrdReviewCheck(options: PrdReviewOptions): PrdReviewReport {
  const root = resolve(options.projectRoot);
  const moduleName = options.module ?? null;
  const toolErrors: PrdReviewToolError[] = [];
  const findings: PrdReviewFinding[] = [];

  if (!isDirPath(root)) {
    toolErrors.push(makeToolError("project_root", "invalid_project_root", `项目根目录不存在或不可读：${root}`));
  } else {
    try {
      readdirSync(root);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toolErrors.push(makeToolError("project_root", "unreadable_project_root", `项目根目录不可读：${root} (${msg})`));
    }
  }

  let prdPath = join(root, DEFAULT_PRD_POSIX);
  let prdRel: string = DEFAULT_PRD_POSIX;
  let resolvedScopeKind = "baseline";
  if (toolErrors.length === 0) {
    const resolved = resolvePrdTarget(root, {
      prdFile: options.prdFile,
      module: moduleName,
      iteration: options.iteration,
      scopeKind: options.scopeKind,
    });
    if (!resolved.ok) {
      toolErrors.push(makeToolError("prd_input", "prd_target_error", resolved.error));
    } else {
      prdPath = resolved.prdPath;
      prdRel = resolved.prdRel;
      resolvedScopeKind = resolved.scopeKind;
      if (!isFilePath(prdPath)) {
        toolErrors.push(makeToolError("prd_input", "prd_missing", `PRD 文件不存在：${prdPath}`));
      } else {
        const readRes = readUtf8Safe(prdPath);
        if (!readRes.ok) {
          toolErrors.push(makeToolError("prd_input", "prd_unreadable", `PRD 文件不可读：${prdPath} (${readRes.message})`));
        }
      }
    }
  }

  if (toolErrors.length > 0) {
    return {
      ok: false,
      exit_code: 2,
      project_root: root,
      prd_path: prdPath,
      prd_rel: prdRel,
      module: moduleName,
      scope_kind: resolvedScopeKind,
      summary: {
        red: 0,
        risk: 0,
        tool_errors: toolErrors.length,
        checks_total: 3,
        checks_failed: 0,
        checks_skipped: 0,
      },
      checks: {},
      findings: [],
      tool_errors: toolErrors,
    };
  }

  const lintRes = collectPrdStyleLint(root, prdPath, prdRel);
  findings.push(...lintRes.findings);
  toolErrors.push(...lintRes.toolErrors);

  const consRes = collectPrdConsistency(root, moduleName, {
    prdRel,
    prdFile: options.prdFile,
    iteration: options.iteration,
    scopeKind: resolvedScopeKind,
  });
  findings.push(...consRes.findings);
  toolErrors.push(...consRes.toolErrors);

  const scafRes = collectPrdScaffold(
    root,
    moduleName,
    consRes.hasActualConflict,
    consRes.isNotEvaluated,
    {
      prdRel,
      prdFile: options.prdFile,
      iteration: options.iteration,
      scopeKind: resolvedScopeKind,
      allowStaleWarn: options.allowStaleWarn,
      baseEnv: options.baseEnv,
      consistencyPossibleOmissions: consRes.check["possible_omissions"],
    },
  );
  findings.push(...scafRes.findings);
  toolErrors.push(...scafRes.toolErrors);

  const checks: Record<string, Record<string, unknown>> = {
    prd_style_lint: lintRes.check,
    prd_consistency: consRes.check,
    prd_scaffold: scafRes.check,
  };
  const redCount = findings.filter((f) => f.severity === "red").length;
  const riskCount = findings.filter((f) => f.severity === "risk").length;
  const exitCode = resolveExitCode({
    hasToolError: toolErrors.length > 0,
    hasBusinessFailure: redCount > 0,
  });

  return {
    ok: exitCode === 0,
    exit_code: exitCode,
    project_root: root,
    prd_path: prdPath,
    prd_rel: prdRel,
    module: moduleName,
    scope_kind: resolvedScopeKind,
    summary: {
      red: redCount,
      risk: riskCount,
      tool_errors: toolErrors.length,
      checks_total: 3,
      checks_failed: Object.values(checks).filter((c) => c["status"] === "failed").length,
      checks_skipped: Object.values(checks).filter((c) => c["status"] === "skipped").length,
    },
    checks,
    findings,
    tool_errors: toolErrors,
  };
}

export function formatPrdReviewText(report: PrdReviewReport): string {
  const s = report.summary;
  const lines: string[] = [
    `PRD 3 合 1 只读聚合检查：exit=${report.exit_code} | red=${s.red} risk=${s.risk} tool_errors=${s.tool_errors}`,
  ];
  for (const [name, info] of Object.entries(report.checks)) {
    const status = String(info["status"] ?? "");
    const reason = typeof info["reason"] === "string" ? info["reason"] : "";
    const extra = status === "skipped" && reason ? ` (${reason})` : "";
    lines.push(`- ${name}: ${status}${extra}`);
  }
  for (const te of report.tool_errors) {
    lines.push(`[TOOL_ERROR] ${te.source} ${te.code}: ${te.message}`);
  }
  for (const item of report.findings) {
    const tag = item.severity === "red" ? "RED" : "RISK";
    lines.push(`[${tag}] ${item.source} ${item.code} (${item.location}): ${item.message}`);
  }
  return lines.join("\n");
}
