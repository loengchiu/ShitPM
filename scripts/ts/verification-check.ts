/**
 * output/verification/ 验证包只读检查 CLI 入口（薄壳 ≤ 150 行，默认 json / --format text）。
 */

import { formatVerificationText, runVerificationCheck } from "./design/index.ts";
import { parseStrictArgs, requireNonBlankOption, writeJsonStdout, writeStderr } from "./lib/index.ts";

function main(): number {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    options: {
      "project-root": { type: "string", default: "." },
      format: { type: "string", default: "json" },
    },
  });
  if (!parsed.ok) {
    writeStderr(parsed.message);
    return 2;
  }
  const rootRes = requireNonBlankOption(parsed.data.values["project-root"], "--project-root");
  if (!rootRes.ok || !rootRes.data) {
    writeStderr(rootRes.ok ? "参数 --project-root 不能为空" : rootRes.message);
    return 2;
  }
  const fmt = String(parsed.data.values["format"] ?? "json");
  if (fmt !== "json" && fmt !== "text") {
    writeStderr(`--format 仅允许 json 或 text，实际为：${fmt}`);
    return 2;
  }
  const res = runVerificationCheck(rootRes.data);
  if (!res.ok) {
    writeStderr(`错误：${res.message}`);
    return 2;
  }
  if (fmt === "json") {
    writeJsonStdout(res.data);
  } else {
    process.stdout.write(`${formatVerificationText(res.data)}\n`);
  }
  return res.data.status === "failed" ? 1 : 0;
}

process.exitCode = main();
