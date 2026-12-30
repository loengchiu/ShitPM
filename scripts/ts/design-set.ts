/**
 * ShitPM 设计集确定性工具 CLI 入口（薄壳 ≤ 150 行）。
 */

import { resolve } from "node:path";
import {
  formatDesignSetHelp,
  runDesignSetCheck,
  runDesignSetCheckInputs,
  runDesignSetClosure,
  runDesignSetRefresh,
  runDesignSetSync,
  runExportChecklistCli,
  runRecordInputsCli,
  splitClosureArgs,
  type DesignSetArtifact,
} from "./design/index.ts";
import { isDirPath, parseStrictArgs, requireNonBlankOption, writeJsonStdout, writeStderr } from "./lib/index.ts";

const COMMANDS = new Set(["check", "refresh", "closure", "sync", "check-inputs", "record-inputs", "export-checklist"]);

function main(): number {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "--help" || command === "-h") {
    process.stdout.write(formatDesignSetHelp());
    return 0;
  }
  if (!command || !COMMANDS.has(command)) {
    writeStderr("用法：node scripts/ts/design-set.ts <check|refresh|closure|sync|check-inputs|record-inputs|export-checklist> --project-root <dir> [选项]");
    return 2;
  }
  if (rest.includes("--help") || rest.includes("-h")) {
    process.stdout.write(formatDesignSetHelp(command));
    return 0;
  }
  if (command === "export-checklist") return runExportChecklistCli(rest);
  if (command === "record-inputs") return runRecordInputsCli(rest);
  const emptyTargets: string[] = [];
  const split = command === "closure" ? splitClosureArgs(rest) : { targets: emptyTargets, opts: rest };
  const parsed = parseStrictArgs({
    args: split.opts,
    options: {
      "project-root": { type: "string" },
      write: { type: "boolean", default: false },
      artifact: { type: "string" },
      target: { type: "string" },
      "strict-file-hash": { type: "boolean", default: false },
    },
  });
  if (!parsed.ok) {
    writeStderr(parsed.message);
    return 2;
  }
  const v = parsed.data.values;
  const rootRes = requireNonBlankOption(v["project-root"], "--project-root");
  if (!rootRes.ok || !rootRes.data) {
    writeStderr(rootRes.ok ? "缺少必填参数 --project-root" : rootRes.message);
    return 2;
  }
  const root = resolve(rootRes.data);
  if (!isDirPath(root)) {
    writeStderr(`项目根目录不存在: ${root}`);
    return 2;
  }
  if (command === "check") {
    const res = runDesignSetCheck(root);
    writeJsonStdout(res.payload);
    return res.exitCode;
  }
  if (command === "refresh") {
    const res = runDesignSetRefresh(root);
    writeJsonStdout(res.payload);
    return res.exitCode;
  }
  if (command === "closure") {
    if (split.targets.length === 0) {
      writeStderr("closure 子命令必须通过 --targets 提供至少一个文件 ID");
      return 2;
    }
    const res = runDesignSetClosure(root, split.targets);
    writeJsonStdout(res.payload);
    return res.exitCode;
  }
  if (command === "sync") {
    const res = runDesignSetSync(root, { write: v["write"] === true });
    writeJsonStdout(res.payload);
    return res.exitCode;
  }
  const artifact: DesignSetArtifact | null =
    v["artifact"] === "prd" || v["artifact"] === "prototype" ? v["artifact"] : null;
  if (!artifact) {
    writeStderr("参数 --artifact 必须为 prd 或 prototype");
    return 2;
  }
  const targetRes = requireNonBlankOption(v["target"], "--target");
  if (!targetRes.ok) {
    writeStderr(targetRes.message);
    return 2;
  }
  const res = runDesignSetCheckInputs(root, {
    artifact,
    target: targetRes.data ?? null,
    strictFileHash: v["strict-file-hash"] === true,
  });
  writeJsonStdout(res.payload);
  return res.exitCode;
}

process.exitCode = main();
