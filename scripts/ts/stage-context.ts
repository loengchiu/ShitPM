/**
 * ShitPM 轻量导航和上下文脚本（薄 CLI 壳）。
 * 迁自 scripts/python/stage-context.py。
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { collectContext } from "./context/index.ts";
import {
  isDirPath,
  parseStrictArgs,
  requireNonBlankOption,
  writeJsonStdout,
  writeStderr,
} from "./lib/index.ts";

function main(): number {
  const parsed = parseStrictArgs({
    args: process.argv.slice(2),
    options: {
      "project-root": { type: "string" },
      "stdin-status": { type: "boolean", default: false },
      "bundle-root": { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (!parsed.ok) {
    writeStderr(parsed.message);
    return 2;
  }
  if (parsed.data.values["help"] === true) {
    process.stdout.write("用法: node scripts/ts/stage-context.ts --project-root <dir> [--bundle-root <dir>] [--stdin-status]\n");
    return 0;
  }

  const rootRes = requireNonBlankOption(parsed.data.values["project-root"], "--project-root");
  if (!rootRes.ok || !rootRes.data) {
    writeStderr(rootRes.ok ? "参数错误：缺少必填参数 --project-root" : rootRes.message);
    return 2;
  }

  const bundleRes = requireNonBlankOption(parsed.data.values["bundle-root"], "--bundle-root");
  if (!bundleRes.ok) {
    writeStderr(bundleRes.message);
    return 2;
  }

  const projectRoot = resolve(rootRes.data);
  if (!isDirPath(projectRoot)) {
    writeStderr(`错误: 项目根目录不存在: ${projectRoot}`);
    return 2;
  }

  let stdinContent: string | undefined;
  if (parsed.data.values["stdin-status"]) {
    try {
      stdinContent = readFileSync(0, "utf8");
    } catch (err) {
      stdinContent = "";
      writeStderr(`warning: 读取 stdin 失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const result = collectContext(projectRoot, {
    stdinContent,
    bundleRoot: bundleRes.data,
  });
  writeJsonStdout(result);
  return 0;
}

process.exitCode = main();
