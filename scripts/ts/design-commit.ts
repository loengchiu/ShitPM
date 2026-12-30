#!/usr/bin/env node
/**
 * Design 一键合流提交 CLI 入口（薄异步壳 ≤ 120 行，4.3.0 T-2）。
 */

import { resolve } from "node:path";
import { parseStrictArgs, requireNonBlankOption, writeJsonStdout, writeStderr } from "./lib/index.ts";
import { runDesignCommit } from "./verify/index.ts";

const HELP_TEXT = [
  "用法：node scripts/ts/design-commit.ts --project-root <dir> [选项]",
  "说明：进程内串跑预检（清单结构/术语表/compileIndex）→ sync --write → compile → check-inputs → mark-stale → stage-verify(design)。",
  "选项：",
  "  --project-root <dir>        业务项目根目录（必填）",
  "  --dry-run                   严格只读预览（基于当前磁盘索引，不改写文件）",
  "  --require-current-format    要求设计文件符合当前格式",
  "  --strict-pending            将 pending 决策/外部系统升为阻断（exit=1）",
  "  -h, --help                  显示帮助",
].join("\n") + "\n";

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(HELP_TEXT);
    return 0;
  }
  const parsed = parseStrictArgs({
    args: argv,
    options: {
      "project-root": { type: "string" },
      "dry-run": { type: "boolean", default: false },
      "require-current-format": { type: "boolean", default: false },
      "strict-pending": { type: "boolean", default: false },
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
  const result = await runDesignCommit({
    projectRoot: resolve(rootRes.data),
    dryRun: v["dry-run"] === true,
    requireCurrentFormat: v["require-current-format"] === true,
    strictPending: v["strict-pending"] === true,
  });
  writeJsonStdout(result);
  return result.exit_code;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    writeJsonStdout({
      ok: false,
      exit_code: 2,
      error: err instanceof Error ? err.message : String(err),
    });
    process.exitCode = 2;
  });
