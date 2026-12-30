/**
 * ShitPM 宿主管家（5 大宿主 junction 映射与全局规则管理，薄 CLI 壳）。
 * 迁自 scripts/python/shitpm-host.py。
 */

import { resolve } from "node:path";
import { cmdInstall, cmdRemove, cmdVerify, isHostName, isHostToolError, type HostEnv } from "./host/index.ts";
import { parseStrictArgs, requireNonBlankOption, writeStderr } from "./lib/index.ts";

function main(): number {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      host: { type: "string" },
      "host-dir": { type: "string" },
    },
  });
  if (!parsed.ok) {
    writeStderr(parsed.message);
    return 2;
  }

  const command = parsed.data.positionals[0];
  if (
    parsed.data.positionals.length !== 1 ||
    (command !== "install" && command !== "verify" && command !== "remove")
  ) {
    writeStderr("参数错误：子命令必填且仅支持 install / verify / remove");
    return 2;
  }

  const hostRes = requireNonBlankOption(parsed.data.values["host"], "--host");
  if (!hostRes.ok || !hostRes.data || !isHostName(hostRes.data)) {
    writeStderr("参数错误：--host 必填且须为 agents/codex/trae-cn/claude-code/workbuddy");
    return 2;
  }

  const hostDirRes = requireNonBlankOption(parsed.data.values["host-dir"], "--host-dir");
  if (!hostDirRes.ok) {
    writeStderr(hostDirRes.message);
    return 2;
  }

  const hostDir = hostDirRes.data ? resolve(hostDirRes.data) : undefined;
  const env: HostEnv = { warn: (msg) => writeStderr(`warning: ${msg}`) };
  try {
    let output: string;
    if (command === "install") {
      output = cmdInstall(hostRes.data, hostDir, env);
    } else if (command === "verify") {
      output = cmdVerify(hostRes.data, hostDir, env);
    } else {
      output = cmdRemove(hostRes.data, hostDir, env);
    }
    process.stdout.write(`${output}\n`);
    return 0;
  } catch (err) {
    writeStderr(err instanceof Error ? err.message : String(err));
    return isHostToolError(err) ? 2 : 1;
  }
}

process.exitCode = main();
