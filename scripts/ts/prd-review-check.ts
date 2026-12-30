/**
 * PRD 3 合 1 只读聚合检查 CLI 入口（薄壳 ≤ 150 行，保真默认 json / --format text）。
 */

import { parseStrictArgs, requireNonBlankOption, writeJsonStdout, writeStderr } from "./lib/index.ts";
import { formatPrdReviewText, runPrdReviewCheck } from "./prd/index.ts";

function main(): number {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    options: {
      "project-root": { type: "string" },
      module: { type: "string" },
      "prd-file": { type: "string" },
      iteration: { type: "string" },
      "scope-kind": { type: "string" },
      "allow-stale-warn": { type: "boolean", default: false },
      format: { type: "string", default: "json" },
    },
  });
  if (!parsed.ok) {
    writeStderr(parsed.message);
    return 2;
  }
  const v = parsed.data.values;
  const rootRes = requireNonBlankOption(v["project-root"], "--project-root");
  if (!rootRes.ok || !rootRes.data) {
    writeStderr(rootRes.ok ? "缺少必填参数 --project-root" : rootRes.message);
    return 2;
  }
  const modRes = requireNonBlankOption(v["module"], "--module");
  if (!modRes.ok) {
    writeStderr(modRes.message);
    return 2;
  }
  const scopeKind = typeof v["scope-kind"] === "string" ? v["scope-kind"] : null;
  if (scopeKind !== null && scopeKind !== "baseline" && scopeKind !== "delta") {
    writeStderr(`--scope-kind 仅允许 baseline 或 delta，实际为：${scopeKind}`);
    return 2;
  }
  const fmt = String(v["format"] ?? "json");
  if (fmt !== "json" && fmt !== "text") {
    writeStderr(`--format 仅允许 json 或 text，实际为：${fmt}`);
    return 2;
  }
  const report = runPrdReviewCheck({
    projectRoot: rootRes.data,
    module: modRes.data ?? null,
    prdFile: typeof v["prd-file"] === "string" ? v["prd-file"] : null,
    iteration: typeof v["iteration"] === "string" ? v["iteration"] : null,
    scopeKind,
    allowStaleWarn: v["allow-stale-warn"] === true,
    baseEnv: process.env,
  });
  if (fmt === "json") {
    writeJsonStdout(report);
  } else {
    process.stdout.write(`${formatPrdReviewText(report)}\n`);
  }
  return report.exit_code;
}

process.exitCode = main();
