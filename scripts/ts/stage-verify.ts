#!/usr/bin/env node
/**
 * ShitPM 全阶段统一只读聚合检查 CLI 入口（薄壳 ≤ 150 行，默认 text / --format json，4.2.7 T-3）。
 * 退出码严格遵循 `2 > 1 > 0`；绝对只读，不向业务项目写入任何文件。
 */

import { join, resolve } from "node:path";
import { writeJsonStdout, writeStderr } from "./lib/index.ts";
import {
  formatStageVerifyHelp,
  formatStageVerifyText,
  parseStageVerifyArgs,
  runStageVerify,
} from "./verify/index.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const TONE_SCRIPT = join(REPO_ROOT, "scripts", "tone.mjs");
const TONE_CACHE_DIR = join(REPO_ROOT, "scripts", "tone-cache");

async function main(): Promise<number> {
  const parsed = parseStageVerifyArgs(process.argv.slice(2));
  if (!parsed.ok) {
    writeStderr(parsed.error);
    return 2;
  }
  if (parsed.help) {
    process.stdout.write(formatStageVerifyHelp());
    return 0;
  }
  const o = parsed.options;
  const result = await runStageVerify({
    ...o,
    toneScriptPath: TONE_SCRIPT,
    toneCacheDir: TONE_CACHE_DIR,
    baseEnv: process.env,
    playwrightLookup: {
      playwrightPath: process.env["PLAYWRIGHT_PATH"],
      appData: process.env["APPDATA"],
    },
  });

  if (o.format === "json") {
    writeJsonStdout(result);
  } else {
    process.stdout.write(`${formatStageVerifyText(result, o.verbose)}\n`);
  }
  return result.exit_code;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    writeStderr(err instanceof Error ? err.message : String(err));
    process.exitCode = 2;
  });
