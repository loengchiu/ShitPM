/**
 * `stage-verify` 默认紧凑文本格式化核心（迁自 scripts/python/stage-verify.py `format_text`）。
 */

import { isPlainRecord } from "../../lib/index.ts";
import type { StageVerifyResult } from "./types-core.ts";

function summarizeDiagBucket(bucket: unknown): readonly [number, readonly string[]] {
  if (Array.isArray(bucket)) {
    return [bucket.length, bucket.map((item) => String(item))];
  }
  if (isPlainRecord(bucket)) {
    const items: string[] = [];
    for (const [k, v] of Object.entries(bucket)) {
      if (k === "count") {
        continue;
      }
      if (Array.isArray(v)) {
        for (const entry of v) {
          items.push(`${k}: ${String(entry)}`);
        }
      }
    }
    const countVal = bucket["count"];
    if (typeof countVal === "number" && Number.isInteger(countVal)) {
      return [countVal, items];
    }
    return [items.length, items];
  }
  return [0, []];
}

export function formatStageVerifyText(result: StageVerifyResult, verbose = false): string {
  const summary = result.summary;
  const partialPrefix = result.is_partial ? `[PARTIAL:${result.execution_scope || "partial"}] ` : "";
  const lines: string[] = [
    `${partialPrefix}stage=${result.stage} exit=${result.exit_code} | ` +
      `ok=${summary.ok} red=${summary.red} risk=${summary.risk} ` +
      `skipped=${summary.skipped} tool_errors=${summary.tool_errors}`,
  ];

  for (const [target, info] of Object.entries(result.stages)) {
    const s = info.summary;
    lines.push(
      `  - ${target}: exit=${info.exit_code} | ` +
        `ok=${s.ok} red=${s.red} risk=${s.risk} ` +
        `skipped=${s.skipped} tool_errors=${s.tool_errors}`,
    );

    const baseline = info.out_of_scope_baseline;
    if (isPlainRecord(baseline) && typeof baseline["count"] === "number" && baseline["count"] > 0) {
      const byFile = baseline["by_file"];
      const byStep = baseline["by_step"];
      const byMap = isPlainRecord(byFile) ? byFile : isPlainRecord(byStep) ? byStep : {};
      const entries = Object.entries(byMap);
      const filesStr = entries
        .map(([k, v]) => (entries.length > 1 ? `${k}(${String(v)})` : k))
        .join(", ");
      const bParts: string[] = [];
      const redCount = typeof baseline["red_count"] === "number" ? baseline["red_count"] : 0;
      const riskCount = typeof baseline["risk_count"] === "number" ? baseline["risk_count"] : 0;
      if (redCount > 0) bParts.push(`out_of_scope_reds=${redCount}`);
      if (riskCount > 0) bParts.push(`out_of_scope_risks=${riskCount}`);
      lines.push(`      [BASELINE] ${bParts.join(" ")} (${filesStr})`);
    }

    if (verbose) {
      for (const chk of info.checks) {
        lines.push(`      * ${chk.name}: ${chk.status}`);
      }
      for (const sk of info.skipped_details) {
        lines.push(`      [SKIPPED] ${sk.name}: ${sk.reason || "未提供跳过原因"}`);
      }
      if (info.prd_diagnostics) {
        const [omCount, omItems] = summarizeDiagBucket(info.prd_diagnostics.possible_omissions);
        const [semCount, semItems] = summarizeDiagBucket(info.prd_diagnostics.needs_semantic_judgment);
        lines.push(
          `      [DIAG] prd_consistency: possible_omissions=${omCount} needs_semantic_judgment=${semCount}`,
        );
        for (const item of omItems.slice(0, 5)) {
          lines.push(`        - omission: ${item}`);
        }
        for (const item of semItems.slice(0, 5)) {
          lines.push(`        - semantic: ${item}`);
        }
      }
    }
  }

  for (const item of result.tool_errors) {
    lines.push(`[TOOL_ERROR] ${item.source} ${item.code} @ ${item.location}: ${item.reason}`);
  }
  for (const item of result.failures) {
    lines.push(`[RED] ${item.source} ${item.code} @ ${item.location}: ${item.reason}`);
  }
  if (verbose) {
    for (const item of result.risks) {
      lines.push(`[RISK] ${item.source} ${item.code} @ ${item.location}: ${item.reason}`);
    }
  }

  return lines.join("\n");
}
