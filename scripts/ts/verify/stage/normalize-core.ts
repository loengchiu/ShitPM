/**
 * `stage-verify` 聚合器结果归一化核心（迁自 scripts/python/stage-verify.py）。
 *
 * 严格保真：
 * - Design/PRD 报告归一化（checks/findings/tool_errors/prd_diagnostics/out_of_scope_baseline）；
 * - Prototype 7 合 1 步骤归一化（含 tone-verify 无浏览器特征提升 tool_error、
 *   bool checks 防误判、mark-check warnings/stale_prose 聚合为 risk、exit 1 空失败兜底 red）；
 * - 退出码优先级严格为 `2 > 1 > 0`。
 */

import { isPlainRecord, resolveExitCode, type ExitCode } from "../../lib/index.ts";
import {
  PROTOTYPE_DRILLDOWN_HINTS,
  TOOL_ERROR_SIGNATURES,
  makeStageItem,
  type StageCheckSummary,
  type StageInfo,
  type StageItem,
  type StageSkippedDetail,
} from "./types-core.ts";

export interface NormalizedStageOutput {
  readonly stageInfo: StageInfo;
  readonly reds: readonly StageItem[];
  readonly risks: readonly StageItem[];
  readonly toolErrors: readonly StageItem[];
  readonly rawPayload: unknown;
}

function isZeroInt(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value === 0;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function strOrFallback(value: unknown, fallback: string): string {
  if (value === null || value === undefined) {
    return fallback;
  }
  const text = String(value);
  return text.length > 0 ? text : fallback;
}

function makeToolFailureStage(
  stage: string,
  sourceName: string,
  code: string,
  location: string,
  reason: string,
  rawPayload: unknown,
): NormalizedStageOutput {
  const err = makeStageItem(stage, "tool_error", sourceName, code, location, reason);
  return {
    stageInfo: {
      exit_code: 2,
      ok: false,
      summary: { ok: 0, red: 0, risk: 0, skipped: 0, tool_errors: 1 },
      checks: [],
      skipped_details: [],
    },
    reds: [],
    risks: [],
    toolErrors: [err],
    rawPayload,
  };
}

/** 归一化 Design / PRD 聚合器结构化报告。 */
export function normalizeReportStage(
  target: "design" | "prd",
  sourceName: string,
  projectRoot: string,
  payload: unknown,
  exitCode: number,
  stderr = "",
): NormalizedStageOutput {
  if (!isPlainRecord(payload) || !isPlainRecord(payload["checks"])) {
    const stderrSnip = stderr.trim().slice(0, 200);
    let reason: string;
    let code = "invalid_aggregator_output";
    if (isPlainRecord(payload) && payload["error"]) {
      reason = String(payload["error"]);
    } else if (payload === null || payload === undefined) {
      code = "invalid_json";
      reason = "子聚合器未输出合法 JSON";
    } else {
      reason =
        `${sourceName} 未返回包含 checks 结构的合法 JSON` +
        (stderrSnip ? `；stderr=${stderrSnip}` : "");
    }
    return makeToolFailureStage(target, sourceName, code, projectRoot, reason, payload);
  }

  const checksMap = payload["checks"];
  let okCount = 0;
  let skippedCount = 0;
  const checksSummary: StageCheckSummary[] = [];
  const skippedDetails: StageSkippedDetail[] = [];
  const toolErrorCheckNames: Array<[string, string]> = [];

  for (const [checkName, checkObj] of Object.entries(checksMap)) {
    if (!isPlainRecord(checkObj)) {
      continue;
    }
    const status = strOrFallback(checkObj["status"], "unknown");
    if (status === "ok") {
      okCount += 1;
    } else if (status === "skipped") {
      skippedCount += 1;
      const reason = strOrFallback(checkObj["reason"] ?? checkObj["message"], "").trim();
      skippedDetails.push({ name: checkName, reason });
    } else if (status === "tool_error") {
      const reason = strOrFallback(checkObj["error"] ?? checkObj["message"], "子检查工具故障").trim();
      toolErrorCheckNames.push([checkName, reason]);
    }
    checksSummary.push({ name: checkName, status });
  }

  const reds: StageItem[] = [];
  const risks: StageItem[] = [];
  const rawFindings = payload["findings"];
  if (Array.isArray(rawFindings)) {
    for (const item of rawFindings) {
      if (!isPlainRecord(item)) {
        continue;
      }
      const sev = String(item["severity"] ?? "").toLowerCase();
      const entry = makeStageItem(
        target,
        sev,
        strOrFallback(item["source"], target),
        strOrFallback(item["code"], "finding"),
        strOrFallback(item["location"], projectRoot),
        strOrFallback(item["message"] ?? item["reason"], ""),
      );
      if (sev === "red") {
        reds.push(entry);
      } else if (sev === "risk") {
        risks.push(entry);
      }
    }
  }

  const toolErrors: StageItem[] = [];
  const seenToolSources = new Set<string>();
  const rawToolErrors = payload["tool_errors"];
  if (Array.isArray(rawToolErrors)) {
    for (const item of rawToolErrors) {
      if (!isPlainRecord(item)) {
        continue;
      }
      const src = strOrFallback(item["source"], sourceName);
      seenToolSources.add(src);
      toolErrors.push(
        makeStageItem(
          target,
          "tool_error",
          src,
          strOrFallback(item["code"], "tool_error"),
          strOrFallback(item["location"], projectRoot),
          strOrFallback(item["message"] ?? item["reason"], "工具/环境故障"),
        ),
      );
    }
  }

  for (const [checkName, checkReason] of toolErrorCheckNames) {
    if (!seenToolSources.has(checkName)) {
      toolErrors.push(
        makeStageItem(target, "tool_error", checkName, "check_tool_error", projectRoot, checkReason),
      );
    }
  }

  if (exitCode !== 0 && exitCode !== 1 && toolErrors.length === 0) {
    const stderrSnip = stderr.trim().slice(0, 200);
    const reason =
      `${sourceName} 返回异常退出码 ${exitCode}` + (stderrSnip ? `；stderr=${stderrSnip}` : "");
    toolErrors.push(
      makeStageItem(target, "tool_error", sourceName, "aggregator_exit_error", projectRoot, reason),
    );
  }

  if (exitCode === 1 && reds.length === 0 && toolErrors.length === 0) {
    const stderrSnip = stderr.trim().slice(0, 200);
    const reason =
      `${sourceName} 返回退出码 1 但未提供明细 findings` +
      (stderrSnip ? `；stderr=${stderrSnip}` : "");
    reds.push(
      makeStageItem(
        target,
        "red",
        sourceName,
        "aggregator_failed_without_findings",
        projectRoot,
        reason,
      ),
    );
  }

  const stageExit: ExitCode = resolveExitCode({
    hasToolError: toolErrors.length > 0 || (exitCode !== 0 && exitCode !== 1),
    hasBusinessFailure: reds.length > 0,
  });

  const baselineRaw = payload["out_of_scope_baseline"];
  const consistencyRaw = target === "prd" ? checksMap["prd_consistency"] : undefined;
  const prdDiagnostics =
    isPlainRecord(consistencyRaw) &&
    (consistencyRaw["possible_omissions"] !== undefined ||
      consistencyRaw["needs_semantic_judgment"] !== undefined)
      ? {
          possible_omissions: consistencyRaw["possible_omissions"],
          needs_semantic_judgment: consistencyRaw["needs_semantic_judgment"],
        }
      : undefined;

  const stageInfo: StageInfo = {
    exit_code: stageExit,
    ok: stageExit === 0,
    summary: {
      ok: okCount,
      red: reds.length,
      risk: risks.length,
      skipped: skippedCount,
      tool_errors: toolErrors.length,
    },
    checks: checksSummary,
    skipped_details: skippedDetails,
    ...(isPlainRecord(baselineRaw) ? { out_of_scope_baseline: baselineRaw } : {}),
    ...(prdDiagnostics ? { prd_diagnostics: prdDiagnostics } : {}),
  };

  return { stageInfo, reds, risks, toolErrors, rawPayload: payload };
}

/** 判定 prototype 失败步骤是否属于工具/环境故障（严格排除 boolean 误判）。 */
export function isPrototypeStepToolError(
  step: Readonly<Record<string, unknown>>,
): readonly [boolean, string] {
  const stepId = String(step["id"] ?? "");
  const exitCode = step["exit_code"];
  const errorText = String(step["error"] ?? "");
  const lowerErr = errorText.toLowerCase();
  const stdoutSnippet = step["stdout_snippet"];

  if (typeof exitCode === "number" && Number.isInteger(exitCode)) {
    if (exitCode === -1 || exitCode === 2 || exitCode < 0) {
      return [true, "step_tool_error"];
    }
  }

  if (stdoutSnippet) {
    return [true, "step_parse_error"];
  }
  if (TOOL_ERROR_SIGNATURES.some((sig) => lowerErr.includes(sig))) {
    return [true, "step_tool_error"];
  }

  // tone-verify 在无可用浏览器时可能输出 status="failed", exit_code=0, checks=0, passed=true
  if (stepId === "tone-verify") {
    const checksVal = step["checks"];
    if (isZeroInt(checksVal) || ((checksVal === null || checksVal === undefined) && isZeroInt(exitCode))) {
      return [true, "browser_unavailable"];
    }
  }

  return [false, ""];
}

function buildPrototypeStepReason(
  step: Readonly<Record<string, unknown>>,
  isToolErr: boolean,
  errCode: string,
): string {
  const stepId = strOrFallback(step["id"], "prototype-step");
  const parts: string[] = [];
  if (step["error"]) {
    parts.push(String(step["error"]).trim());
  } else if (isToolErr && errCode === "browser_unavailable") {
    parts.push(
      `tone-verify 失败且 exit_code=${String(step["exit_code"])}, checks=${String(step["checks"])}（疑似无可用浏览器/Playwright 环境不可用）`,
    );
  } else {
    const detailBits: string[] = [];
    if (isNonNegativeInt(step["errors"])) {
      detailBits.push(`errors=${step["errors"]}`);
    }
    if (isNonNegativeInt(step["issues"])) {
      detailBits.push(`issues=${step["issues"]}`);
    }
    if (step["exit_code"] !== null && step["exit_code"] !== undefined) {
      detailBits.push(`exit_code=${String(step["exit_code"])}`);
    }
    parts.push(detailBits.length > 0 ? detailBits.join(", ") : `${strOrFallback(step["name"], stepId)} 未通过`);
  }

  if (step["stdout_snippet"]) {
    const snip = String(step["stdout_snippet"]).trim().slice(0, 120).replaceAll("\n", " ");
    parts.push(`snippet=${snip}`);
  }

  const hint = PROTOTYPE_DRILLDOWN_HINTS[stepId];
  if (hint) {
    parts.push(`按需下钻：${hint}`);
  }
  return parts.join("；");
}

/** 归一化 Prototype 7 合 1 聚合器输出。 */
export function normalizePrototypeStage(
  sourceName: string,
  projectRoot: string,
  payload: unknown,
  exitCode: number,
  stderr = "",
): NormalizedStageOutput {
  if (!isPlainRecord(payload) || !Array.isArray(payload["steps"])) {
    let code = "invalid_json";
    let reason = "";
    if (isPlainRecord(payload) && payload["error"]) {
      code = strOrFallback(payload["exit_reason"], "fatal_error");
      reason = String(payload["error"]);
    } else if (payload === null || payload === undefined) {
      reason = "子聚合器未输出合法 JSON";
    } else {
      const stderrSnip = stderr.trim().slice(0, 200);
      reason =
        `${sourceName} 未返回包含 steps 列表的合法 JSON` +
        (stderrSnip ? `；stderr=${stderrSnip}` : "");
    }
    return makeToolFailureStage("prototype", sourceName, code, projectRoot, reason, payload);
  }

  const steps = payload["steps"];
  let okCount = 0;
  let skippedCount = 0;
  const reds: StageItem[] = [];
  const risks: StageItem[] = [];
  const toolErrors: StageItem[] = [];
  const checksSummary: StageCheckSummary[] = [];
  const skippedDetails: StageSkippedDetail[] = [];
  let reviewPackDir: string | undefined;

  for (const step of steps) {
    if (!isPlainRecord(step)) {
      continue;
    }
    const stepId = strOrFallback(step["id"], "prototype-step");
    const status = strOrFallback(step["status"], "unknown");
    if (stepId === "tone-verify" && typeof step["review_pack_dir"] === "string" && step["review_pack_dir"].trim()) {
      reviewPackDir = step["review_pack_dir"].trim();
    }

    if (stepId === "mark-check") {
      const warnCnt = isPositiveInt(step["warnings"]) ? step["warnings"] : 0;
      const staleCnt = isPositiveInt(step["stale_prose"]) ? step["stale_prose"] : 0;
      if (warnCnt > 0 || staleCnt > 0) {
        const bits: string[] = [];
        if (warnCnt > 0) bits.push(`warnings=${warnCnt}`);
        if (staleCnt > 0) bits.push(`stale_prose=${staleCnt}`);
        const hint = PROTOTYPE_DRILLDOWN_HINTS["mark-check"];
        const riskReason =
          `mark-check 存在非阻断告警（${bits.join(", ")}）` +
          (hint ? `；按需下钻：${hint}` : "");
        risks.push(
          makeStageItem("prototype", "risk", "mark-check", "mark_check_warnings", "output/prototype/mark/", riskReason),
        );
      }
    }

    if (status === "passed") {
      okCount += 1;
      checksSummary.push({ name: stepId, status: "ok" });
    } else if (status === "skipped") {
      skippedCount += 1;
      const reason = String(step["reason"] ?? "").trim();
      skippedDetails.push({ name: stepId, reason });
      checksSummary.push({ name: stepId, status: "skipped" });
    } else if (status === "failed") {
      const [isToolErr, errCode] = isPrototypeStepToolError(step);
      const reason = buildPrototypeStepReason(step, isToolErr, errCode);
      if (isToolErr) {
        checksSummary.push({ name: stepId, status: "tool_error" });
        toolErrors.push(
          makeStageItem("prototype", "tool_error", stepId, errCode, "output/prototype/", reason),
        );
      } else {
        checksSummary.push({ name: stepId, status: "failed" });
        reds.push(
          makeStageItem("prototype", "red", stepId, "step_failed", "output/prototype/", reason),
        );
      }
    } else {
      checksSummary.push({ name: stepId, status });
    }
  }

  if (exitCode !== 0 && exitCode !== 1 && toolErrors.length === 0) {
    const stderrSnip = stderr.trim().slice(0, 200);
    const reason =
      `${sourceName} 返回异常退出码 ${exitCode}` + (stderrSnip ? `；stderr=${stderrSnip}` : "");
    toolErrors.push(
      makeStageItem("prototype", "tool_error", sourceName, "aggregator_exit_error", projectRoot, reason),
    );
  }

  if (exitCode === 1 && reds.length === 0 && toolErrors.length === 0) {
    const stderrSnip = stderr.trim().slice(0, 200);
    const reason =
      `${sourceName} 返回退出码 1 但未提供失败步骤明细` +
      (stderrSnip ? `；stderr=${stderrSnip}` : "");
    reds.push(
      makeStageItem(
        "prototype",
        "red",
        sourceName,
        "aggregator_failed_without_findings",
        projectRoot,
        reason,
      ),
    );
  }

  const stageExit: ExitCode = resolveExitCode({
    hasToolError: toolErrors.length > 0 || (exitCode !== 0 && exitCode !== 1),
    hasBusinessFailure: reds.length > 0,
  });

  const baselineRaw = payload["out_of_scope_baseline"];
  const isPartial = payload["is_partial"] === true;
  const execScope = typeof payload["execution_scope"] === "string" ? payload["execution_scope"] : undefined;
  const partialReasons = Array.isArray(payload["partial_reasons"])
    ? payload["partial_reasons"].map((x) => String(x))
    : undefined;
  const sliceRaw = isPlainRecord(payload["slice"]) ? payload["slice"] : undefined;
  const stageInfo: StageInfo = {
    exit_code: stageExit,
    ok: stageExit === 0,
    summary: {
      ok: okCount,
      red: reds.length,
      risk: risks.length,
      skipped: skippedCount,
      tool_errors: toolErrors.length,
    },
    checks: checksSummary,
    skipped_details: skippedDetails,
    ...(isPartial ? { is_partial: true } : {}),
    ...(execScope ? { execution_scope: execScope } : {}),
    ...(partialReasons && partialReasons.length > 0 ? { partial_reasons: partialReasons } : {}),
    ...(sliceRaw ? { slice: sliceRaw } : {}),
    ...(reviewPackDir ? { review_pack_dir: reviewPackDir } : {}),
    ...(isPlainRecord(baselineRaw) ? { out_of_scope_baseline: baselineRaw } : {}),
  };

  return { stageInfo, reds, risks, toolErrors, rawPayload: payload };
}
