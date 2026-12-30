/**
 * 项目级材料资产索引 CLI 入口（薄壳 ≤ 150 行）。
 */

import { resolve } from "node:path";
import { runSourceIndex } from "./design/index.ts";
import { parseStrictArgs, requireNonBlankOption, writeJsonStdout, writeStderr } from "./lib/index.ts";

function main(): number {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    options: {
      "project-root": { type: "string" },
      input: { type: "string", multiple: true, default: [] },
      "output-dir": { type: "string", default: ".workflow/runtime/materials" },
      force: { type: "boolean", default: false },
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
  const outRes = requireNonBlankOption(v["output-dir"], "--output-dir");
  if (!outRes.ok) {
    writeStderr(outRes.message);
    return 2;
  }
  const inputs = Array.isArray(v["input"]) ? v["input"] : [];
  const res = runSourceIndex({
    projectRoot: resolve(rootRes.data ?? process.cwd()),
    inputs,
    outputDir: outRes.data ?? ".workflow/runtime/materials",
    force: v["force"] === true,
  });
  if (!res.ok) {
    writeStderr(`项目级材料资产准备失败：${res.message}`);
    return 2;
  }
  writeJsonStdout(res.data);
  return 0;
}

process.exitCode = main();
