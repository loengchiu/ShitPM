#!/usr/bin/env node
/**
 * Prototype Design 确定性一致性检查 CLI 入口。
 */

import { parseStrictArgs, requireNonBlankOption, writeJsonStdout } from "./lib/index.ts";
import { makeFatalPayload, runPrototypeConsistencyCheck } from "./prototype/index.ts";

function main(): void {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    options: {
      "project-root": { type: "string" },
      module: { type: "string" },
      "prototype-src": { type: "string" },
      "design-manifest": { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (!parsed.ok) {
    writeJsonStdout(makeFatalPayload(parsed.message).payload);
    process.exitCode = 2;
    return;
  }
  const v = parsed.data.values;
  if (v["help"] === true) {
    process.stdout.write(
      "用法: node scripts/ts/prototype-consistency-check.ts --project-root <dir> [--module <模块>] [--prototype-src <dir>] [--design-manifest <file>]\n",
    );
    process.exitCode = 0;
    return;
  }
  const root = requireNonBlankOption(v["project-root"], "--project-root");
  if (!root.ok || !root.data) {
    writeJsonStdout(makeFatalPayload(root.ok ? "缺少必填参数 --project-root" : root.message).payload);
    process.exitCode = 2;
    return;
  }
  const modRes = requireNonBlankOption(v["module"], "--module");
  if (!modRes.ok) {
    writeJsonStdout(makeFatalPayload(modRes.message).payload);
    process.exitCode = 2;
    return;
  }
  const res = runPrototypeConsistencyCheck({
    projectRoot: root.data,
    module: modRes.data ?? null,
    prototypeSrc: typeof v["prototype-src"] === "string" ? v["prototype-src"] : null,
    designManifest: typeof v["design-manifest"] === "string" ? v["design-manifest"] : null,
  });
  writeJsonStdout(res.payload);
  process.exitCode = res.exitCode;
}

main();
