/**
 * PRD 与 Design 确定性结构对比 CLI 入口（薄壳 ≤ 150 行）。
 */

import { readFileSync } from "node:fs";
import {
  getErrnoCode,
  parseStrictArgs,
  requireNonBlankOption,
  writeJsonStdout,
  writeStderr,
} from "./lib/index.ts";
import { runPrdConsistencyCheck } from "./prd/index.ts";

function readStdinIfPiped(): string | null {
  if (process.stdin.isTTY) return null;
  try {
    const raw = readFileSync(0, "utf8");
    return raw.trim() ? raw : null;
  } catch (err) {
    const code = getErrnoCode(err);
    if (code === "EAGAIN" || code === "EBADF" || code === "EINVAL" || code === "EOF") {
      return null;
    }
    throw err;
  }
}

function main(): number {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    options: {
      "project-root": { type: "string", default: "." },
      module: { type: "string" },
      "prd-file": { type: "string" },
      iteration: { type: "string" },
      "scope-kind": { type: "string" },
      "allow-no-prd": { type: "boolean", default: false },
      legacy: { type: "boolean", default: false },
    },
  });
  if (!parsed.ok) {
    writeStderr(parsed.message);
    return 2;
  }
  const v = parsed.data.values;
  const rootRes = requireNonBlankOption(v["project-root"], "--project-root");
  if (!rootRes.ok) {
    writeStderr(rootRes.message);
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
  const prdFile = typeof v["prd-file"] === "string" ? v["prd-file"] : null;
  const stdinContent = prdFile ? null : readStdinIfPiped();

  const result = runPrdConsistencyCheck({
    projectRoot: rootRes.data ?? ".",
    module: modRes.data ?? null,
    prdFile,
    iteration: typeof v["iteration"] === "string" ? v["iteration"] : null,
    scopeKind,
    allowNoPrd: v["allow-no-prd"] === true,
    legacy: v["legacy"] === true,
    stdinContent,
  });
  for (const msg of result.stderrMessages) {
    writeStderr(msg);
  }
  writeJsonStdout(result.report);
  return result.exitCode;
}

process.exitCode = main();
