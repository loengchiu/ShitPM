/**
 * PRD 确定性硬检查 CLI 入口（薄壳 ≤ 150 行，保真默认 text / --format json）。
 */

import { resolve } from "node:path";
import {
  isFilePath,
  parseStrictArgs,
  readUtf8Safe,
  requireNonBlankOption,
  resolveExitCode,
  writeStderr,
  writeUtf8,
} from "./lib/index.ts";
import {
  findProjectRoot,
  formatStyleLintJson,
  formatStyleLintText,
  runStyleLintWithDiagnostics,
} from "./prd/index.ts";

function main(): number {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      format: { type: "string", default: "text" },
      output: { type: "string" },
      "project-root": { type: "string" },
    },
  });
  if (!parsed.ok) {
    writeStderr(parsed.message);
    return 2;
  }
  const prdArg = parsed.data.positionals[0];
  if (!prdArg || parsed.data.positionals.length !== 1) {
    writeStderr("用法错误：必须且只能传入一个 PRD 文件路径");
    return 2;
  }
  const fmt = String(parsed.data.values["format"] ?? "text");
  if (fmt !== "text" && fmt !== "json") {
    writeStderr(`--format 仅允许 text 或 json，实际为：${fmt}`);
    return 2;
  }
  const rootOpt = requireNonBlankOption(parsed.data.values["project-root"], "--project-root");
  if (!rootOpt.ok) {
    writeStderr(rootOpt.message);
    return 2;
  }
  const outputOpt = requireNonBlankOption(parsed.data.values["output"], "--output");
  if (!outputOpt.ok) {
    writeStderr(outputOpt.message);
    return 2;
  }

  const prdPath = resolve(prdArg);
  if (!isFilePath(prdPath)) {
    writeStderr(`错误: 文件不存在: ${prdPath}`);
    return 2;
  }
  const readRes = readUtf8Safe(prdPath);
  if (!readRes.ok) {
    writeStderr(`错误: 文件不可读: ${prdPath} (${readRes.message})`);
    return 2;
  }
  const projectRoot = rootOpt.data ?? findProjectRoot(prdPath);
  const { issues, warnings } = runStyleLintWithDiagnostics(readRes.data, projectRoot);
  for (const w of warnings) {
    writeStderr(w);
  }
  const jsonOutput = formatStyleLintJson(issues);
  if (outputOpt.data) {
    writeUtf8(resolve(outputOpt.data), jsonOutput);
  }
  if (fmt === "json") {
    process.stdout.write(`${jsonOutput}\n`);
  } else {
    process.stdout.write(`${formatStyleLintText(issues)}\n`);
  }
  return resolveExitCode({
    hasBusinessFailure: issues.some((item) => item.severity === "error"),
  });
}

process.exitCode = main();
