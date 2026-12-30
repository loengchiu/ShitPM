/**
 * prose-sync 0-token 精准标黄与槽位指纹刷新核心。
 *
 * 严格保留原始文件行尾（CRLF/LF，仅修改失配块头），写入统一 UTF-8 无 BOM，
 * 并严格防 `\u2028`/`\u2029` 行号错位。
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { computeEntityFingerprints, computeRefsHash } from "../../design/index.ts";
import { decodeUtf8Strict, isFilePath, writeUtf8 } from "../../lib/index.ts";
import { discoverTargetFiles, parseProseBlocks } from "./scan-core.ts";
import {
  STALE_MANIFEST_REL_POSIX,
  blockInAllowedPages,
  canEvaluateRefs,
  displayRelPath,
  formatMarkerBegin,
  splitLineEnding,
  splitLinesKeepends,
  type BlockedSlotEntry,
  type MarkStaleFileResult,
  type ProseSyntaxError,
  type RefreshFileResult,
  type RefreshedSlotEntry,
  type StaleMarkEntry,
} from "./types-core.ts";

function readRawPreserveEol(filePath: string): string {
  return decodeUtf8Strict(readFileSync(filePath));
}

function writeRawPreserveEol(filePath: string, content: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, { encoding: "utf8" });
}

export interface MarkStaleOptions {
  readonly projectRoot?: string | null;
  readonly indexAvailable?: boolean;
  readonly allowedPages?: ReadonlySet<string> | null;
  readonly write?: boolean;
}

/** 0-token 精准标黄：只改失配块头追加 `status=stale`，保留原换行符，绝不改写正文。 */
export function markStaleInFile(
  filePath: string,
  fingerprints: Readonly<Record<string, string>>,
  options: MarkStaleOptions = {},
): MarkStaleFileResult {
  const projectRoot = options.projectRoot ?? null;
  const indexAvailable = options.indexAvailable ?? true;
  const allowedPages = options.allowedPages ?? null;
  const write = options.write ?? false;
  const rel = displayRelPath(filePath, projectRoot);

  if (!isFilePath(filePath)) {
    return { file: rel, marked: [], already_stale: [], unchanged: 0, syntax_errors: [], written: false };
  }

  const rawText = readRawPreserveEol(filePath);
  const rawLines = splitLinesKeepends(rawText);
  const { blocks, syntaxErrors } = parseProseBlocks(rawText);

  const marked: StaleMarkEntry[] = [];
  const alreadyStale: StaleMarkEntry[] = [];
  let unchanged = 0;
  let changed = false;

  for (const block of blocks) {
    if (!blockInAllowedPages(block.id, allowedPages)) {
      unchanged += 1;
      continue;
    }
    const canEval = canEvaluateRefs(block.refs, indexAvailable);
    const { hash: currentHash, missing: missingRefs } = computeRefsHash(block.refs, fingerprints);
    const needsStale = canEval && (currentHash !== block.hash || missingRefs.length > 0);
    if (!needsStale) {
      if (block.status === "stale") {
        alreadyStale.push({
          kind: block.kind,
          id: block.id,
          file: rel,
          line: block.start_line,
          refs: block.refs,
          recorded_hash: block.hash,
          current_hash: currentHash,
          missing_refs: canEval ? missingRefs : [],
        });
      } else {
        unchanged += 1;
      }
      continue;
    }

    const entry: StaleMarkEntry = {
      kind: block.kind,
      id: block.id,
      file: rel,
      line: block.start_line,
      refs: block.refs,
      recorded_hash: block.hash,
      current_hash: currentHash,
      missing_refs: missingRefs,
    };
    if (block.status === "stale") {
      alreadyStale.push(entry);
      continue;
    }

    const idx = block.begin_line_idx;
    const rawLine = rawLines[idx] ?? "";
    const { body, eol } = splitLineEnding(rawLine);
    const indentLen = body.length - body.replace(/^[ \t]+/, "").length;
    const indent = body.slice(0, indentLen);
    rawLines[idx] =
      indent + formatMarkerBegin(block.kind, block.id, block.refs, block.hash, true) + eol;
    changed = true;
    marked.push(entry);
  }

  let written = false;
  if (write && changed && syntaxErrors.length === 0) {
    writeRawPreserveEol(filePath, rawLines.join(""));
    written = true;
  }

  return {
    file: rel,
    marked,
    already_stale: alreadyStale,
    unchanged,
    syntax_errors: syntaxErrors,
    written,
  };
}

export interface RefreshSlotsOptions {
  readonly slotIds?: ReadonlySet<string> | null;
  readonly projectRoot?: string | null;
  readonly indexAvailable?: boolean;
  readonly refreshAll?: boolean;
  readonly allowMissingRefs?: boolean;
  readonly write?: boolean;
}

/** 定向重写后校准最新指纹并移除 `status=stale`（索引不可用时拒绝刷新非 verif 槽位）。 */
export function refreshSlotsInFile(
  filePath: string,
  fingerprints: Readonly<Record<string, string>>,
  options: RefreshSlotsOptions = {},
): RefreshFileResult {
  const projectRoot = options.projectRoot ?? null;
  const indexAvailable = options.indexAvailable ?? true;
  const refreshAll = options.refreshAll ?? false;
  const allowMissingRefs = options.allowMissingRefs ?? false;
  const slotIds = options.slotIds ?? null;
  const write = options.write ?? false;
  const rel = displayRelPath(filePath, projectRoot);

  if (!isFilePath(filePath)) {
    return { file: rel, refreshed: [], blocked: [], matched_ids: [], syntax_errors: [], written: false };
  }

  const rawText = readRawPreserveEol(filePath);
  const rawLines = splitLinesKeepends(rawText);
  const { blocks, syntaxErrors } = parseProseBlocks(rawText);

  const refreshed: RefreshedSlotEntry[] = [];
  const blocked: BlockedSlotEntry[] = [];
  const matchedIds: string[] = [];
  let changed = false;

  for (const block of blocks) {
    const selected = refreshAll || (slotIds !== null && slotIds.has(block.id));
    if (!selected) {
      continue;
    }
    matchedIds.push(block.id);
    const canEval = canEvaluateRefs(block.refs, indexAvailable);
    if (!canEval) {
      blocked.push({
        kind: block.kind,
        id: block.id,
        file: rel,
        line: block.start_line,
        missing_refs: block.refs,
        message: `Design 索引不可用，拒绝刷新非 verif 槽位「${block.id}」`,
      });
      continue;
    }
    const { hash: currentHash, missing: missingRefs } = computeRefsHash(block.refs, fingerprints);
    if (missingRefs.length > 0 && !allowMissingRefs) {
      blocked.push({
        kind: block.kind,
        id: block.id,
        file: rel,
        line: block.start_line,
        missing_refs: missingRefs,
        message: `槽位「${block.id}」引用了已删除或不存在的上游实体，请先更新 refs 后再刷新`,
      });
      continue;
    }

    const idx = block.begin_line_idx;
    const rawLine = rawLines[idx] ?? "";
    const { body, eol } = splitLineEnding(rawLine);
    const indentLen = body.length - body.replace(/^[ \t]+/, "").length;
    const indent = body.slice(0, indentLen);
    const newLine =
      indent + formatMarkerBegin(block.kind, block.id, block.refs, currentHash, false) + eol;
    if (rawLines[idx] !== newLine) {
      rawLines[idx] = newLine;
      changed = true;
    }
    refreshed.push({
      kind: block.kind,
      id: block.id,
      file: rel,
      line: block.start_line,
      old_hash: block.hash,
      new_hash: currentHash,
    });
  }

  let written = false;
  if (write && changed && syntaxErrors.length === 0) {
    writeRawPreserveEol(filePath, rawLines.join(""));
    written = true;
  }

  return {
    file: rel,
    refreshed,
    blocked,
    matched_ids: matchedIds,
    syntax_errors: syntaxErrors,
    written,
  };
}

function writeStaleManifest(projectRoot: string, results: readonly MarkStaleFileResult[]): string {
  const manifestPath = join(resolve(projectRoot), STALE_MANIFEST_REL_POSIX);
  const items: Array<StaleMarkEntry & { newly_marked: boolean }> = [];
  for (const res of results) {
    for (const entry of res.marked) {
      items.push({ ...entry, newly_marked: true });
    }
    for (const entry of res.already_stale) {
      items.push({ ...entry, newly_marked: false });
    }
  }
  const payload = {
    schema_version: "shitpm-stale-prose/v1",
    stale_count: items.length,
    items,
  };
  writeUtf8(manifestPath, `${JSON.stringify(payload, null, 2)}\n`);
  return STALE_MANIFEST_REL_POSIX;
}

export function runProseMarkStale(
  projectRootRaw: string,
  options: {
    readonly files?: readonly string[] | null;
    readonly dryRun?: boolean;
  } = {},
): { exitCode: 0 | 1; report: Record<string, unknown> } {
  const root = resolve(projectRootRaw);
  const fpBundle = computeEntityFingerprints(root);
  if (fpBundle.index_error) {
    return {
      exitCode: 1,
      report: {
        mode: "mark-stale",
        index_available: false,
        index_error: fpBundle.index_error,
        error: `Design 索引加载失败，已中止标黄以避免覆写 stale-prose.json：${fpBundle.index_error}`,
      },
    };
  }
  const targets = discoverTargetFiles(root, options.files);
  const doWrite = !options.dryRun;
  const previewResults = targets.map((p) =>
    markStaleInFile(p, fpBundle.fingerprints, {
      projectRoot: root,
      indexAvailable: fpBundle.index_available,
      write: false,
    }),
  );
  const syntaxAll: ProseSyntaxError[] = previewResults.flatMap((r) =>
    r.syntax_errors.map((err) => ({ ...err, file: r.file })),
  );

  let fileResults: MarkStaleFileResult[];
  let manifestRel: string | null = null;
  if (doWrite && syntaxAll.length === 0) {
    fileResults = targets.map((p) =>
      markStaleInFile(p, fpBundle.fingerprints, {
        projectRoot: root,
        indexAvailable: fpBundle.index_available,
        write: true,
      }),
    );
    manifestRel = writeStaleManifest(root, fileResults);
  } else {
    fileResults = previewResults;
  }

  const totalMarked = fileResults.reduce((acc, r) => acc + r.marked.length, 0);
  const totalStale =
    totalMarked + fileResults.reduce((acc, r) => acc + r.already_stale.length, 0);

  return {
    exitCode: syntaxAll.length > 0 ? 1 : 0,
    report: {
      mode: "mark-stale",
      dry_run: Boolean(options.dryRun),
      index_available: fpBundle.index_available,
      manifest: manifestRel,
      newly_marked: totalMarked,
      total_stale: totalStale,
      syntax_error_count: syntaxAll.length,
      syntax_errors: syntaxAll,
      files: fileResults,
    },
  };
}

export function runProseRefresh(
  projectRootRaw: string,
  options: {
    readonly files?: readonly string[] | null;
    readonly slotIds?: readonly string[];
    readonly refreshAll?: boolean;
    readonly allowMissingRefs?: boolean;
    readonly dryRun?: boolean;
  } = {},
): { exitCode: 0 | 1; report: Record<string, unknown> } {
  const root = resolve(projectRootRaw);
  const fpBundle = computeEntityFingerprints(root);
  if (fpBundle.index_error) {
    return {
      exitCode: 1,
      report: {
        mode: "refresh",
        index_available: false,
        index_error: fpBundle.index_error,
        error: `Design 索引加载失败，已中止刷新以避免部分写入：${fpBundle.index_error}`,
      },
    };
  }
  const targets = discoverTargetFiles(root, options.files);
  const doWrite = !options.dryRun;
  const refreshAll = Boolean(options.refreshAll);
  const slotIdSet = !refreshAll && options.slotIds ? new Set(options.slotIds) : null;

  const previewResults = targets.map((p) =>
    refreshSlotsInFile(p, fpBundle.fingerprints, {
      slotIds: slotIdSet,
      projectRoot: root,
      indexAvailable: fpBundle.index_available,
      refreshAll,
      allowMissingRefs: options.allowMissingRefs,
      write: false,
    }),
  );
  const syntaxAll: ProseSyntaxError[] = previewResults.flatMap((r) =>
    r.syntax_errors.map((err) => ({ ...err, file: r.file })),
  );

  const fileResults =
    doWrite && syntaxAll.length === 0
      ? targets.map((p) =>
          refreshSlotsInFile(p, fpBundle.fingerprints, {
            slotIds: slotIdSet,
            projectRoot: root,
            indexAvailable: fpBundle.index_available,
            refreshAll,
            allowMissingRefs: options.allowMissingRefs,
            write: true,
          }),
        )
      : previewResults;

  const matchedIds = new Set(fileResults.flatMap((r) => r.matched_ids));
  const notFoundSlots = slotIdSet
    ? [...slotIdSet].filter((id) => !matchedIds.has(id)).sort()
    : [];
  const totalRefreshed = fileResults.reduce((acc, r) => acc + r.refreshed.length, 0);
  const totalBlocked = fileResults.reduce((acc, r) => acc + r.blocked.length, 0);

  return {
    exitCode:
      totalBlocked > 0 || syntaxAll.length > 0 || notFoundSlots.length > 0 ? 1 : 0,
    report: {
      mode: "refresh",
      dry_run: Boolean(options.dryRun),
      index_available: fpBundle.index_available,
      index_error: fpBundle.index_error,
      refreshed_count: totalRefreshed,
      blocked_count: totalBlocked,
      not_found_slots: notFoundSlots,
      syntax_error_count: syntaxAll.length,
      syntax_errors: syntaxAll,
      files: fileResults,
    },
  };
}
