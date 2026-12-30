/**
 * 按 bundle manifest 编译 ShitPM Design / PRD 运行时上下文包（薄 CLI 壳 ≤ 105 行）。
 * 迁自 scripts/python/context-pack.py，4.3.0 T-3 抽离 `compileContextPack`。
 */
import { resolve } from "node:path";
import { compileContextPack, isContextMode, isContextStage, loadContextManifest, verifyRun, type ContextError } from "./context/index.ts";
import { parseStrictArgs, requireNonBlankOption, writeJsonStdout, writeStderr } from "./lib/index.ts";

const REPO_ROOT = resolve(import.meta.dirname, "..", "..");
const strOpt = (v: string | boolean | string[] | undefined): string | undefined => (typeof v === "string" ? v : undefined);
const arrOpt = (v: string | boolean | string[] | undefined): string[] => Array.isArray(v) ? v : typeof v === "string" ? [v] : [];

function main(): number {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    options: {
      "project-root": { type: "string" }, "bundle-root": { type: "string" },
      stage: { type: "string" }, mode: { type: "string" }, pass: { type: "string" }, role: { type: "string" },
      pack: { type: "string", multiple: true }, card: { type: "string", multiple: true }, example: { type: "string", multiple: true },
      module: { type: "string" }, page: { type: "string" },
      "applicability-json": { type: "string" }, "output-dir": { type: "string" },
      "list-packs": { type: "boolean", default: false }, "dry-run": { type: "boolean", default: false },
      "verify-run": { type: "boolean", default: false }, "max-tokens": { type: "string" }, "fail-on-budget": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (!parsed.ok) { writeStderr(`上下文装载失败：${parsed.message}`); return 2; }
  const { values } = parsed.data;
  if (values["help"] === true) {
    process.stdout.write(
      "用法: node scripts/ts/context-pack.ts --stage <align|design|prd|prototype|review|fix> [--mode <simple|full>] [--pass <p>] [--role <r>] [--pack <n>] [--card <c>] [--example <e>] [--module <m>] [--page <p>] [--applicability-json <json>] [--project-root <dir>] [--bundle-root <dir>] [--output-dir <dir>] [--list-packs] [--dry-run] [--verify-run] [--max-tokens <n>] [--fail-on-budget]\n",
    );
    return 0;
  }
  const stageRes = requireNonBlankOption(values["stage"], "--stage");
  if (!stageRes.ok || !stageRes.data || !isContextStage(stageRes.data)) { writeStderr("上下文装载失败：--stage 必填且须为 align/design/prd/prototype/review/fix"); return 2; }
  const modeRes = requireNonBlankOption(values["mode"], "--mode");
  if (!modeRes.ok || (modeRes.data !== undefined && !isContextMode(modeRes.data))) { writeStderr("上下文装载失败：--mode 须为 simple 或 full"); return 2; }
  const modRes = requireNonBlankOption(values["module"], "--module");
  const pageRes = requireNonBlankOption(values["page"], "--page");
  if (!modRes.ok || !pageRes.ok) { writeStderr(`上下文装载失败：${!modRes.ok ? modRes.message : !pageRes.ok ? pageRes.message : ""}`); return 2; }
  const maxRaw = strOpt(values["max-tokens"]);
  let maxTokens: number | undefined;
  if (maxRaw !== undefined && (!/^-?\d+$/.test(maxRaw.trim()) || (maxTokens = Number.parseInt(maxRaw, 10)) < 0)) {
    writeStderr(`上下文装载失败：--max-tokens 必须为非负整数: ${maxRaw}`);
    return 2;
  }
  if (values["fail-on-budget"] && maxTokens === undefined) { writeStderr("上下文装载失败：--fail-on-budget 必须与 --max-tokens 一起使用"); return 2; }
  if (pageRes.data && !modRes.data && !values["verify-run"]) { writeStderr("上下文装载失败：--page 必须与 --module 一起使用"); return 2; }

  const stage = stageRes.data;
  const projectRoot = resolve(strOpt(values["project-root"]) ?? process.cwd());
  const bundleRoot = resolve(strOpt(values["bundle-root"]) ?? REPO_ROOT);
  const outputDirRaw = strOpt(values["output-dir"]);
  if (values["verify-run"] || values["list-packs"]) {
    try {
      const manifest = loadContextManifest(bundleRoot);
      if (values["verify-run"]) {
        const result = verifyRun(projectRoot, stage, { bundleRoot, runPath: outputDirRaw, page: pageRes.data });
        writeJsonStdout(result);
        return result.valid ? 0 : 1;
      }
      for (const [name, spec] of Object.entries(manifest.stages[stage]?.packs ?? {})) {
        process.stdout.write(`${name}: ${spec.purpose ?? ""}\n`);
      }
      return 0;
    } catch (err) {
      const cErr: ContextError = err instanceof Error ? err : new Error(String(err));
      writeStderr(`上下文装载失败：${cErr.message}`);
      return cErr.isToolError ? 2 : 1;
    }
  }
  const res = compileContextPack({
    projectRoot, bundleRoot, stage, mode: modeRes.data, pass: strOpt(values["pass"]), role: strOpt(values["role"]),
    packs: arrOpt(values["pack"]), cards: arrOpt(values["card"]), examples: arrOpt(values["example"]),
    module: modRes.data, page: pageRes.data, applicabilityJson: strOpt(values["applicability-json"]),
    outputDir: outputDirRaw, dryRun: values["dry-run"] === true, maxTokens, failOnBudget: values["fail-on-budget"] === true,
  });
  if (!res.ok) { writeStderr(`上下文装载失败：${res.error}`); return res.exitCode; }
  writeJsonStdout(res.payload);
  return 0;
}

process.exitCode = main();
