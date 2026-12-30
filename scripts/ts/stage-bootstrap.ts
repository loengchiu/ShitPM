#!/usr/bin/env node
/**
 * ShitPM 阶段一键启动 CLI 入口（薄壳 ≤ 120 行，4.3.0 T-3）。
 */

import { resolve } from "node:path";
import { isContextMode, isContextStage, runStageBootstrap } from "./context/index.ts";
import { parseStrictArgs, requireNonBlankOption, writeJsonStdout, writeStderr } from "./lib/index.ts";

const REPO_ROOT = resolve(import.meta.dirname, "..", "..");
const strOpt = (v: string | boolean | string[] | undefined): string | undefined => (typeof v === "string" ? v : undefined);
const arrOpt = (v: string | boolean | string[] | undefined): string[] =>
  Array.isArray(v) ? v : typeof v === "string" ? [v] : [];

const HELP_TEXT = [
  "用法：node scripts/ts/stage-bootstrap.ts --project-root <dir> --stage <stage> [选项]",
  "说明：进程内合并 stage-context + design-index slice（传 --module 时）+ context-pack（保留 closure_source_hashes 兼容 --verify-run）。",
  "选项：--bundle-root --mode --pass --role --pack --card --example --module --page --applicability-json --output-dir --max-tokens --fail-on-budget --dry-run --help",
].join("\n") + "\n";

function main(): number {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(HELP_TEXT);
    return 0;
  }
  const parsed = parseStrictArgs({
    args: argv,
    options: {
      "project-root": { type: "string" }, "bundle-root": { type: "string" },
      stage: { type: "string" }, mode: { type: "string" }, pass: { type: "string" }, role: { type: "string" },
      pack: { type: "string", multiple: true }, card: { type: "string", multiple: true }, example: { type: "string", multiple: true },
      module: { type: "string" }, page: { type: "string" },
      "applicability-json": { type: "string" }, "output-dir": { type: "string" },
      "max-tokens": { type: "string" }, "fail-on-budget": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
    },
  });
  if (!parsed.ok) { writeStderr(`启动失败：${parsed.message}`); return 2; }
  const v = parsed.data.values;
  const stageRes = requireNonBlankOption(v["stage"], "--stage");
  if (!stageRes.ok || !stageRes.data || !isContextStage(stageRes.data)) {
    writeStderr("启动失败：--stage 必填且须为 align/design/prd/prototype/review/fix");
    return 2;
  }
  const modeRes = requireNonBlankOption(v["mode"], "--mode");
  if (!modeRes.ok || (modeRes.data !== undefined && !isContextMode(modeRes.data))) {
    writeStderr("启动失败：--mode 须为 simple 或 full");
    return 2;
  }
  const modRes = requireNonBlankOption(v["module"], "--module");
  const pageRes = requireNonBlankOption(v["page"], "--page");
  if (!modRes.ok || !pageRes.ok) {
    writeStderr(`启动失败：${!modRes.ok ? modRes.message : !pageRes.ok ? pageRes.message : ""}`);
    return 2;
  }
  if (pageRes.data && !modRes.data) { writeStderr("启动失败：--page 必须与 --module 一起使用"); return 2; }
  const maxRaw = strOpt(v["max-tokens"]);
  let maxTokens: number | undefined;
  if (maxRaw !== undefined) {
    if (!/^-?\d+$/.test(maxRaw.trim()) || (maxTokens = Number.parseInt(maxRaw, 10)) < 0) {
      writeStderr(`启动失败：--max-tokens 必须为非负整数: ${maxRaw}`);
      return 2;
    }
  }
  if (v["fail-on-budget"] && maxTokens === undefined) {
    writeStderr("启动失败：--fail-on-budget 必须与 --max-tokens 一起使用");
    return 2;
  }
  const result = runStageBootstrap({
    projectRoot: resolve(strOpt(v["project-root"]) ?? process.cwd()),
    bundleRoot: resolve(strOpt(v["bundle-root"]) ?? REPO_ROOT),
    stage: stageRes.data, mode: modeRes.data, pass: strOpt(v["pass"]), role: strOpt(v["role"]),
    packs: arrOpt(v["pack"]), cards: arrOpt(v["card"]), examples: arrOpt(v["example"]),
    module: modRes.data, page: pageRes.data, applicabilityJson: strOpt(v["applicability-json"]),
    outputDir: strOpt(v["output-dir"]), maxTokens, failOnBudget: v["fail-on-budget"] === true, dryRun: v["dry-run"] === true,
  });
  writeJsonStdout(result.payload);
  return result.exit_code;
}

process.exitCode = main();
