/**
 * `scaffold-check` 只读门禁统一编排与报告核心（迁自 scripts/python/scaffold-check.py）。
 */

import { resolve } from "node:path";
import { isDirPath, isPlainRecord } from "../../lib/index.ts";
import {
  checkPrdScaffold,
  formatScaffoldCheckText,
  loadScaffoldContext,
  makeScaffoldCheckIssue,
  type ScaffoldCheckIssue,
} from "../../prd/index.ts";
import { checkPrototypeScaffold } from "./prototype-core.ts";

export interface RunScaffoldCheckOptions {
  readonly target?: "all" | "prd" | "prototype";
  readonly module?: string | null;
  readonly prdFile?: string | null;
  readonly iteration?: string | null;
  readonly scopeKind?: string | null;
  readonly allowStaleWarn?: boolean;
  readonly skipConsistency?: boolean;
}

export interface RunScaffoldCheckOutcome {
  readonly exitCode: 0 | 1 | 2;
  readonly report: Readonly<Record<string, unknown>>;
  readonly text: string;
}

export function runScaffoldCheck(
  projectRoot: string,
  options: RunScaffoldCheckOptions = {},
): RunScaffoldCheckOutcome {
  const target = options.target ?? "all";
  const root = resolve(projectRoot);
  const errors: ScaffoldCheckIssue[] = [];
  const warnings: ScaffoldCheckIssue[] = [];
  const details: Record<string, unknown> = {};

  if (!isDirPath(root)) {
    errors.push(makeScaffoldCheckIssue("error", "project_root_missing", `项目根目录不存在：${root}`));
  } else {
    const ctxRes = loadScaffoldContext(root, null);
    for (const item of ctxRes.errors) {
      errors.push(makeScaffoldCheckIssue("error", `design_${item.code}`, item.message));
    }
    if (target === "all" || target === "prd") {
      const prdRes = checkPrdScaffold(root, {
        module: options.module ?? null,
        prdFile: options.prdFile ?? null,
        iteration: options.iteration ?? null,
        scopeKind: options.scopeKind ?? null,
        allowStaleWarn: options.allowStaleWarn,
        skipConsistency: options.skipConsistency,
      });
      errors.push(...prdRes.errors);
      warnings.push(...prdRes.warnings);
      details["prd"] = prdRes.details;
    }
    if (target === "all" || target === "prototype") {
      const protoRes = checkPrototypeScaffold(root, target === "all", options.module ?? null, {
        skipConsistency: Boolean(options.skipConsistency),
      });
      errors.push(...protoRes.errors);
      warnings.push(...protoRes.warnings);
      details["prototype"] = protoRes.details;
      if (protoRes.details["fatal_exit_2"] === true && protoRes.errors[0]) {
        details["prototype"] = {
          ...protoRes.details,
          fatal_error_message: protoRes.errors[0].message || protoRes.errors[0].code,
        };
      }
    }
  }

  const protoDetails = isPlainRecord(details["prototype"]) ? details["prototype"] : {};
  const fatalExit2 = protoDetails["fatal_exit_2"] === true;
  const ok = errors.length === 0;
  const report: Record<string, unknown> = {
    ok,
    target,
    project_root: root,
    errors,
    warnings,
    summary: { errors: errors.length, warnings: warnings.length },
    details,
  };
  const protoBaseline = protoDetails["out_of_scope_baseline"];
  if (isPlainRecord(protoBaseline) && Number(protoBaseline["count"] ?? 0) > 0) {
    report["out_of_scope_baseline"] = protoBaseline;
  }
  if (fatalExit2 && errors[0]) {
    report["error"] = String(protoDetails["fatal_error_message"] || errors[0].message || errors[0].code);
  }
  return {
    exitCode: fatalExit2 ? 2 : ok ? 0 : 1,
    report,
    text: formatScaffoldCheckText(errors, warnings),
  };
}
