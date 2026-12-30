/**
 * Design 6 合 1 只读聚合检查：汇总报告与文本渲染核心（迁自 design-review-check.py）。
 *
 * 保真默认 `json` / `--format text` 输出契约与退出码 `2 > 1 > 0`。
 */

import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { isDirPath, isPlainRecord, resolveExitCode } from "../../lib/index.ts";
import {
  collectDesignSet,
  collectIndexGlossaryAndStateMachines,
  collectVerification,
  makeToolError,
  type ReviewFinding,
  type ReviewToolError,
} from "./collect-core.ts";
import { partitionFindingsByModule, resolveModuleTarget, type OutOfScopeBaseline } from "./dedupe-core.ts";
import { runRiskGuardCheck, type HighRiskSummary, type TargetModuleScope } from "./risk-guard-core.ts";

export interface DesignReviewReport {
  readonly ok: boolean;
  readonly exit_code: 0 | 1 | 2;
  readonly project_root: string;
  readonly require_current_format: boolean;
  readonly summary: {
    readonly red: number;
    readonly risk: number;
    readonly tool_errors: number;
    readonly checks_total: 6;
    readonly checks_failed: number;
    readonly checks_skipped: number;
  };
  readonly checks: Readonly<Record<string, Record<string, unknown>>>;
  readonly findings: readonly ReviewFinding[];
  readonly tool_errors: readonly ReviewToolError[];
  readonly high_risk_summary?: HighRiskSummary;
  readonly module?: string;
  readonly out_of_scope_baseline?: OutOfScopeBaseline;
}

export function runDesignReviewCheck(
  projectRoot: string,
  options: {
    readonly requireCurrentFormat?: boolean;
    readonly strictPending?: boolean;
    readonly module?: string | null;
  } = {},
): DesignReviewReport {
  const root = resolve(projectRoot);
  const requireCurrentFormat = Boolean(options.requireCurrentFormat);
  const toolErrors: ReviewToolError[] = [];
  let findings: ReviewFinding[] = [];

  if (!isDirPath(root)) {
    toolErrors.push(makeToolError("project_root", "invalid_project_root", `项目根目录不存在或不可读：${root}`));
    return {
      ok: false,
      exit_code: 2,
      project_root: root,
      require_current_format: requireCurrentFormat,
      summary: { red: 0, risk: 0, tool_errors: toolErrors.length, checks_total: 6, checks_failed: 0, checks_skipped: 0 },
      checks: {},
      findings: [],
      tool_errors: toolErrors,
    };
  }

  try {
    readdirSync(root);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    toolErrors.push(makeToolError("project_root", "unreadable_project_root", `项目根目录不可读：${root} (${msg})`));
    return {
      ok: false,
      exit_code: 2,
      project_root: root,
      require_current_format: requireCurrentFormat,
      summary: { red: 0, risk: 0, tool_errors: toolErrors.length, checks_total: 6, checks_failed: 0, checks_skipped: 0 },
      checks: {},
      findings: [],
      tool_errors: toolErrors,
    };
  }

  const ds = collectDesignSet(root);
  findings.push(...ds.findings);
  toolErrors.push(...ds.toolErrors);

  const igs = collectIndexGlossaryAndStateMachines(root, requireCurrentFormat);
  findings.push(...igs.findings);
  toolErrors.push(...igs.toolErrors);

  const ver = collectVerification(root);
  findings.push(...ver.findings);
  toolErrors.push(...ver.toolErrors);

  let targetScope: TargetModuleScope | null = null;
  let moduleResolveError: ReviewToolError | null = null;
  let preResolvedModule: ReturnType<typeof resolveModuleTarget> | undefined;
  if (options.module !== undefined && options.module !== null) {
    const resolved = resolveModuleTarget(root, options.module);
    preResolvedModule = resolved;
    if (resolved.toolError || !resolved.matched) {
      moduleResolveError = resolved.toolError;
    } else {
      targetScope = {
        fileId: resolved.matched.id.trim(),
        moduleName: resolved.matched.module.trim() || resolved.matched.id.trim(),
        path: resolved.matched.path.trim(),
      };
    }
  }
  const rg = moduleResolveError
    ? {
        check: { status: "skipped", reason: "未知模块，跳过高危上下文检查", error_count: 0, risk_count: 0 },
        findings: [] as ReviewFinding[],
        highRiskSummary: { top_pending_decisions: [], pending_external_systems: [], planned_dependencies: [] } as HighRiskSummary,
      }
    : runRiskGuardCheck(root, {
        requireCurrentFormat,
        strictPending: Boolean(options.strictPending),
        targetScope,
        indexData: igs.indexData,
      });
  findings.push(...rg.findings);

  const checks: Record<string, Record<string, unknown>> = {
    design_set: ds.check,
    design_index: igs.indexCheck,
    glossary: igs.glossaryCheck,
    state_machines: igs.smCheck,
    verification: ver.check,
    risk_guard: rg.check,
  };

  let outOfScopeBaseline: OutOfScopeBaseline | null = null;
  if (options.module !== undefined && options.module !== null) {
    if (moduleResolveError) {
      toolErrors.push(moduleResolveError);
    } else {
      const part = partitionFindingsByModule(root, options.module, findings, preResolvedModule);
      findings = part.kept;
      outOfScopeBaseline = part.baseline;
      if (part.toolError) {
        toolErrors.push(part.toolError);
      } else {
        for (const [chkName, chkObj] of Object.entries(checks)) {
          const hasChkToolError = toolErrors.some((te) => te.source === chkName);
          const keptReds = findings.filter((item) => item.source === chkName && item.severity === "red").length;
          const keptRisks = findings.filter((item) => item.source === chkName && item.severity === "risk").length;
          if ("error_count" in chkObj) {
            chkObj["error_count"] = keptReds;
          }
          if ("risk_count" in chkObj) {
            chkObj["risk_count"] = keptRisks;
          }
          if ("warning_count" in chkObj) {
            chkObj["warning_count"] = keptRisks;
          }
          if (chkObj["status"] === "failed" && keptReds === 0 && !hasChkToolError) {
            chkObj["status"] = "ok";
          }
        }
      }
    }
  }

  const redCount = findings.filter((f) => f.severity === "red").length;
  const riskCount = findings.filter((f) => f.severity === "risk").length;
  const exitCode = resolveExitCode({
    hasToolError: toolErrors.length > 0,
    hasBusinessFailure: redCount > 0,
  });

  const report: DesignReviewReport = {
    ok: exitCode === 0,
    exit_code: exitCode,
    project_root: root,
    require_current_format: requireCurrentFormat,
    summary: {
      red: redCount,
      risk: riskCount,
      tool_errors: toolErrors.length,
      checks_total: 6,
      checks_failed: Object.values(checks).filter((c) => c["status"] === "failed").length,
      checks_skipped: Object.values(checks).filter((c) => c["status"] === "skipped").length,
    },
    checks,
    findings,
    tool_errors: toolErrors,
    high_risk_summary: rg.highRiskSummary,
    ...(outOfScopeBaseline
      ? { module: outOfScopeBaseline.module, out_of_scope_baseline: outOfScopeBaseline }
      : {}),
  };
  return report;
}

export function formatDesignReviewText(report: DesignReviewReport): string {
  const s = report.summary;
  const lines: string[] = [
    `Design 6 合 1 只读聚合检查：exit=${report.exit_code} | red=${s.red} risk=${s.risk} tool_errors=${s.tool_errors}`,
  ];
  const hrs = report.high_risk_summary;
  if (
    hrs &&
    (hrs.top_pending_decisions.length > 0 ||
      hrs.pending_external_systems.length > 0 ||
      hrs.planned_dependencies.length > 0)
  ) {
    lines.push(
      `[2分钟高危假设速览] 待拍板=${hrs.top_pending_decisions.length} 待确认外部系统=${hrs.pending_external_systems.length} 规划占位=${hrs.planned_dependencies.length}`,
    );
    for (const d of hrs.top_pending_decisions) {
      lines.push(`  - [决策 ${String(d["id"])}] ${String(d["title"])}（确认人：${String(d["owner"])}｜兜底：${String(d["conservative_assumption"])}）`);
    }
    for (const e of hrs.pending_external_systems) {
      lines.push(`  - [外部 ${String(e["id"])}] ${String(e["name"])}（确认人：${String(e["confirmer"])}）`);
    }
    for (const p of hrs.planned_dependencies) {
      lines.push(`  - [规划 ${String(p["id"])}] ${String(p["module"])}（波次：${String(p["wave"])}）`);
    }
  }
  const baseline = report.out_of_scope_baseline;
  if (baseline && baseline.count > 0) {
    const entries = Object.entries(baseline.by_file);
    const filesStr = entries.map(([k, v]) => (entries.length > 1 ? `${k}(${v})` : k)).join(", ");
    const parts: string[] = [];
    if (baseline.red_count > 0) parts.push(`out_of_scope_reds=${baseline.red_count}`);
    if (baseline.risk_count > 0) parts.push(`out_of_scope_risks=${baseline.risk_count}`);
    lines.push(`- [BASELINE] ${parts.join(" ")} (${filesStr})`);
  }
  for (const [name, info] of Object.entries(report.checks)) {
    const status = String(info["status"] ?? "");
    const reason = isPlainRecord(info) && typeof info["reason"] === "string" ? info["reason"] : "";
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
