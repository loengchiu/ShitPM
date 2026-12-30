#!/usr/bin/env node
/**
 * ShitPM Prototype 浏览器巡检 CLI 入口（迁自 scripts/prototype-inspect.mjs，4.2.7 T-2 薄壳）。
 */

import { writeJsonStdout } from "./lib/index.ts";
import {
  formatPrototypeInspectHelp,
  inspectPrototype,
  parsePrototypeInspectArgs,
} from "./prototype/index.ts";

async function main(): Promise<void> {
  const parsed = parsePrototypeInspectArgs(process.argv.slice(2), {
    playwrightPath: process.env["PLAYWRIGHT_PATH"],
    appData: process.env["APPDATA"],
  });
  if (!parsed.ok) {
    writeJsonStdout({ ok: false, exit_reason: "fatal_input_error", error: parsed.error });
    process.exitCode = 2;
    return;
  }
  if (parsed.help) {
    process.stdout.write(formatPrototypeInspectHelp());
    process.exitCode = 0;
    return;
  }
  const result = await inspectPrototype(parsed.options);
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
