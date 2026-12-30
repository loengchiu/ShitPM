#!/usr/bin/env node
/**
 * Prototype Mark notes.md 机械抽取 CLI 入口（迁自 scripts/python/prototype-mark-notes.py，4.2.7 T-4）。
 */

import { existsSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseStrictArgs, requireNonBlankOption } from "./lib/index.ts";
import { runPrototypeMarkNotes } from "./prototype/index.ts";

function main(): void {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    options: {
      design: { type: "string" },
      module: { type: "string" },
      "legacy-regex": { type: "boolean" },
      write: { type: "boolean" },
      check: { type: "boolean" },
      "overwrite-reset": { type: "boolean" },
      report: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: true,
  });
  if (!parsed.ok) {
    process.stderr.write(`${parsed.message}\n`);
    process.exitCode = 2;
    return;
  }
  const v = parsed.data.values;
  if (v["help"] === true) {
    process.stdout.write(
      `用法: node scripts/ts/prototype-mark-notes.ts <项目根> [--design <md>] [--module <模块>] [--legacy-regex] [--write] [--check] [--overwrite-reset] [--report <json>]\n`,
    );
    process.exitCode = 0;
    return;
  }
  const projectRoot = parsed.data.positionals[0];
  if (!projectRoot || parsed.data.positionals.length !== 1) {
    process.stderr.write("参数错误：请传入单个 <项目根> 位置参数\n");
    process.exitCode = 2;
    return;
  }
  const modRes = requireNonBlankOption(v["module"], "--module");
  if (!modRes.ok) {
    process.stderr.write(`${modRes.message}\n`);
    process.exitCode = 2;
    return;
  }
  const write = v["write"] === true;
  const check = v["check"] === true;
  const reportPath = typeof v["report"] === "string" ? v["report"] : null;
  if (check && (write || reportPath !== null)) {
    process.stderr.write("参数错误：--check 严格只读，与 --write、--report 互斥\n");
    process.exitCode = 2;
    return;
  }
  const legacyRegex = v["legacy-regex"] === true;
  const designFile = typeof v["design"] === "string" ? v["design"] : null;
  if (modRes.data && (legacyRegex || designFile !== null)) {
    process.stderr.write("参数错误：--module 仅支持 IR v2 模式，禁止与 --legacy-regex 或 --design 同传\n");
    process.exitCode = 2;
    return;
  }
  const result = runPrototypeMarkNotes({
    projectRoot,
    designFile,
    module: modRes.data ?? null,
    legacyRegex,
    write,
    check,
    overwriteReset: v["overwrite-reset"] === true,
    reportPath,
  });
  if (result.exitCode === 2) {
    process.stderr.write(`${result.error ?? "执行失败"}\n`);
    process.exitCode = 2;
    return;
  }
  if (write && !check && result.shouldDeleteTodo) {
    const todoOut = join(resolve(projectRoot), "output", "prototype", "notes.todo.md");
    if (existsSync(todoOut)) unlinkSync(todoOut);
  }
  process.stdout.write(result.summaryText);
  process.exitCode = result.exitCode;
}

main();
