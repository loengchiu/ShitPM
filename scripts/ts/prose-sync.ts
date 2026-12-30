/**
 * 人话防打架三层 + 0-token 精准标黄与刷新工具（薄 CLI 壳）。
 * 迁自 scripts/python/prose-sync.py。
 */

import { resolve } from "node:path";
import {
  formatProseCheckText,
  runProseCheck,
  runProseMarkStale,
  runProseRefresh,
} from "./context/index.ts";
import {
  isDirPath,
  parseStrictArgs,
  requireNonBlankOption,
  writeJsonStdout,
  writeStderr,
} from "./lib/index.ts";

/** 将 Python argparse 风格的 `--files a b` / `--refresh s1 s2` 展开为重复选项，交给 `parseStrictArgs` 严检。 */
function normalizeMultiArgFlags(argv: readonly string[]): { args: string[]; sawEmptyFiles: boolean; error?: string } {
  const out: string[] = [];
  let sawEmptyFiles = false;
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i] ?? "";
    if (tok === "--files" || tok === "--refresh") {
      const values: string[] = [];
      while (i + 1 < argv.length && !(argv[i + 1] ?? "").startsWith("--")) {
        values.push(argv[++i] ?? "");
      }
      if (tok === "--refresh" && values.length === 0) {
        return { args: out, sawEmptyFiles, error: "参数错误：--refresh 至少需要一个 SLOT_ID" };
      }
      if (tok === "--files" && values.length === 0) {
        return { args: out, sawEmptyFiles, error: "参数错误：--files 至少需要一个文件路径" };
      }
      for (const v of values) {
        out.push(tok, v);
      }
      continue;
    }
    out.push(tok);
  }
  return { args: out, sawEmptyFiles };
}

function main(): number {
  const normalized = normalizeMultiArgFlags(process.argv.slice(2));
  if (normalized.error) {
    writeStderr(normalized.error);
    return 2;
  }
  const parsed = parseStrictArgs({
    args: normalized.args,
    options: {
      "project-root": { type: "string", default: "." },
      files: { type: "string", multiple: true },
      check: { type: "boolean", default: false },
      "mark-stale": { type: "boolean", default: false },
      refresh: { type: "string", multiple: true },
      "refresh-all": { type: "boolean", default: false },
      "allow-stale-warn": { type: "boolean", default: false },
      "allow-missing-refs": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      format: { type: "string", default: "json" },
    },
  });
  if (!parsed.ok) {
    writeStderr(parsed.message);
    return 2;
  }
  const { values } = parsed.data;
  const rootRes = requireNonBlankOption(values["project-root"], "--project-root");
  if (!rootRes.ok || !rootRes.data) {
    writeStderr(rootRes.ok ? "参数错误：--project-root 不能为空" : rootRes.message);
    return 2;
  }
  const formatRaw = values["format"];
  if (formatRaw !== "json" && formatRaw !== "text") {
    writeStderr(`参数错误：--format 仅支持 json 或 text，收到: ${String(formatRaw)}`);
    return 2;
  }
  const refreshList = Array.isArray(values["refresh"]) ? values["refresh"] : [];
  const activeModes = [
    values["check"] ? "--check" : null,
    values["mark-stale"] ? "--mark-stale" : null,
    refreshList.length > 0 ? "--refresh" : null,
    values["refresh-all"] ? "--refresh-all" : null,
  ].filter((m): m is string => m !== null);
  if (activeModes.length > 1) {
    writeStderr(`参数错误：互斥选项不能同时使用：${activeModes.join(", ")}`);
    return 2;
  }

  const root = resolve(rootRes.data);
  if (!isDirPath(root)) {
    writeJsonStdout({ error: `项目根目录不存在：${root}` });
    return 2;
  }
  const files = Array.isArray(values["files"])
    ? values["files"]
    : normalized.sawEmptyFiles
      ? []
      : null;

  if (values["mark-stale"]) {
    const res = runProseMarkStale(root, { files, dryRun: Boolean(values["dry-run"]) });
    writeJsonStdout(res.report);
    return res.exitCode;
  }
  if (refreshList.length > 0 || values["refresh-all"]) {
    const res = runProseRefresh(root, {
      files,
      slotIds: refreshList.length > 0 ? refreshList : undefined,
      refreshAll: Boolean(values["refresh-all"]),
      allowMissingRefs: Boolean(values["allow-missing-refs"]),
      dryRun: Boolean(values["dry-run"]),
    });
    writeJsonStdout(res.report);
    return res.exitCode;
  }

  const res = runProseCheck(root, { files, allowStaleWarn: Boolean(values["allow-stale-warn"]) });
  if (formatRaw === "text") {
    process.stdout.write(formatProseCheckText(res.report));
  } else {
    writeJsonStdout(res.report);
  }
  return res.exitCode;
}

process.exitCode = main();
