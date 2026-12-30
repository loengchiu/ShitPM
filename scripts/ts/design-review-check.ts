/**
 * Design 6 合 1 只读聚合检查 CLI 入口（薄壳 ≤ 150 行，默认 json / --format text）。
 */

import { formatDesignReviewText, runDesignReviewCheck } from "./design/index.ts";
import { parseStrictArgs, requireNonBlankOption, writeJsonStdout, writeStderr } from "./lib/index.ts";

function main(): number {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    options: {
      "project-root": { type: "string" },
      "require-current-format": { type: "boolean", default: false },
      "strict-pending": { type: "boolean", default: false },
      module: { type: "string" },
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
  const fmt = String(v["format"] ?? "json");
  if (fmt !== "json" && fmt !== "text") {
    writeStderr(`--format 仅允许 json 或 text，实际为：${fmt}`);
    return 2;
  }
  const report = runDesignReviewCheck(rootRes.data, {
    requireCurrentFormat: v["require-current-format"] === true,
    strictPending: v["strict-pending"] === true,
    module: modRes.data ?? null,
  });
  if (fmt === "json") {
    writeJsonStdout(report);
  } else {
    process.stdout.write(`${formatDesignReviewText(report)}\n`);
  }
  return report.exit_code;
}

process.exitCode = main();
