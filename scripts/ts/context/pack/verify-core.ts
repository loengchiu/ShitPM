/**
 * context-pack 运行包渲染、写入与哈希校验核心。
 */

import { existsSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import {
  estimateTokens,
  isDirPath,
  isFilePath,
  isPlainRecord,
  readJsonFile,
  resolveWithinRoot,
  sha256FileText,
  writeUtf8,
} from "../../lib/index.ts";
import { manifestPath } from "./manifest-core.ts";
import { extractDesignFragment } from "./slice-core.ts";
import {
  GENERATED_PACK_RE,
  MANIFEST_REL_POSIX,
  expectedContextRoot,
  makeContextError,
  validatePageToken,
  type BudgetInfo,
  type BuiltSection,
  type PageSliceMeta,
  type StaleItem,
} from "./types-core.ts";

export function renderPack(
  stage: string,
  packName: string,
  sections: readonly BuiltSection[],
): string {
  const lines: string[] = [
    `# ShitPM ${stage} context pack: ${packName}`,
    "",
    "> 本文件是运行时上下文视图，不是产品事实源。内容按 manifest 从唯一权威来源提取。",
    "",
  ];
  for (const section of sections) {
    lines.push(
      `<!-- source: ${section.source} -->`,
      `<!-- section: ${section.id} -->`,
      `<!-- source-hash: ${section.source_hash} -->`,
      "",
      section.content,
      "",
      "---",
      "",
    );
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export interface WriteRunOptions {
  readonly bundleRoot: string;
  readonly manifestHash?: string;
  readonly role?: string | null;
  readonly budget?: BudgetInfo;
  readonly durationMs?: number | null;
  readonly module?: string | null;
  readonly pageSliceMeta?: PageSliceMeta | null;
}

export interface ContextRunRecord {
  readonly stage: string;
  readonly mode: string | null;
  readonly pass: string | null;
  readonly role: string | null;
  readonly module: string | null;
  readonly packs: readonly string[];
  readonly requested_packs: readonly string[];
  readonly sections: readonly {
    readonly id: string;
    readonly source: string;
    readonly selector: string;
    readonly source_hash: string;
    readonly content_hash: string;
    readonly characters: number;
    readonly lines: number;
  }[];
  readonly sources: readonly string[];
  readonly source_file_count: number;
  readonly section_count: number;
  readonly characters: number;
  readonly lines: number;
  readonly tokens: number;
  readonly source_hashes: Readonly<Record<string, string>>;
  readonly manifest_hash: string;
  readonly manifest_path: string;
  readonly applicability: Readonly<Record<string, string>>;
  readonly budget: BudgetInfo;
  readonly duration_ms: number | null;
  readonly generated_at: string;
  readonly page_slice_meta?: PageSliceMeta;
  readonly closure_source_hashes?: Readonly<Record<string, string>>;
}

export function writeRun(
  stage: string,
  mode: string | null,
  passName: string | null,
  selectedPacks: readonly string[],
  packSections: Readonly<Record<string, readonly string[]>>,
  sectionData: readonly BuiltSection[],
  outputDir: string,
  applicability: Readonly<Record<string, string>> | null,
  options: WriteRunOptions,
): ContextRunRecord {
  const bundleRoot = resolve(options.bundleRoot);
  const manifestHash = options.manifestHash ?? sha256FileText(manifestPath(bundleRoot));
  const packsDir = join(outputDir, "packs");
  mkdirSync(packsDir, { recursive: true });
  for (const name of readdirSync(packsDir)) {
    if (GENERATED_PACK_RE.test(name)) {
      const full = join(packsDir, name);
      if (isFilePath(full)) {
        unlinkSync(full);
      }
    }
  }

  const byId = new Map<string, BuiltSection>();
  for (const item of sectionData) {
    byId.set(item.id, item);
  }
  const writtenPacks: string[] = [];
  for (let idx = 0; idx < selectedPacks.length; idx += 1) {
    const packName = selectedPacks[idx];
    if (!packName) {
      continue;
    }
    const ids = packSections[packName] ?? [];
    const data = ids
      .map((id) => byId.get(id))
      .filter((s): s is BuiltSection => s !== undefined);
    if (data.length === 0) {
      continue;
    }
    const fileName = `${String(idx + 1).padStart(3, "0")}-${packName}.md`;
    writeUtf8(join(packsDir, fileName), renderPack(stage, packName, data));
    writtenPacks.push(fileName);
  }

  const sourceHashes: Record<string, string> = {};
  let characters = 0;
  let totalLines = 0;
  const sourceSet = new Set<string>();
  for (const item of sectionData) {
    sourceHashes[item.source] = item.source_hash;
    sourceSet.add(item.source);
    characters += item.characters;
    totalLines += item.lines;
  }

  const closureHashes = options.pageSliceMeta
    ? undefined
    : sectionData.find((item) => item.closure_source_hashes && Object.keys(item.closure_source_hashes).length > 0)
        ?.closure_source_hashes;

  const record: ContextRunRecord = {
    stage,
    mode,
    pass: passName,
    role: options.role ?? null,
    module: options.module ?? null,
    packs: writtenPacks,
    requested_packs: [...selectedPacks],
    sections: sectionData.map((item) => ({
      id: item.id,
      source: item.source,
      selector: item.selector,
      source_hash: item.source_hash,
      content_hash: item.content_hash,
      characters: item.characters,
      lines: item.lines,
    })),
    sources: [...sourceSet].sort(),
    source_file_count: sourceSet.size,
    section_count: sectionData.length,
    characters,
    lines: totalLines,
    tokens: estimateTokens(sectionData.map((item) => item.content).join("\n")),
    source_hashes: sourceHashes,
    manifest_hash: manifestHash,
    manifest_path: MANIFEST_REL_POSIX,
    applicability: applicability ?? {},
    budget: options.budget ?? {},
    duration_ms: options.durationMs ?? null,
    generated_at: new Date().toISOString(),
    ...(options.pageSliceMeta ? { page_slice_meta: options.pageSliceMeta } : {}),
    ...(closureHashes ? { closure_source_hashes: closureHashes } : {}),
  };

  mkdirSync(outputDir, { recursive: true });
  writeUtf8(join(outputDir, "run.json"), `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

export interface VerifyRunResult {
  readonly run: string;
  readonly stage: unknown;
  readonly page_key: string | null;
  readonly generated_at: unknown;
  readonly stale: readonly StaleItem[];
  readonly current_hashes: Readonly<Record<string, string>>;
  readonly valid: boolean;
}

export interface VerifyRunOptions {
  readonly bundleRoot: string;
  readonly runPath?: string;
  readonly page?: string;
}

export function verifyRun(
  projectRootRaw: string,
  stage: string,
  options: VerifyRunOptions,
): VerifyRunResult {
  const projectRoot = resolve(projectRootRaw);
  const bundleRoot = resolve(options.bundleRoot);
  let runPath: string;
  if (options.runPath === undefined) {
    let base = expectedContextRoot(projectRoot, stage);
    if (options.page !== undefined) {
      const safePage = validatePageToken(options.page, projectRoot, stage);
      base = join(base, "pages", safePage);
    }
    runPath = join(base, "run.json");
  } else {
    runPath = isAbsolute(options.runPath) ? options.runPath : join(projectRoot, options.runPath);
  }
  if (isDirPath(runPath)) {
    runPath = join(runPath, "run.json");
  }
  if (!isFilePath(runPath)) {
    throw makeContextError(`运行记录不存在: ${runPath}`, true);
  }

  const readRes = readJsonFile(runPath);
  if (!readRes.ok || !isPlainRecord(readRes.data)) {
    throw makeContextError(
      `运行记录格式错误: ${runPath}: ${readRes.ok ? "根节点必须是对象" : readRes.message}`,
      true,
    );
  }
  const record = readRes.data;
  const stale: StaleItem[] = [];
  const currentHashes: Record<string, string> = {};

  const currentManifest = manifestPath(bundleRoot);
  const expectedManifestHash = record["manifest_hash"];
  if (!isFilePath(currentManifest)) {
    stale.push({ source: MANIFEST_REL_POSIX, reason: "missing" });
  } else {
    const actualManifestHash = sha256FileText(currentManifest);
    currentHashes[MANIFEST_REL_POSIX] = actualManifestHash;
    if (typeof expectedManifestHash !== "string" || !expectedManifestHash) {
      stale.push({ source: MANIFEST_REL_POSIX, reason: "manifest_hash_missing" });
    } else if (actualManifestHash !== expectedManifestHash) {
      stale.push({
        source: MANIFEST_REL_POSIX,
        reason: "hash_changed",
        expected: expectedManifestHash,
        actual: actualManifestHash,
      });
    }
  }

  const sectionsRaw = Array.isArray(record["sections"]) ? record["sections"] : [];
  const projectSources = new Set<string>();
  for (const item of sectionsRaw) {
    if (isPlainRecord(item) && item["selector"] === "fragment" && typeof item["source"] === "string") {
      projectSources.add(item["source"]);
    }
  }

  const recordedHashes = isPlainRecord(record["source_hashes"]) ? record["source_hashes"] : {};
  for (const [source, expected] of Object.entries(recordedHashes)) {
    const baseRoot = projectSources.has(source) ? projectRoot : bundleRoot;
    const srcCheck = resolveWithinRoot(baseRoot, source, {
      allowRoot: false,
      checkRealpath: existsSync(baseRoot),
      rejectTraversal: true,
    });
    if (!srcCheck.ok) {
      throw makeContextError(`运行记录 source_hashes 路径越界或非法: ${JSON.stringify(source)}`, true);
    }
    const targetPath = srcCheck.data.absolute;
    if (!isFilePath(targetPath)) {
      stale.push({ source, reason: "missing" });
      continue;
    }
    const current = sha256FileText(targetPath);
    currentHashes[source] = current;
    if (current !== expected) {
      stale.push({
        source,
        reason: "hash_changed",
        expected: typeof expected === "string" ? expected : String(expected),
        actual: current,
      });
    }
  }

  const hasPageMetaKey = "page_slice_meta" in record;
  const pageMeta = record["page_slice_meta"];
  let targetPage: string | null = null;
  if (options.page !== undefined || hasPageMetaKey) {
    if (!isPlainRecord(pageMeta)) {
      throw makeContextError(`运行记录 page_slice_meta 格式非法: ${runPath}`, true);
    }
    if (options.page !== undefined && pageMeta["page_key"] !== options.page) {
      throw makeContextError(`运行记录与请求页面不匹配: ${options.page}`);
    }
    targetPage = validatePageToken(
      options.page !== undefined ? options.page : pageMeta["page_key"],
      projectRoot,
      stage,
    );
    const expectedHashesRaw = pageMeta["source_hashes"];
    if (!isPlainRecord(expectedHashesRaw)) {
      throw makeContextError(`运行记录 page_slice_meta.source_hashes 格式非法: ${runPath}`, true);
    }
    const designRootResolved = resolve(projectRoot, "output", "design");
    for (const srcKey of Object.keys(expectedHashesRaw)) {
      const check = resolveWithinRoot(designRootResolved, srcKey, {
        allowRoot: false,
        checkRealpath: true,
        rejectTraversal: true,
      });
      if (!check.ok) {
        throw makeContextError(`运行记录 page_slice_meta.source_hashes 路径越界: ${JSON.stringify(srcKey)}`, true);
      }
    }
    try {
      const fresh = extractDesignFragment(
        projectRoot,
        String(pageMeta["module"] ?? ""),
        targetPage,
      );
      const freshHashes = fresh.page_slice_meta?.source_hashes ?? {};
      const allKeys = [...new Set([...Object.keys(expectedHashesRaw), ...Object.keys(freshHashes)])].sort();
      for (const source of allKeys) {
        if (!(source in expectedHashesRaw)) {
          stale.push({ source, reason: "page_source_added" });
        } else if (!(source in freshHashes)) {
          stale.push({ source, reason: "page_source_removed" });
        } else if (freshHashes[source] !== expectedHashesRaw[source]) {
          stale.push({
            source,
            reason: "page_slice_hash_changed",
            expected: String(expectedHashesRaw[source]),
            actual: freshHashes[source],
          });
        }
      }
    } catch (err) {
      if (err instanceof Error && "isToolError" in err && err.isToolError === true) {
        throw err;
      }
      const message = err instanceof Error ? err.message : String(err);
      stale.push({ source: "page_slice_meta", reason: "page_slice_unavailable", message });
    }
  } else if (
    (record["module"] !== null && record["module"] !== undefined) ||
    projectSources.size > 0 ||
    "closure_source_hashes" in record
  ) {
    const csh = record["closure_source_hashes"];
    if (!("closure_source_hashes" in record) || csh === null || csh === undefined) {
      stale.push({ source: "closure_source_hashes", reason: "closure_source_hashes_missing" });
    } else if (
      !isPlainRecord(csh) ||
      Object.keys(csh).length === 0 ||
      Object.keys(csh).some((k) => !k.trim())
    ) {
      stale.push({ source: "closure_source_hashes", reason: "closure_source_hashes_invalid" });
    } else {
      const designRootResolved = resolve(projectRoot, "output", "design");
      for (const relKey of Object.keys(csh).sort()) {
        const candidate = resolve(projectRoot, relKey);
        const check = resolveWithinRoot(designRootResolved, candidate, {
          allowRoot: false,
          checkRealpath: true,
          rejectTraversal: true,
        });
        if (!check.ok) {
          stale.push({ source: relKey, reason: "path_out_of_bounds" });
          continue;
        }
        if (!isFilePath(candidate)) {
          stale.push({ source: relKey, reason: "missing" });
          continue;
        }
        const actual = sha256FileText(candidate);
        currentHashes[relKey] = actual;
        if (actual !== csh[relKey]) {
          stale.push({
            source: relKey,
            reason: "hash_changed",
            expected: String(csh[relKey]),
            actual,
          });
        }
      }
    }
  }

  return {
    run: runPath,
    stage: record["stage"],
    page_key: targetPage,
    generated_at: record["generated_at"],
    stale,
    current_hashes: currentHashes,
    valid: stale.length === 0,
  };
}
