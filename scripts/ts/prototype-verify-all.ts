#!/usr/bin/env node
/**
 * 业务原型「单次起服」7 合 1 只读验收 CLI 入口（迁自 scripts/prototype-verify-all.mjs，4.2.7 T-3 薄壳）。
 */

import { join, resolve } from "node:path";
import { writeJsonStdout } from "./lib/index.ts";
import {
  formatPrototypeVerifyAllHelp,
  parsePrototypeVerifyAllArgs,
  runPrototypeVerifyAll,
} from "./prototype/index.ts";
import { runScaffoldCheck } from "./verify/index.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const TONE_SCRIPT = join(REPO_ROOT, "scripts", "tone.mjs");
const TONE_CACHE_DIR = join(REPO_ROOT, "scripts", "tone-cache");

async function main(): Promise<void> {
  const parsed = parsePrototypeVerifyAllArgs(process.argv.slice(2));
  if (!parsed.ok) {
    writeJsonStdout({ ok: false, exit_reason: "fatal_input_error", error: parsed.error });
    process.exitCode = 2;
    return;
  }
  if (parsed.help) {
    process.stdout.write(formatPrototypeVerifyAllHelp());
    process.exitCode = 0;
    return;
  }
  const o = parsed.options;
  const result = await runPrototypeVerifyAll({
    projectRoot: o.projectRoot,
    toneScriptPath: TONE_SCRIPT,
    toneCacheDir: TONE_CACHE_DIR,
    scaffoldCheck: (root, opts) => {
      const out = runScaffoldCheck(root, {
        target: opts.target,
        module: opts.module ?? null,
        skipConsistency: opts.skipConsistency,
      });
      return { exitCode: out.exitCode, report: out.report };
    },
    module: o.module,
    extraRoutes: o.extraRoutes,
    roles: o.roles,
    routes: o.routes,
    concurrency: o.concurrency,
    timeoutMs: o.timeoutMs,
    skipTone: o.skipTone,
    toneOnly: o.toneOnly,
    toneAuditTimeoutMs: o.toneAuditTimeoutMs,
    toneVerifyTimeoutMs: o.toneVerifyTimeoutMs,
    prototypeOnly: o.prototypeOnly,
    reviewPackDir: o.reviewPackDir,
    allViewports: o.allViewports,
    motion: o.motion,
    allowStaleWarn: o.allowStaleWarn,
    baseEnv: process.env,
    playwrightLookup: {
      playwrightPath: process.env["PLAYWRIGHT_PATH"],
      appData: process.env["APPDATA"],
    },
  });
  writeJsonStdout(result.payload);
  process.exitCode = result.exitCode;
}

main().catch((err: unknown) => {
  writeJsonStdout({
    ok: false,
    exit_reason: "fatal_runtime_error",
    error: err instanceof Error ? err.message : String(err),
  });
  process.exitCode = 2;
});
