/**
 * Design 索引编译、确定性检查与只读切片 CLI 入口（薄壳 ≤ 150 行）。
 */

import { resolve } from "node:path";
import {
  checkDesignGlossary,
  compileIndex,
  extractionDiagnostics,
  indexPath,
  loadIndex,
  renderSliceMarkdown,
  sliceIndex,
  validateIndex,
  writeIndex,
} from "./design/index.ts";
import { parseStrictArgs, requireNonBlankOption, writeJsonStdout, writeStderr } from "./lib/index.ts";

function main(): number {
  const [command, ...rest] = process.argv.slice(2);
  if (command !== "compile" && command !== "check" && command !== "slice") {
    writeStderr("用法：node scripts/ts/design-index.ts <compile|check|slice> --project-root <dir> [选项]");
    return 2;
  }
  const parsed = parseStrictArgs({
    args: rest,
    options: {
      "project-root": { type: "string" },
      "require-current-format": { type: "boolean", default: false },
      module: { type: "string" },
      page: { type: "string" },
      format: { type: "string", default: "json" },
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
  const requireCurrent = v["require-current-format"] === true;

  if (command === "slice") {
    const modRes = requireNonBlankOption(v["module"], "--module");
    if (!modRes.ok || !modRes.data) {
      writeStderr(modRes.ok ? "slice 子命令缺少必填参数 --module" : modRes.message);
      return 2;
    }
    const pageRes = requireNonBlankOption(v["page"], "--page");
    if (!pageRes.ok) {
      writeStderr(pageRes.message);
      return 2;
    }
    const fmt = String(v["format"] ?? "json");
    if (fmt !== "json" && fmt !== "markdown") {
      writeStderr(`--format 仅允许 json 或 markdown，实际为：${fmt}`);
      return 2;
    }
    const sliced = sliceIndex(root, modRes.data, pageRes.data ?? null);
    if (!sliced.ok) {
      writeJsonStdout({ ok: false, command, error: sliced.error.message, ...(sliced.error.extra ?? {}) });
      return sliced.error.exitCode;
    }
    if (fmt === "markdown") {
      process.stdout.write(renderSliceMarkdown(sliced.data));
    } else {
      writeJsonStdout(sliced.data);
    }
    return 0;
  }

  if (command === "compile") {
    const glossary = checkDesignGlossary(root);
    if (glossary.errors.length > 0) {
      writeJsonStdout({ ok: false, command, index_path: indexPath(root), glossary, error: "Design 术语表校验失败，请先修正术语表再编译索引" });
      return 1;
    }
    const compiledRes = compileIndex(root, requireCurrent);
    if (!compiledRes.ok) {
      writeJsonStdout({ ok: false, command, error: compiledRes.message });
      return 2;
    }
    const data = compiledRes.data;
    let target: string;
    try {
      target = writeIndex(root, data);
    } catch (err) {
      writeJsonStdout({ ok: false, command, error: err instanceof Error ? err.message : String(err) });
      return 2;
    }
    const errors = Array.isArray(data["errors"]) ? data["errors"] : [];
    const ok = errors.length === 0;
    writeJsonStdout({
      ok, command, index_path: target, file_sha256: data["file_sha256"],
      semantic_sha256: data["semantic_sha256"] ?? "", summary: data["summary"], errors,
      warnings: data["warnings"] ?? [], state_path_findings: data["state_path_findings"] ?? [],
      glossary, diagnostics: extractionDiagnostics(root, data),
    });
    return ok ? 0 : 1;
  }

  const storedRes = loadIndex(root);
  if (!storedRes.ok) {
    writeJsonStdout({ ok: false, command, error: storedRes.message });
    return 2;
  }
  const { valid, expected, reason } = validateIndex(root, storedRes.data, requireCurrent);
  const result: Record<string, unknown> = {
    ok: valid, command, index_path: indexPath(root),
    file_sha256: expected["file_sha256"] ?? {}, semantic_sha256: expected["semantic_sha256"] ?? "",
    summary: expected["summary"] ?? {}, errors: expected["errors"] ?? [],
    warnings: expected["warnings"] ?? [], state_path_findings: expected["state_path_findings"] ?? [],
    diagnostics: extractionDiagnostics(root, expected),
    ...(reason ? { error: reason } : {}),
  };
  writeJsonStdout(result);
  return valid ? 0 : 1;
}

process.exitCode = main();
