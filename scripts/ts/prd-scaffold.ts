/**
 * ShitPM PRD 双区脚手架 CLI 入口（薄壳 ≤ 150 行）。
 */

import { resolve } from "node:path";
import {
  parseStrictArgs,
  requireNonBlankOption,
  writeJsonStdout,
  writeStderr,
  writeUtf8,
} from "./lib/index.ts";
import { runPrdScaffold, runPrdSlots } from "./prd/index.ts";

function main(): number {
  const rawArgs = process.argv.slice(2);
  const first = rawArgs[0];
  if (first === "export-slots" || first === "merge-slots") {
    const parsed = parseStrictArgs({
      args: rawArgs.slice(1),
      options: {
        "project-root": { type: "string" },
        module: { type: "string" },
        "prd-file": { type: "string" },
        iteration: { type: "string" },
        "scope-kind": { type: "string" },
        write: { type: "boolean", default: false },
        ...(first === "merge-slots" ? { "clean-slots": { type: "boolean", default: false } } : {}),
      },
    });
    if (!parsed.ok) {
      writeStderr(parsed.message);
      return 2;
    }
    const v = parsed.data.values;
    const rootRes = requireNonBlankOption(v["project-root"], "--project-root");
    const modRes = requireNonBlankOption(v["module"], "--module");
    if (!rootRes.ok || !rootRes.data) {
      writeStderr(rootRes.ok ? "缺少必填参数 --project-root" : rootRes.message);
      return 2;
    }
    if (!modRes.ok || !modRes.data) {
      writeStderr(modRes.ok ? "缺少必填参数 --module" : modRes.message);
      return 2;
    }
    const { report, exitCode } = runPrdSlots({
      command: first,
      projectRoot: rootRes.data,
      module: modRes.data,
      prdFile: typeof v["prd-file"] === "string" ? v["prd-file"] : null,
      iteration: typeof v["iteration"] === "string" ? v["iteration"] : null,
      scopeKind: typeof v["scope-kind"] === "string" ? v["scope-kind"] : null,
      write: v["write"] === true,
      cleanSlots: v["clean-slots"] === true,
    });
    writeJsonStdout(report);
    return exitCode;
  }

  const parsed = parseStrictArgs({
    args: rawArgs,
    options: {
      "project-root": { type: "string" },
      check: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      write: { type: "boolean", default: false },
      module: { type: "string" },
      "prd-file": { type: "string" },
      iteration: { type: "string" },
      "scope-kind": { type: "string" },
      date: { type: "string" },
      report: { type: "string" },
    },
  });
  if (!parsed.ok) {
    writeStderr(parsed.message);
    return 2;
  }
  const v = parsed.data.values;
  const modeCount = [v["check"] === true, v["dry-run"] === true, v["write"] === true].filter(Boolean).length;
  if (modeCount > 1) {
    writeStderr("--check / --dry-run / --write 互斥，不能同时指定");
    return 2;
  }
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
  const mode: "check" | "dry-run" | "write" = v["check"] === true ? "check" : v["write"] === true ? "write" : "dry-run";
  const { report, exitCode } = runPrdScaffold({
    projectRoot: rootRes.data,
    mode,
    module: modRes.data ?? null,
    prdFile: typeof v["prd-file"] === "string" ? v["prd-file"] : null,
    iteration: typeof v["iteration"] === "string" ? v["iteration"] : null,
    scopeKind: typeof v["scope-kind"] === "string" ? v["scope-kind"] : null,
    date: typeof v["date"] === "string" ? v["date"] : null,
  });
  writeJsonStdout(report);
  if (typeof v["report"] === "string" && v["report"].trim()) {
    writeUtf8(resolve(v["report"]), `${JSON.stringify(report, null, 2)}\n`);
  }
  return exitCode;
}

process.exitCode = main();
