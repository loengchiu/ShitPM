/**
 * Design 6 合 1 只读聚合检查：进程内采集与严格二分核心（迁自 design-review-check.py）。
 *
 * 零子进程套娃：全部直接进程内调用 `set/manifest-core.ts`、`passes/validate-pass.ts`、
 * `glossary-core.ts` 与 `verification-core.ts`。
 */

import { isPlainRecord } from "../../lib/index.ts";
import { checkDesignGlossary } from "../glossary-core.ts";
import { validateIndex } from "../passes/validate-pass.ts";
import { runDesignSetCheck } from "../set/manifest-core.ts";
import { runVerificationCheck } from "../verification-core.ts";

/** 16 个结构闭环 + 2 个路径穷举 = 18 个状态机红码（与 design_index 严格互斥完备二分）。 */
export const STATE_MACHINE_ERROR_CODES: ReadonlySet<string> = new Set([
  "missing_state_object_column",
  "missing_transition_table",
  "missing_state_table",
  "invalid_lifecycle_type",
  "invalid_initial_flag",
  "invalid_editable_value",
  "invalid_state_key",
  "missing_transition_role",
  "inconsistent_object_lifecycle",
  "terminal_with_outgoing",
  "non_terminal_without_outgoing",
  "non_initial_state_unreachable",
  "missing_terminal_for_oneway",
  "unknown_state",
  "invalid_failure_reference",
  "enum_object_in_transition",
  "state_deadlock_scc",
  "state_unterminated_cycle",
]);

export interface ReviewFinding {
  readonly severity: "red" | "risk";
  readonly source: string;
  readonly code: string;
  readonly location: string;
  readonly message: string;
}

export interface ReviewToolError {
  readonly source: string;
  readonly code: string;
  readonly message: string;
}

export function makeFinding(
  severity: "red" | "risk",
  source: string,
  code: string,
  location: string,
  message: string,
): ReviewFinding {
  return { severity, source, code, location, message };
}

export function makeToolError(source: string, code: string, message: string): ReviewToolError {
  return { source, code, message };
}

export function formatLocation(item: Readonly<Record<string, unknown>>, fallback: string): string {
  const parts: string[] = [];
  const rawPath = typeof item["path"] === "string" ? item["path"].trim() : "";
  const rawFile = typeof item["file"] === "string" ? item["file"].trim() : "";
  const rawFileId = typeof item["file_id"] === "string" ? item["file_id"].trim() : "";
  const filePath = rawPath || rawFile || rawFileId;
  if (filePath) {
    parts.push(filePath);
  }
  const line = item["line"];
  if (line !== undefined && line !== null && String(line) !== "") {
    if (parts.length > 0) {
      parts[parts.length - 1] = `${parts[parts.length - 1]}:${String(line)}`;
    } else {
      parts.push(`L${String(line)}`);
    }
  }
  for (const key of ["module", "object", "entity", "page", "state", "field"]) {
    const val = item[key];
    if (val) {
      parts.push(`${key}=${String(val)}`);
    }
  }
  return parts.length > 0 ? parts.join(" | ") : fallback;
}

export function collectDesignSet(projectRoot: string): {
  check: Record<string, unknown>;
  findings: ReviewFinding[];
  toolErrors: ReviewToolError[];
} {
  const findings: ReviewFinding[] = [];
  const toolErrors: ReviewToolError[] = [];
  const res = runDesignSetCheck(projectRoot);
  const data = res.payload;
  const rawErrors = Array.isArray(data["errors"]) ? data["errors"] : [];
  const okFlag = data["ok"];

  if (okFlag === false || rawErrors.length > 0) {
    if (rawErrors.length === 0) {
      findings.push(
        makeFinding("red", "design_set", "design_set_check_failed", "output/design/设计集清单.json", "设计集清单校验失败（ok=false）"),
      );
    } else {
      for (const item of rawErrors) {
        if (isPlainRecord(item)) {
          findings.push(
            makeFinding(
              "red",
              "design_set",
              String(item["code"] || "design_set_error"),
              formatLocation(item, "output/design/设计集清单.json"),
              String(item["message"] || JSON.stringify(item)),
            ),
          );
        } else {
          findings.push(
            makeFinding("red", "design_set", "design_set_error", "output/design/设计集清单.json", String(item)),
          );
        }
      }
    }
    return {
      check: {
        status: "failed",
        raw_exit_code: res.exitCode,
        file_count: data["file_count"],
        error_count: findings.length,
      },
      findings,
      toolErrors,
    };
  }

  return {
    check: {
      status: "ok",
      raw_exit_code: res.exitCode,
      schema_version: data["schema_version"],
      file_count: data["file_count"],
      set_sha256: data["set_sha256"],
      error_count: 0,
    },
    findings,
    toolErrors,
  };
}

export function collectIndexGlossaryAndStateMachines(
  projectRoot: string,
  requireCurrentFormat: boolean,
): {
  indexCheck: Record<string, unknown>;
  glossaryCheck: Record<string, unknown>;
  smCheck: Record<string, unknown>;
  findings: ReviewFinding[];
  toolErrors: ReviewToolError[];
  indexData: Readonly<Record<string, unknown>>;
} {
  const findings: ReviewFinding[] = [];
  const toolErrors: ReviewToolError[] = [];
  const idxFindings: ReviewFinding[] = [];
  const smFindings: ReviewFinding[] = [];

  const { valid, expected, reason } = validateIndex(projectRoot, undefined, requireCurrentFormat);
  const rawErrors = Array.isArray(expected["errors"]) ? expected["errors"] : [];
  const hasUnsupportedFormat = rawErrors.some((e) => isPlainRecord(e) && e["code"] === "unsupported_format");
  const hasInvalidType = rawErrors.some((e) => isPlainRecord(e) && e["code"] === "invalid_type");

  if (!valid) {
    let code = "design_index_invalid";
    let hint = "请先运行 node scripts/ts/design-index.ts compile --project-root . 重建索引";
    if (hasUnsupportedFormat) {
      code = "unsupported_format";
      hint = "请先修复 Design 稿件格式或清单 type 字段后再运行 design-index.ts compile --project-root .";
    } else if (hasInvalidType) {
      code = "invalid_type";
      hint = "请先修复 Design 稿件格式或清单 type 字段后再运行 design-index.ts compile --project-root .";
    }
    idxFindings.push(
      makeFinding(
        "red",
        "design_index",
        code,
        ".workflow/runtime/context/design/index/design-index.json",
        `${reason ?? "Design 索引校验失败"}；${hint}`,
      ),
    );
  }

  for (const item of rawErrors) {
    if (isPlainRecord(item)) {
      const code = String(item["code"] || "design_index_error");
      const loc = formatLocation(item, "output/design/");
      const msg = String(item["message"] || JSON.stringify(item));
      if (STATE_MACHINE_ERROR_CODES.has(code)) {
        smFindings.push(makeFinding("red", "state_machines", code, loc, msg));
      } else {
        idxFindings.push(makeFinding("red", "design_index", code, loc, msg));
      }
    } else {
      idxFindings.push(makeFinding("red", "design_index", "design_index_error", "output/design/", String(item)));
    }
  }

  const idxRisks: ReviewFinding[] = [];
  const rawWarnings = Array.isArray(expected["warnings"]) ? expected["warnings"] : [];
  for (const w of rawWarnings) {
    if (isPlainRecord(w)) {
      idxRisks.push(
        makeFinding(
          "risk",
          "design_index",
          String(w["code"] || "design_index_warning"),
          formatLocation(w, "output/design/"),
          String(w["message"] || JSON.stringify(w)),
        ),
      );
    }
  }

  const indexCheck: Record<string, unknown> = {
    status: !valid || idxFindings.length > 0 ? "failed" : "ok",
    valid,
    reason,
    require_current_format: requireCurrentFormat,
    error_count: idxFindings.length,
    risk_count: idxRisks.length,
  };

  // glossary 不因 design_index 失败而短路
  const glossaryFindings: ReviewFinding[] = [];
  const gRes = checkDesignGlossary(projectRoot);
  for (const err of gRes.errors) {
    glossaryFindings.push(
      makeFinding(
        "red",
        "glossary",
        err.code || "glossary_error",
        formatLocation({ path: err.path, file_id: err.file_id, line: err.line, module: err.module }, "output/design/"),
        err.message,
      ),
    );
  }
  const glossaryCheck: Record<string, unknown> = {
    status: glossaryFindings.length > 0 ? "failed" : "ok",
    error_count: glossaryFindings.length,
  };

  const smList = Array.isArray(expected["state_machines"]) ? expected["state_machines"] : [];
  let smCheck: Record<string, unknown>;
  if (smFindings.length > 0) {
    smCheck = { status: "failed", count: smList.length, error_count: smFindings.length };
  } else if (Object.keys(expected).length === 0) {
    smCheck = { status: "skipped", reason: "Design 索引结果为空或不可解析，跳过状态机检查", count: 0, error_count: 0 };
  } else if (hasUnsupportedFormat) {
    smCheck = { status: "skipped", reason: "Design 为不支持的旧格式（unsupported_format），无法提取状态机", count: 0, error_count: 0 };
  } else if (smList.length === 0) {
    smCheck = { status: "skipped", reason: "Design 未声明显式状态机，跳过状态机闭环检查", count: 0, error_count: 0 };
  } else if (smList.every((sm) => isPlainRecord(sm) && Boolean(sm["legacy_state_table"]))) {
    smCheck = { status: "skipped", reason: "状态机均为旧 6 列格式（legacy_state_table=True），跳过状态机闭环检查", count: smList.length, error_count: 0 };
  } else {
    smCheck = { status: "ok", count: smList.length, error_count: 0 };
  }

  const smRisks: ReviewFinding[] = [];
  const rawPathFindings = Array.isArray(expected["state_path_findings"]) ? expected["state_path_findings"] : [];
  for (const pf of rawPathFindings) {
    if (isPlainRecord(pf) && String(pf["severity"] ?? "").toLowerCase() === "risk") {
      smRisks.push(
        makeFinding(
          "risk",
          "state_machines",
          String(pf["code"] || "state_path_risk"),
          formatLocation(pf, "output/design/"),
          String(pf["message"] || JSON.stringify(pf)),
        ),
      );
    }
  }
  smCheck["risk_count"] = smRisks.length;

  findings.push(...idxFindings, ...idxRisks, ...glossaryFindings, ...smFindings, ...smRisks);
  return { indexCheck, glossaryCheck, smCheck, findings, toolErrors, indexData: expected };
}

export function collectVerification(projectRoot: string): {
  check: Record<string, unknown>;
  findings: ReviewFinding[];
  toolErrors: ReviewToolError[];
} {
  const findings: ReviewFinding[] = [];
  const toolErrors: ReviewToolError[] = [];
  const res = runVerificationCheck(projectRoot);
  if (!res.ok) {
    toolErrors.push(makeToolError("verification", res.code, res.message));
    return { check: { status: "tool_error", exit_code: 2 }, findings, toolErrors };
  }
  const data = res.data;
  if (data.status === "skipped") {
    return {
      check: {
        status: "skipped",
        reason: data.reason ?? "无验证包，跳过检查",
        checked_files: data.checked_files,
        error_count: 0,
        warning_count: 0,
      },
      findings,
      toolErrors,
    };
  }
  for (const err of data.errors) {
    findings.push(
      makeFinding("red", "verification", err.code, formatLocation({ file: err.file, line: err.line }, "output/verification/"), err.message),
    );
  }
  for (const warn of data.warnings) {
    findings.push(
      makeFinding("risk", "verification", warn.code, formatLocation({ file: warn.file, line: warn.line }, "output/verification/"), warn.message),
    );
  }
  const redCount = findings.filter((f) => f.severity === "red").length;
  const riskCount = findings.filter((f) => f.severity === "risk").length;
  return {
    check: {
      status: redCount > 0 ? "failed" : "ok",
      checked_files: data.checked_files,
      error_count: redCount,
      warning_count: riskCount,
    },
    findings,
    toolErrors,
  };
}
