/**
 * prd-review-check 三项子检采集核心。
 *
 * - `prd_style_lint`、`prd_consistency`、`prose-sync`、`prd_scaffold` 全部进程内直接 `import` 调用（零子进程）。
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { checkFileProse } from "../../context/index.ts";
import { computeEntityFingerprints } from "../../design/index.ts";
import {
  DEFAULT_PRD_POSIX,
  isPlainRecord,
  readUtf8Safe,
  scaffoldRuntimePaths,
} from "../../lib/index.ts";
import { runPrdConsistencyCheck } from "../consistency/pipeline-core.ts";
import { runStyleLintWithProject } from "../lint/runner-core.ts";
import { checkPrdScaffold } from "../scaffold-check/prd-core.ts";
import {
  collectDeterministicConflicts,
  dedupeScaffoldFindings,
  makeFinding,
  makeToolError,
  type PrdReviewFinding,
  type PrdReviewToolError,
} from "./dedupe-core.ts";

function isErrorOnlyJson(data: Readonly<Record<string, unknown>>, checkKeys: readonly string[]): boolean {
  return "error" in data && !checkKeys.some((k) => k in data);
}

export function collectPrdStyleLint(
  root: string,
  prdPath: string,
  prdRel: string = DEFAULT_PRD_POSIX,
): {
  readonly check: Record<string, unknown>;
  readonly findings: PrdReviewFinding[];
  readonly toolErrors: PrdReviewToolError[];
} {
  const findings: PrdReviewFinding[] = [];
  const toolErrors: PrdReviewToolError[] = [];
  const readRes = readUtf8Safe(prdPath);
  if (!readRes.ok) {
    toolErrors.push(makeToolError("prd_style_lint", "tool_error", `读取 PRD 失败：${readRes.message}`));
    return { check: { status: "tool_error", exit_code: 2 }, findings, toolErrors };
  }
  const issues = runStyleLintWithProject(readRes.data, root);
  for (const item of issues) {
    const loc = item.line ? `${prdRel}:${item.line}` : prdRel;
    if (item.severity === "error") {
      findings.push(makeFinding("red", "prd_style_lint", item.code, loc, item.message));
    } else if (item.severity === "warning") {
      findings.push(makeFinding("risk", "prd_style_lint", item.code, loc, item.message));
    }
  }
  const redCnt = findings.filter((f) => f.severity === "red").length;
  const riskCnt = findings.filter((f) => f.severity === "risk").length;
  return {
    check: {
      status: redCnt > 0 ? "failed" : "ok",
      error_count: redCnt,
      warning_count: riskCnt,
    },
    findings,
    toolErrors,
  };
}

export function collectPrdConsistency(
  root: string,
  moduleName: string | null,
  options: {
    readonly prdRel?: string;
    readonly prdFile?: string | null;
    readonly iteration?: string | null;
    readonly scopeKind?: string | null;
  } = {},
): {
  readonly check: Record<string, unknown>;
  readonly findings: PrdReviewFinding[];
  readonly toolErrors: PrdReviewToolError[];
  readonly hasActualConflict: boolean;
  readonly isNotEvaluated: boolean;
} {
  const prdRel = options.prdRel ?? DEFAULT_PRD_POSIX;
  const findings: PrdReviewFinding[] = [];
  const toolErrors: PrdReviewToolError[] = [];

  const consRes = runPrdConsistencyCheck({
    projectRoot: root,
    module: moduleName,
    prdFile: options.prdFile,
    iteration: options.iteration,
    scopeKind: options.scopeKind,
  });
  const rc = consRes.exitCode;
  const data = consRes.report;
  if (rc === 2 || isErrorOnlyJson(data, ["evaluation_status", "classification", "exit_reason"])) {
    toolErrors.push(
      makeToolError(
        "prd_consistency",
        "tool_error",
        String(data["error"] || `prd-consistency-check.ts 返回 exit ${rc}`),
      ),
    );
    return {
      check: { status: "tool_error", exit_code: rc },
      findings,
      toolErrors,
      hasActualConflict: false,
      isNotEvaluated: false,
    };
  }

  const evalStatus = String(data["evaluation_status"] ?? "");
  const exitReason = String(data["exit_reason"] ?? "");
  const structEval = isPlainRecord(data["structure_evaluation"]) ? data["structure_evaluation"] : {};
  const structStatus = String(structEval["status"] ?? "");
  const classification = isPlainRecord(data["classification"]) ? data["classification"] : {};
  const det = classification["deterministic_conflicts"];
  const possibleOmissions = classification["possible_omissions"];
  const needsSemantic = classification["needs_semantic_judgment"];

  const conflictFindings = collectDeterministicConflicts(det, prdRel);
  findings.push(...conflictFindings);

  const topError = data["error"];
  if (topError) {
    const topErrMsg = String(topError);
    if (!findings.some((f) => f.message === topErrMsg)) {
      findings.push(makeFinding("red", "prd_consistency", "prd_consistency_error", prdRel, topErrMsg));
    }
  }

  const isBlocked = evalStatus === "blocked" || structStatus === "blocked";
  if (isBlocked) {
    const structIssues = Array.isArray(structEval["issues"]) ? structEval["issues"] : [];
    for (const issue of structIssues) {
      if (isPlainRecord(issue)) {
        findings.push(
          makeFinding(
            "red",
            "prd_consistency",
            String(issue["code"] || "structure_blocked"),
            String(issue["location"] || issue["page"] || prdRel),
            String(issue["message"] || JSON.stringify(issue)),
          ),
        );
      } else {
        findings.push(makeFinding("red", "prd_consistency", "structure_blocked", prdRel, String(issue)));
      }
    }
    if (findings.length === 0) {
      const summary = isPlainRecord(data["summary"]) ? data["summary"] : {};
      const msg = String(
        structEval["message"] || summary["note"] || "PRD 结构阻塞（缺少必留锚点或旧结构）",
      );
      findings.push(makeFinding("red", "prd_consistency", "structure_blocked", prdRel, msg));
    }
  }

  const isNotEvaluated = exitReason === "not_evaluated" || evalStatus === "not_evaluated";
  if (isNotEvaluated) {
    const reasonText = String(
      structEval["reason"] || data["message"] || structEval["message"] || "PRD 一致性检查未评估",
    );
    if (reasonText.includes("多") && reasonText.includes("--module")) {
      findings.push(
        makeFinding(
          "red",
          "prd_consistency",
          "module_scope_error",
          prdRel,
          `${reasonText}（请使用 --module <模块名> 指定目标模块后重试）`,
        ),
      );
    } else {
      findings.push(makeFinding("red", "prd_consistency", "prd_consistency_not_evaluated", prdRel, reasonText));
    }
  }

  if ((exitReason === "deterministic_conflict" || rc === 1) && findings.length === 0) {
    findings.push(
      makeFinding(
        "red",
        "prd_consistency",
        "deterministic_conflict",
        prdRel,
        `PRD 一致性检查失败（exit_reason=${exitReason || "unknown"}, rc=${rc}）`,
      ),
    );
  }

  const hasActualConflict =
    !isNotEvaluated &&
    (conflictFindings.length > 0 || isBlocked || exitReason === "deterministic_conflict" || rc === 1);

  return {
    check: {
      status: findings.length > 0 ? "failed" : "ok",
      evaluation_status: evalStatus || null,
      exit_reason: exitReason || null,
      error_count: findings.length,
      possible_omissions: possibleOmissions ?? null,
      needs_semantic_judgment: needsSemantic ?? null,
    },
    findings,
    toolErrors,
    hasActualConflict,
    isNotEvaluated,
  };
}

export function collectPrdScaffold(
  root: string,
  moduleName: string | null,
  consistencyHasActualConflict: boolean,
  consistencyIsNotEvaluated: boolean,
  options: {
    readonly prdRel?: string;
    readonly prdFile?: string | null;
    readonly iteration?: string | null;
    readonly scopeKind?: string;
    readonly allowStaleWarn?: boolean;
    readonly baseEnv?: Readonly<Record<string, string | undefined>>;
    readonly consistencyPossibleOmissions?: unknown;
  } = {},
): {
  readonly check: Record<string, unknown>;
  readonly findings: PrdReviewFinding[];
  readonly toolErrors: PrdReviewToolError[];
} {
  const prdRel = options.prdRel ?? DEFAULT_PRD_POSIX;
  const scopeKind = options.scopeKind ?? "baseline";
  const allowStaleWarn = Boolean(options.allowStaleWarn);
  const findings: PrdReviewFinding[] = [];
  const toolErrors: PrdReviewToolError[] = [];

  const { manifestRel } = scaffoldRuntimePaths(prdRel);
  const manifestPath = join(root, manifestRel);
  if (!existsSync(manifestPath)) {
    const fpBundle = computeEntityFingerprints(root);
    if (fpBundle.index_error) {
      findings.push(
        makeFinding(
          "red",
          "prd_prose_sync",
          "design_index_error",
          prdRel,
          `Design 索引加载失败，无法校验人话同源：${fpBundle.index_error}`,
        ),
      );
    }
    const proseRes = checkFileProse(join(root, prdRel), fpBundle.fingerprints, {
      projectRoot: root,
      indexAvailable: fpBundle.index_available,
    });
    for (const serr of proseRes.syntax_errors) {
      findings.push(
        makeFinding(
          "red",
          "prd_prose_sync",
          "prose_marker_syntax_error",
          prdRel,
          serr.message || "prose 标记语法错误",
        ),
      );
    }
    for (const item of proseRes.stale_blocks) {
      findings.push(
        makeFinding(
          allowStaleWarn ? "risk" : "red",
          "prd_prose_sync",
          "prose_stale",
          `${prdRel}:${item.line}`,
          `人话槽位「${item.id}」已过期（${item.reason}），请定向重刷并执行 prose-sync.ts --refresh`,
        ),
      );
    }
    const errCnt = findings.filter((f) => f.severity === "red").length;
    const warnCnt = findings.filter((f) => f.severity === "risk").length;
    const skipReason =
      scopeKind === "delta"
        ? "增量 PRD（delta）未使用隔离脚手架，已显式跳过"
        : "项目未使用 PRD 脚手架";
    const subStatus = errCnt > 0 ? "failed" : warnCnt > 0 ? "passed_with_risks" : "skipped";
    const subReason =
      errCnt > 0
        ? `${skipReason}；但人话同源校验检出 ${errCnt} 项阻断问题`
        : warnCnt > 0
          ? `${skipReason}；人话同源校验检出 ${warnCnt} 项告警`
          : skipReason;
    return {
      check: {
        status: subStatus,
        manifest_present: false,
        reason: subReason,
        manifest_path: manifestRel,
        error_count: errCnt,
        warning_count: warnCnt,
        deduplicated_codes: [],
        upstream_design_errors: [],
      },
      findings,
      toolErrors,
    };
  }

  const prdRes = checkPrdScaffold(root, {
    module: moduleName,
    prdFile: options.prdFile ?? null,
    iteration: options.iteration ?? null,
    scopeKind: scopeKind ?? null,
    allowStaleWarn,
    skipConsistency: true,
  });
  const omissions = isPlainRecord(options.consistencyPossibleOmissions)
    ? options.consistencyPossibleOmissions
    : {};
  const missingRoles = Array.isArray(omissions["roles"]) ? omissions["roles"] : [];
  const scaffoldErrors =
    missingRoles.length > 0
      ? [
          ...prdRes.errors,
          {
            code: "missing_design_role",
            message: `PRD 缺少 Design 角色：${missingRoles.map(String).join("、")}`,
          },
        ]
      : prdRes.errors;
  const deduped = dedupeScaffoldFindings(
    scaffoldErrors,
    prdRes.warnings,
    prdRel,
    consistencyHasActualConflict,
    consistencyIsNotEvaluated,
  );
  findings.push(...deduped.findings);
  const redCnt = findings.filter((f) => f.severity === "red").length;
  const riskCnt = findings.filter((f) => f.severity === "risk").length;
  return {
    check: {
      status: redCnt > 0 ? "failed" : "ok",
      error_count: redCnt,
      warning_count: riskCnt,
      deduplicated_codes: deduped.dedupedCodes,
      upstream_design_errors: deduped.upstreamDesignErrors,
    },
    findings,
    toolErrors,
  };
}
