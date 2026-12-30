/**
 * 项目级材料资产索引核心（迁自 scripts/python/source-index.py）。
 *
 * 除顶层 CLI 壳负责 stdout/stderr/exit 外，本模块仅做确定性资产计算与显式读写辅助。
 */

import { readdirSync, statSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import type { Result } from "../ir/ir-v2.ts";
import {
  estimateTokens,
  isDirPath,
  isFilePath,
  isPlainRecord,
  readJsonFile,
  readUtf8Safe,
  sha256Text,
  splitLines,
  toPosixPath,
  writeUtf8,
} from "../lib/index.ts";
import { canonicalJsonCompact, materialRevision, sourceIdFor } from "./material-revision.ts";
import { buildSegments, extractKeywords, renderSourceIndexMarkdown } from "./source-index-render.ts";
import type {
  SourceChangeSummary,
  SourceIndex,
  SourceManifest,
  SourceRecord,
  SourceRunResult,
  SourceSegment,
} from "./source-index-types.ts";

export {
  buildSegments,
  extractKeywords,
  renderSourceIndexMarkdown,
  type SourceChangeSummary,
  type SourceIndex,
  type SourceManifest,
  type SourceRecord,
  type SourceRunResult,
  type SourceSegment,
};

export const SOURCE_TEXT_SUFFIXES: ReadonlySet<string> = new Set([
  ".md",
  ".markdown",
  ".txt",
  ".csv",
  ".json",
  ".yaml",
  ".yml",
  ".html",
]);

export const SOURCE_EXCLUDED_DIRS: ReadonlySet<string> = new Set([
  ".git",
  ".workflow",
  "output",
  "__pycache__",
]);

export function sha256Object(value: unknown): string {
  return sha256Text(canonicalJsonCompact(value));
}

function relativePosix(projectRoot: string, targetPath: string): string {
  const rel = relative(projectRoot, targetPath);
  if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
    return toPosixPath(rel);
  }
  return toPosixPath(targetPath);
}

function collectFilesRecursive(baseDir: string, rootDir: string, out: string[]): void {
  for (const name of readdirSync(baseDir)) {
    const full = join(baseDir, name);
    const relParts = toPosixPath(relative(rootDir, full)).split("/");
    if (relParts.some((part) => SOURCE_EXCLUDED_DIRS.has(part))) {
      continue;
    }
    const st = statSync(full);
    if (st.isDirectory()) {
      collectFilesRecursive(full, rootDir, out);
    } else if (st.isFile() && SOURCE_TEXT_SUFFIXES.has(extname(name).toLowerCase())) {
      out.push(full);
    }
  }
}

export function resolveSourceInputs(
  projectRoot: string,
  values: readonly string[],
): Result<string[], "source_error"> {
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const resolved = isAbsolute(raw) ? resolve(raw) : resolve(projectRoot, raw);
    const candidates: string[] = [];
    if (isFilePath(resolved)) {
      candidates.push(resolved);
    } else if (isDirPath(resolved)) {
      collectFilesRecursive(resolved, resolved, candidates);
      candidates.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    } else {
      return { ok: false, code: "source_error", message: `材料路径不存在或不可读: ${resolved}` };
    }
    for (const candidate of candidates) {
      if (SOURCE_TEXT_SUFFIXES.has(extname(candidate).toLowerCase()) && !seen.has(candidate)) {
        seen.add(candidate);
        paths.push(candidate);
      }
    }
  }
  if (paths.length === 0) {
    return { ok: false, code: "source_error", message: "至少指定一个可索引的 --input 文件或目录" };
  }
  return { ok: true, data: paths };
}

function isSourceRecordLite(value: unknown): value is SourceRecord {
  return (
    isPlainRecord(value) &&
    typeof value["path"] === "string" &&
    typeof value["sha256"] === "string" &&
    Array.isArray(value["segments"])
  );
}

function loadPreviousMaterials(
  materialsDir: string,
): Result<{ manifest: Record<string, unknown> | null; index: Record<string, unknown> | null }, "source_error"> {
  const manifestPath = join(materialsDir, "manifest.json");
  const indexPath = join(materialsDir, "source-index.json");
  const manifestExists = isFilePath(manifestPath);
  const indexExists = isFilePath(indexPath);
  if (!manifestExists && !indexExists) {
    return { ok: true, data: { manifest: null, index: null } };
  }
  if (!manifestExists || !indexExists) {
    return {
      ok: false,
      code: "source_error",
      message: `既有材料资产不完整（manifest=${manifestExists}，source-index=${indexExists}）：${materialsDir}`,
    };
  }
  const manifestRes = readJsonFile(manifestPath);
  if (!manifestRes.ok) {
    return { ok: false, code: "source_error", message: `既有材料清单无法解析：${manifestRes.message}` };
  }
  const indexRes = readJsonFile(indexPath);
  if (!indexRes.ok) {
    return { ok: false, code: "source_error", message: `既有材料索引无法解析：${indexRes.message}` };
  }
  if (!isPlainRecord(manifestRes.data) || !isPlainRecord(indexRes.data)) {
    return { ok: false, code: "source_error", message: `既有材料清单或索引顶层必须为 JSON 对象：${materialsDir}` };
  }
  if (manifestRes.data["version"] !== 1 || indexRes.data["version"] !== 2) {
    return {
      ok: false,
      code: "source_error",
      message: `既有材料资产版本不受支持（manifest.version=${String(manifestRes.data["version"])}, index.version=${String(indexRes.data["version"])}）`,
    };
  }
  return { ok: true, data: { manifest: manifestRes.data, index: indexRes.data } };
}

function loadReuseInputs(
  projectRoot: string,
  previousManifest: Record<string, unknown> | null,
): Result<string[], "source_error"> {
  if (!previousManifest || !Array.isArray(previousManifest["sources"])) {
    return {
      ok: false,
      code: "source_error",
      message: "未提供 --input，且项目级材料资产不存在或版本不受支持",
    };
  }
  const paths: string[] = [];
  for (const item of previousManifest["sources"]) {
    if (!isPlainRecord(item)) {
      return { ok: false, code: "source_error", message: "既有材料清单条目格式非法" };
    }
    const raw = typeof item["absolute_path"] === "string" && item["absolute_path"]
      ? item["absolute_path"]
      : typeof item["path"] === "string"
        ? item["path"]
        : "";
    if (!raw) {
      return { ok: false, code: "source_error", message: "既有材料清单条目缺少路径" };
    }
    const resolved = isAbsolute(raw) ? resolve(raw) : resolve(projectRoot, raw);
    if (!isFilePath(resolved)) {
      return {
        ok: false,
        code: "source_error",
        message: `材料索引来源不存在: ${resolved}；如材料集合发生变化，请重新指定 --input`,
      };
    }
    paths.push(resolved);
  }
  return { ok: true, data: paths };
}

function formatRunTimestamp(now: Date): string {
  const pad = (n: number, len = 2): string => String(n).padStart(len, "0");
  return (
    `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T` +
    `${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}` +
    `${pad(now.getUTCMilliseconds(), 3)}000Z`
  );
}

export function runSourceIndex(options: {
  readonly projectRoot: string;
  readonly inputs: readonly string[];
  readonly outputDir: string;
  readonly force: boolean;
}): Result<SourceRunResult, "source_error"> {
  const started = performance.now();
  const projectRoot = resolve(options.projectRoot);
  const materialsDir = isAbsolute(options.outputDir)
    ? resolve(options.outputDir)
    : resolve(projectRoot, options.outputDir);

  const prevRes = loadPreviousMaterials(materialsDir);
  if (!prevRes.ok) {
    return prevRes;
  }
  const { manifest: prevManifest, index: prevIndex } = prevRes.data;
  const hasExisting =
    isFilePath(join(materialsDir, "manifest.json")) ||
    isFilePath(join(materialsDir, "source-index.json"));

  let inputPaths: string[];
  if (options.inputs.length > 0) {
    const res = resolveSourceInputs(projectRoot, options.inputs);
    if (!res.ok) {
      return res;
    }
    inputPaths = res.data;
  } else if (prevManifest !== null || hasExisting) {
    const res = loadReuseInputs(projectRoot, prevManifest);
    if (!res.ok) {
      return res;
    }
    inputPaths = res.data;
  } else {
    inputPaths = [];
  }

  const prevByPath = new Map<string, SourceRecord>();
  if (prevIndex && Array.isArray(prevIndex["files"])) {
    for (const item of prevIndex["files"]) {
      if (isSourceRecordLite(item)) {
        prevByPath.set(item.path, item);
      }
    }
  }

  const sortedPaths = [...inputPaths].sort((a, b) => {
    const ra = relativePosix(projectRoot, a);
    const rb = relativePosix(projectRoot, b);
    return ra < rb ? -1 : ra > rb ? 1 : 0;
  });

  const sources: SourceRecord[] = [];
  for (const filePath of sortedPaths) {
    const readRes = readUtf8Safe(filePath);
    if (!readRes.ok) {
      return { ok: false, code: "source_error", message: readRes.message };
    }
    const text = readRes.data;
    const rel = relativePosix(projectRoot, filePath);
    const digest = sha256Text(text);
    const prev = prevByPath.get(rel);
    if (prev && prev.sha256 === digest) {
      sources.push({ ...prev, absolute_path: filePath });
      continue;
    }
    const linesCount = text === "" ? 0 : splitLines(text).length;
    sources.push({
      source_id: sourceIdFor(rel),
      path: rel,
      absolute_path: filePath,
      sha256: digest,
      characters: text.length,
      lines: linesCount,
      tokens: estimateTokens(text),
      segments: buildSegments(text),
    });
  }

  const revision = materialRevision(sources);
  const oldByPath = new Map<string, string>();
  if (prevManifest && Array.isArray(prevManifest["sources"])) {
    for (const item of prevManifest["sources"]) {
      if (isPlainRecord(item) && typeof item["path"] === "string" && typeof item["sha256"] === "string") {
        oldByPath.set(item["path"], item["sha256"]);
      }
    }
  }
  const newByPath = new Map<string, SourceRecord>(sources.map((s) => [s.path, s]));
  const reusedSources = [...newByPath.entries()]
    .filter(([p, s]) => oldByPath.get(p) === s.sha256)
    .map(([p]) => p)
    .sort();
  const changedSources = [...newByPath.entries()]
    .filter(([p, s]) => oldByPath.has(p) && oldByPath.get(p) !== s.sha256)
    .map(([p]) => p)
    .sort();
  const addedSources = [...newByPath.keys()].filter((p) => !oldByPath.has(p)).sort();
  const removedSources = [...oldByPath.keys()].filter((p) => !newByPath.has(p)).sort();
  const materialChanged = changedSources.length > 0 || addedSources.length > 0 || removedSources.length > 0;
  const unchanged = prevManifest !== null && !materialChanged;

  const now = new Date();
  const nowIso = now.toISOString();
  const manifestSources = sources.map((s) => ({
    source_id: s.source_id,
    path: s.path,
    absolute_path: s.absolute_path,
    sha256: s.sha256,
    characters: s.characters,
    lines: s.lines,
    tokens: s.tokens,
  }));

  const manifest: SourceManifest = {
    version: 1,
    kind: "project-materials",
    generated_at: nowIso,
    project_root: projectRoot,
    material_revision: revision,
    source_count: manifestSources.length,
    sources: manifestSources,
  };
  const index: SourceIndex = {
    version: 2,
    kind: "project-material-index",
    generated_at: nowIso,
    project_root: projectRoot,
    material_revision: revision,
    file_count: sources.length,
    files: sources,
  };

  const reused = prevManifest !== null && prevIndex !== null && unchanged && !options.force;
  const manifestPath = join(materialsDir, "manifest.json");
  const indexPath = join(materialsDir, "source-index.json");
  const mdPath = join(materialsDir, "source-index.md");
  try {
    if (!reused) {
      writeUtf8(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
      writeUtf8(indexPath, `${JSON.stringify(index, null, 2)}\n`);
      writeUtf8(mdPath, renderSourceIndexMarkdown(index));
    }
    const runId = `${formatRunTimestamp(now)}-${revision.slice(0, 12)}`;
    const runPath = join(materialsDir, "runs", `${runId}.json`);
    const run: Omit<SourceRunResult, "materials_dir" | "manifest" | "index" | "run"> = {
      version: 1,
      run_id: runId,
      kind: "project-material-preparation",
      generated_at: new Date().toISOString(),
      material_revision: revision,
      status: reused ? "reused" : prevManifest !== null ? "updated" : "created",
      assets_reused: reused,
      duration_ms: Math.round(performance.now() - started),
      reused_sources: reusedSources,
      changed_sources: changedSources,
      added_sources: addedSources,
      removed_sources: removedSources,
      material_changed: materialChanged,
      unchanged,
    };
    writeUtf8(runPath, `${JSON.stringify(run, null, 2)}\n`);
    return {
      ok: true,
      data: {
        materials_dir: materialsDir,
        manifest: manifestPath,
        index: indexPath,
        run: runPath,
        ...run,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, code: "source_error", message };
  }
}
