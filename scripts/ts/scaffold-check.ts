#!/usr/bin/env node
/**
 * ShitPM PRD/原型脚手架只读门禁 CLI 入口（保真默认 text / --format json）。
 */

import { parseStrictArgs, requireNonBlankOption, writeJsonStdout, writeStderr } from "./lib/index.ts";
import { runScaffoldCheck } from "./verify/index.ts";

function main(): void {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    options: {
      "project-root": { type: "string" },
      target: { type: "string", default: "all" },
      module: { type: "string" },
      "prd-file": { type: "string" },
      iteration: { type: "string" },
      "scope-kind": { type: "string" },
      "allow-stale-warn": { type: "boolean", default: false },
      format: { type: "string", default: "text" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (!parsed.ok) {
    writeStderr(parsed.message);
    process.exitCode = 2;
    return;
  }
  const v = parsed.data.values;
  if (v["help"] === true) {
    process.stdout.write(
      "用法: node scripts/ts/scaffold-check.ts --project-root <dir> [--target all|prd|prototype] [--module <模块>] [--prd-file <file>] [--iteration <ver>] [--scope-kind baseline|delta] [--allow-stale-warn] [--format text|json]\n",
    );
    process.exitCode = 0;
    return;
  }
  const rootRes = requireNonBlankOption(v["project-root"], "--project-root");
  if (!rootRes.ok || !rootRes.data) {
    writeStderr(rootRes.ok ? "缺少必填参数 --project-root" : rootRes.message);
    process.exitCode = 2;
    return;
  }
  const target = String(v["target"] ?? "all");
  if (target !== "all" && target !== "prd" && target !== "prototype") {
    writeStderr(`--target 仅允许 all、prd 或 prototype，实际为：${target}`);
    process.exitCode = 2;
    return;
  }
  const fmt = String(v["format"] ?? "text");
  if (fmt !== "text" && fmt !== "json") {
    writeStderr(`--format 仅允许 text 或 json，实际为：${fmt}`);
    process.exitCode = 2;
    return;
  }
  const scopeKind = typeof v["scope-kind"] === "string" ? v["scope-kind"] : null;
  if (scopeKind !== null && scopeKind !== "baseline" && scopeKind !== "delta") {
    writeStderr(`--scope-kind 仅允许 baseline 或 delta，实际为：${scopeKind}`);
    process.exitCode = 2;
    return;
  }
  const modRes = requireNonBlankOption(v["module"], "--module");
  if (!modRes.ok) {
    writeStderr(modRes.message);
    process.exitCode = 2;
    return;
  }
  const outcome = runScaffoldCheck(rootRes.data, {
    target,
    module: modRes.data ?? null,
    prdFile: typeof v["prd-file"] === "string" ? v["prd-file"] : null,
    iteration: typeof v["iteration"] === "string" ? v["iteration"] : null,
    scopeKind,
    allowStaleWarn: v["allow-stale-warn"] === true,
  });
  if (fmt === "json") writeJsonStdout(outcome.report);
  else process.stdout.write(`${outcome.text}\n`);
  process.exitCode = outcome.exitCode;
}

main();
