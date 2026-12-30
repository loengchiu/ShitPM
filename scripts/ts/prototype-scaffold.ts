#!/usr/bin/env node
/**
 * ShitPM 原型双层脚手架 CLI 入口（迁自 scripts/python/prototype-scaffold.py）。
 */

import { join, resolve } from "node:path";
import { parseStrictArgs, requireNonBlankOption, writeJsonStdout } from "./lib/index.ts";
import { runPrototypeScaffold } from "./prototype/index.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const TEMPLATE_DIR = join(REPO_ROOT, "templates", "prototype");

function main(): void {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    options: {
      "project-root": { type: "string" },
      check: { type: "boolean" },
      "dry-run": { type: "boolean" },
      write: { type: "boolean" },
      module: { type: "string" },
      report: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (!parsed.ok) {
    writeJsonStdout({ ok: false, errors: [{ code: "invalid_args", message: parsed.message }] });
    process.exitCode = 2;
    return;
  }
  const v = parsed.data.values;
  if (v["help"] === true) {
    process.stdout.write(
      "用法: node scripts/ts/prototype-scaffold.ts --project-root <dir> [--check | --dry-run | --write] [--module <模块>] [--report <json>]\n",
    );
    process.exitCode = 0;
    return;
  }
  const root = requireNonBlankOption(v["project-root"], "--project-root");
  if (!root.ok || !root.data) {
    writeJsonStdout({ ok: false, errors: [{ code: "invalid_args", message: root.ok ? "缺少必填参数 --project-root" : root.message }] });
    process.exitCode = 2;
    return;
  }
  const modRes = requireNonBlankOption(v["module"], "--module");
  if (!modRes.ok) {
    writeJsonStdout({ ok: false, errors: [{ code: "invalid_args", message: modRes.message }] });
    process.exitCode = 2;
    return;
  }
  const modes = [v["check"] === true, v["dry-run"] === true, v["write"] === true].filter(Boolean).length;
  if (modes > 1) {
    writeJsonStdout({ ok: false, errors: [{ code: "invalid_args", message: "--check、--dry-run、--write 互斥，只能传一个" }] });
    process.exitCode = 2;
    return;
  }
  const mode = v["check"] === true ? "check" : v["write"] === true ? "write" : "dry-run";
  const result = runPrototypeScaffold({
    projectRoot: root.data,
    mode,
    templateDir: TEMPLATE_DIR,
    module: modRes.data ?? null,
    reportPath: typeof v["report"] === "string" ? v["report"] : null,
    linkVendorTone: process.env["SHITPM_TEST_LINK_VENDOR"] === "1",
  });
  writeJsonStdout(result.report);
  process.exitCode = result.exitCode;
}

main();
