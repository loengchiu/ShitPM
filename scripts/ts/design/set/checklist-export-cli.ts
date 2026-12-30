/**
 * DesignSet 极简确认清单导出 CLI 处理函数（从 checklist-export-core.ts 拆分，4.2.7 T-1）。
 */

import { resolve } from "node:path";
import {
  isDirPath,
  parseStrictArgs,
  requireNonBlankOption,
  writeJsonStdout,
  writeStderr,
} from "../../lib/index.ts";
import { runDesignSetExportChecklist } from "./checklist-export-core.ts";

export function runExportChecklistCli(rest: readonly string[]): number {
  const parsed = parseStrictArgs({
    args: [...rest],
    options: {
      "project-root": { type: "string" },
      format: { type: "string", default: "md" },
      out: { type: "string" },
      owner: { type: "string" },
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
  const fmt = String(v["format"] ?? "md");
  if (fmt !== "md" && fmt !== "json") {
    writeStderr(`--format 仅允许 md 或 json，实际为：${fmt}`);
    return 2;
  }
  const outRes = requireNonBlankOption(v["out"], "--out");
  if (!outRes.ok) {
    writeStderr(outRes.message);
    return 2;
  }
  const ownerRes = requireNonBlankOption(v["owner"], "--owner");
  if (!ownerRes.ok) {
    writeStderr(ownerRes.message);
    return 2;
  }

  const res = runDesignSetExportChecklist(root, {
    format: fmt,
    out: outRes.data ?? null,
    owner: ownerRes.data ?? null,
  });
  if (!res.ok) {
    writeStderr(res.error ?? "导出确认清单失败");
    return res.exitCode;
  }
  if (fmt === "json") {
    writeJsonStdout({
      ok: true,
      item_count: res.item_count,
      groups: res.groups,
      markdown: res.markdown,
    });
  } else {
    process.stdout.write(res.markdown);
  }
  return 0;
}
