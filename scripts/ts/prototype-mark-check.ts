#!/usr/bin/env node
/**
 * 只读校验 Prototype Mark notes.md、路由标题和页面 DOM 锚点 CLI 入口。
 */

import { parseStrictArgs, requireNonBlankOption, writeJsonStdout } from "./lib/index.ts";
import { runPrototypeMarkCheck } from "./prototype/index.ts";

function main(): void {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    options: {
      "project-root": { type: "string" },
      module: { type: "string" },
      "allow-stale-warn": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (!parsed.ok) {
    writeJsonStdout({ ok: false, skipped: false, error: parsed.message, errors: [{ code: "invalid_args", message: parsed.message }], warnings: [], stats: {} });
    process.exitCode = 2;
    return;
  }
  const v = parsed.data.values;
  if (v["help"] === true) {
    process.stdout.write("用法: node scripts/ts/prototype-mark-check.ts [--project-root <dir>] [--module <模块>] [--allow-stale-warn]\n");
    process.exitCode = 0;
    return;
  }
  const modRes = requireNonBlankOption(v["module"], "--module");
  if (!modRes.ok) {
    writeJsonStdout({ ok: false, skipped: false, error: modRes.message, errors: [{ code: "invalid_module", message: modRes.message }], warnings: [], stats: {} });
    process.exitCode = 2;
    return;
  }
  const root = typeof v["project-root"] === "string" ? v["project-root"] : ".";
  const result = runPrototypeMarkCheck(root, {
    allowStaleWarn: v["allow-stale-warn"] === true,
    module: modRes.data ?? null,
  });
  writeJsonStdout(result.payload);
  process.exitCode = result.exitCode;
}

main();
