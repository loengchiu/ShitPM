/**
 * prd-review-check 确定性冲突展开与脚手架发现去重核心（迁自 scripts/python/prd-review-check.py）。
 */

import { DEFAULT_PRD_POSIX, isPlainRecord } from "../../lib/index.ts";

export interface PrdReviewFinding {
  readonly severity: "red" | "risk";
  readonly source: string;
  readonly code: string;
  readonly location: string;
  readonly message: string;
}

export interface PrdReviewToolError {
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
): PrdReviewFinding {
  return { severity, source, code, location, message };
}

export function makeToolError(
  source: string,
  code: string,
  message: string,
): PrdReviewToolError {
  return { source, code, message };
}

/** 兼容 dict 与 list 两种 `deterministic_conflicts` 形态，展开为 red finding 列表。 */
export function collectDeterministicConflicts(
  det: unknown,
  prdRel: string = DEFAULT_PRD_POSIX,
): PrdReviewFinding[] {
  const out: PrdReviewFinding[] = [];
  if (Array.isArray(det)) {
    for (const item of det) {
      if (isPlainRecord(item)) {
        out.push(
          makeFinding(
            "red",
            "prd_consistency",
            String(item["code"] || "deterministic_conflict"),
            String(item["location"] || item["page"] || prdRel),
            String(item["message"] || item["name"] || JSON.stringify(item)),
          ),
        );
      } else {
        out.push(makeFinding("red", "prd_consistency", "deterministic_conflict", prdRel, String(item)));
      }
    }
    return out;
  }
  if (isPlainRecord(det)) {
    for (const [key, value] of Object.entries(det)) {
      if (key === "count" || !Array.isArray(value)) continue;
      for (const item of value) {
        if (isPlainRecord(item)) {
          out.push(
            makeFinding(
              "red",
              "prd_consistency",
              String(item["code"] || `deterministic_conflict_${key}`),
              String(item["location"] || item["page"] || item["field"] || prdRel),
              String(item["message"] || item["name"] || JSON.stringify(item)),
            ),
          );
        } else {
          out.push(
            makeFinding(
              "red",
              "prd_consistency",
              `deterministic_conflict_${key}`,
              prdRel,
              String(item),
            ),
          );
        }
      }
    }
    const declaredCount = Number(det["count"] ?? 0);
    if (declaredCount > 0 && out.length === 0) {
      out.push(
        makeFinding(
          "red",
          "prd_consistency",
          "deterministic_conflict",
          prdRel,
          `PRD 与 Design 存在 ${declaredCount} 项确定性冲突`,
        ),
      );
    }
  }
  return out;
}

/**
 * 按写死规则对 `scaffold-check` 返回的 errors/warnings 去重与标注上游 Design 缺陷：
 * - `missing_design_role` 永不去重；
 * - 同参下若 `prd_consistency` 非 not_evaluated 且实际检出冲突，丢弃 `prd_deterministic_conflict`；
 * - 若 `prd_consistency` 已报 not_evaluated/module_scope_error，仅丢弃 `prd_consistency_not_evaluated`。
 */
export function dedupeScaffoldFindings(
  rawErrors: readonly unknown[],
  rawWarnings: readonly unknown[],
  prdRel: string,
  consistencyHasActualConflict: boolean,
  consistencyIsNotEvaluated: boolean,
): {
  readonly findings: PrdReviewFinding[];
  readonly dedupedCodes: string[];
  readonly upstreamDesignErrors: PrdReviewFinding[];
} {
  const findings: PrdReviewFinding[] = [];
  const dedupedCodes: string[] = [];
  const upstreamDesignErrors: PrdReviewFinding[] = [];

  for (const item of rawErrors) {
    let code: string;
    let msg: string;
    let loc: string;
    if (isPlainRecord(item)) {
      code = String(item["code"] || "prd_scaffold_error");
      msg = String(item["message"] || JSON.stringify(item));
      loc = String(item["block_id"] || item["file"] || prdRel);
    } else {
      code = "prd_scaffold_error";
      msg = String(item);
      loc = prdRel;
    }

    if (code === "prd_deterministic_conflict" && consistencyHasActualConflict) {
      dedupedCodes.push(code);
      continue;
    }
    if (code === "prd_consistency_not_evaluated" && consistencyIsNotEvaluated) {
      dedupedCodes.push(code);
      continue;
    }
    if (code.startsWith("design_")) {
      const decorated = makeFinding(
        "red",
        "prd_scaffold",
        code,
        "output/design/",
        `${msg}（上游 Design 缺陷，请先运行 design-review-check.ts）`,
      );
      upstreamDesignErrors.push(decorated);
      findings.push(decorated);
    } else {
      findings.push(makeFinding("red", "prd_scaffold", code, loc, msg));
    }
  }

  for (const item of rawWarnings) {
    if (isPlainRecord(item)) {
      findings.push(
        makeFinding(
          "risk",
          "prd_scaffold",
          String(item["code"] || "prd_scaffold_warning"),
          String(item["block_id"] || item["file"] || prdRel),
          String(item["message"] || JSON.stringify(item)),
        ),
      );
    } else {
      findings.push(makeFinding("risk", "prd_scaffold", "prd_scaffold_warning", prdRel, String(item)));
    }
  }
  return { findings, dedupedCodes, upstreamDesignErrors };
}
