#!/usr/bin/env node
/**
 * ShitPM Prototype 专属只读审计 CLI 入口（迁自 scripts/spm-prototype-audit.mjs）。
 */

import { parseStrictArgs, requireNonBlankOption, writeJsonStdout } from "./lib/index.ts";
import { runSpmPrototypeAudit } from "./prototype/index.ts";

function printHelp(): void {
  process.stdout.write(
    `用法: node scripts/ts/spm-prototype-audit.ts [--project-root <原型目录>] [<原型目录>]\n\n` +
      `只读运行 10 条 ShitPM 专属规则，覆盖 src/pages/**、src/lib/**、src/styles/** 与 src/**/*.css，自动跳过 vendor/tone/ 与 src/generated/。\n` +
      `干净时退出 0；有违规时输出明细并退出 1；参数错误或扫出 0 文件时退出 2。\n`,
  );
}

function main(): void {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    options: {
      "project-root": { type: "string" },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: true,
  });
  if (!parsed.ok) {
    writeJsonStdout({ ok: false, error: parsed.message });
    process.exitCode = 2;
    return;
  }
  if (parsed.data.values["help"] === true) {
    printHelp();
    process.exitCode = 0;
    return;
  }
  const flagRoot = requireNonBlankOption(parsed.data.values["project-root"], "--project-root");
  if (!flagRoot.ok) {
    writeJsonStdout({ ok: false, error: flagRoot.message });
    process.exitCode = 2;
    return;
  }
  if (parsed.data.positionals.length > 1) {
    writeJsonStdout({ ok: false, error: `过多位置参数：${parsed.data.positionals.join(" ")}` });
    process.exitCode = 2;
    return;
  }
  const positionalRoot = parsed.data.positionals[0];
  const projectRoot = flagRoot.data ?? positionalRoot ?? ".";
  const result = runSpmPrototypeAudit(projectRoot);
  writeJsonStdout(result.payload);
  process.exitCode = result.exitCode;
}

main();
