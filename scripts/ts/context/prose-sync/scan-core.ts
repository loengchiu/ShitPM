/**
 * prose-sync 文档块扫描、目标文件发现与只读检查核心。
 *
 * 严格复用 `lib/markdown.ts` 的 `computeFenceFlags`、`lib/fs-safe.ts` 的 `splitLines`
 * 与 `lib/prd-target.ts` 的 `discoverPrdFiles`。
 */

import { isAbsolute, join, resolve } from "node:path";
import { computeEntityFingerprints, computeRefsHash } from "../../design/index.ts";
import {
  computeFenceFlags,
  discoverPrdFiles,
  isFilePath,
  readUtf8,
  splitLines,
} from "../../lib/index.ts";
import {
  MARKER_BEGIN_RE,
  MARKER_END_RE,
  MARKER_LOOSE_RE,
  blockInAllowedPages,
  canEvaluateRefs,
  displayRelPath,
  type ProseBlock,
  type ProseBlockKind,
  type ProseFileCheckResult,
  type ProseSyntaxError,
  type StaleBlockEntry,
} from "./types-core.ts";

interface ActiveBlock {
  readonly kind: ProseBlockKind;
  readonly id: string;
  readonly refs: readonly string[];
  readonly hash: string;
  readonly status: "fresh" | "stale";
  readonly start_line: number;
  readonly begin_line_idx: number;
}

/** 解析文档内全部 `prose:begin` 与 `bound:begin` 块（复用 CommonMark 围栏状态机）。 */
export function parseProseBlocks(text: string): {
  blocks: ProseBlock[];
  syntaxErrors: ProseSyntaxError[];
} {
  const lines = splitLines(text);
  const fences = computeFenceFlags(lines);
  const blocks: ProseBlock[] = [];
  const syntaxErrors: ProseSyntaxError[] = [];
  const seenIds = new Set<string>();
  let active: ActiveBlock | null = null;

  for (let idx = 0; idx < lines.length; idx += 1) {
    if (fences[idx]) {
      continue;
    }
    const stripped = (lines[idx] ?? "").trim();
    const mBegin = MARKER_BEGIN_RE.exec(stripped);
    if (mBegin) {
      const kind: ProseBlockKind = mBegin[1] === "bound" ? "bound" : "prose";
      const slotId = mBegin[2] ?? "";
      const refs = (mBegin[3] ?? "")
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
      const recordedHash = mBegin[4] ?? "";
      const status: "fresh" | "stale" = mBegin[5] === "stale" ? "stale" : "fresh";

      if (active !== null) {
        syntaxErrors.push({
          code: "prose_nested_or_unclosed",
          line: idx + 1,
          slot_id: active.id,
          message: `槽位「${active.id}」未闭合就遇到新的 ${kind}:begin「${slotId}」`,
        });
      }
      const key = `${kind}:${slotId}`;
      if (seenIds.has(key)) {
        syntaxErrors.push({
          code: "prose_duplicate_id",
          line: idx + 1,
          slot_id: slotId,
          message: `重复的 ${kind} 槽位 ID：「${slotId}」`,
        });
      }
      seenIds.add(key);
      active = {
        kind,
        id: slotId,
        refs,
        hash: recordedHash,
        status,
        start_line: idx + 1,
        begin_line_idx: idx,
      };
      continue;
    }

    const mEnd = MARKER_END_RE.exec(stripped);
    if (mEnd) {
      const endKind: ProseBlockKind = mEnd[1] === "bound" ? "bound" : "prose";
      const endId = mEnd[2] ?? "";
      if (active === null) {
        syntaxErrors.push({
          code: "prose_orphan_end",
          line: idx + 1,
          slot_id: endId,
          message: `孤立的 ${endKind}:end「${endId}」，缺少对应的 ${endKind}:begin`,
        });
        continue;
      }
      if (active.kind !== endKind || active.id !== endId) {
        syntaxErrors.push({
          code: "prose_mismatched_end",
          line: idx + 1,
          slot_id: endId,
          message: `${endKind}:end「${endId}」与未闭合的 ${active.kind}「${active.id}」不匹配`,
        });
        continue;
      }
      blocks.push({
        ...active,
        end_line: idx + 1,
        end_line_idx: idx,
        body: lines.slice(active.begin_line_idx + 1, idx).join("\n"),
      });
      active = null;
      continue;
    }

    if (MARKER_LOOSE_RE.test(stripped)) {
      syntaxErrors.push({
        code: "prose_malformed_marker",
        line: idx + 1,
        slot_id: null,
        message: `畸形的同源绑定标记（属性顺序、ID 字符或 12 位 hash 不合法）：${stripped.slice(0, 120)}`,
      });
    }
  }

  if (active !== null) {
    syntaxErrors.push({
      code: "prose_unclosed",
      line: active.start_line,
      slot_id: active.id,
      message: `槽位「${active.id}」缺少闭合标记 ${active.kind}:end`,
    });
  }

  return { blocks, syntaxErrors };
}

export function discoverTargetFiles(
  projectRootRaw: string,
  explicitFiles?: readonly string[] | null,
): string[] {
  const root = resolve(projectRootRaw);
  if (explicitFiles && explicitFiles.length > 0) {
    return explicitFiles.map((item) => (isAbsolute(item) ? resolve(item) : resolve(root, item)));
  }
  const targets: string[] = discoverPrdFiles(root).map((rel) => join(root, rel));
  const markNotes = join(root, "output", "prototype", "mark", "notes.md");
  if (isFilePath(markNotes)) {
    targets.push(markNotes);
  }
  return targets;
}

export interface CheckFileProseOptions {
  readonly projectRoot?: string | null;
  readonly indexAvailable?: boolean;
  readonly allowedPages?: ReadonlySet<string> | null;
}

/** 绝对只读检查单个文件的 prose 与 bound 槽位是否过期。 */
export function checkFileProse(
  filePath: string,
  fingerprints: Readonly<Record<string, string>>,
  options: CheckFileProseOptions = {},
): ProseFileCheckResult {
  const projectRoot = options.projectRoot ?? null;
  const indexAvailable = options.indexAvailable ?? true;
  const allowedPages = options.allowedPages ?? null;
  const rel = displayRelPath(filePath, projectRoot);

  if (!isFilePath(filePath)) {
    return {
      file: rel,
      exists: false,
      total_blocks: 0,
      fresh_count: 0,
      unevaluated_count: 0,
      stale_blocks: [],
      syntax_errors: [],
    };
  }

  const text = readUtf8(filePath);
  const { blocks, syntaxErrors } = parseProseBlocks(text);
  const staleBlocks: StaleBlockEntry[] = [];
  let freshCount = 0;
  let unevaluatedCount = 0;

  for (const block of blocks) {
    if (!blockInAllowedPages(block.id, allowedPages)) {
      continue;
    }
    const canEval = canEvaluateRefs(block.refs, indexAvailable);
    const { hash: currentHash, missing: missingRefs } = computeRefsHash(block.refs, fingerprints);
    const hashChanged = canEval && currentHash !== block.hash;
    const isMarkedStale = block.status === "stale";

    if (isMarkedStale || hashChanged || (canEval && missingRefs.length > 0)) {
      const reasonParts: string[] = [];
      if (hashChanged) {
        reasonParts.push(`上游指纹已变（记录 ${block.hash} -> 现行 ${currentHash}）`);
      }
      if (isMarkedStale) {
        reasonParts.push("已标黄待刷（status=stale）");
      }
      if (canEval && missingRefs.length > 0) {
        reasonParts.push(`引用实体已删除或不存在：${missingRefs.join(", ")}`);
      }
      staleBlocks.push({
        kind: block.kind,
        id: block.id,
        file: rel,
        line: block.start_line,
        refs: block.refs,
        recorded_hash: block.hash,
        current_hash: currentHash,
        marked_stale: isMarkedStale,
        hash_changed: hashChanged,
        missing_refs: canEval ? missingRefs : [],
        reason: reasonParts.join("；"),
      });
    } else if (!canEval) {
      unevaluatedCount += 1;
    } else {
      freshCount += 1;
    }
  }

  return {
    file: rel,
    exists: true,
    total_blocks: blocks.length,
    fresh_count: freshCount,
    unevaluated_count: unevaluatedCount,
    stale_blocks: staleBlocks,
    syntax_errors: syntaxErrors,
  };
}

export interface ProseCheckReport {
  readonly mode: "check";
  readonly index_available: boolean;
  readonly index_error: string | null;
  readonly stale_severity: "red" | "risk";
  readonly total_files: number;
  readonly total_blocks: number;
  readonly unevaluated_count: number;
  readonly stale_count: number;
  readonly syntax_error_count: number;
  readonly stale_blocks: readonly StaleBlockEntry[];
  readonly syntax_errors: readonly ProseSyntaxError[];
  readonly files: readonly ProseFileCheckResult[];
}

export function runProseCheck(
  projectRootRaw: string,
  options: {
    readonly files?: readonly string[] | null;
    readonly allowStaleWarn?: boolean;
  } = {},
): { exitCode: 0 | 1; report: ProseCheckReport } {
  const root = resolve(projectRootRaw);
  const fpBundle = computeEntityFingerprints(root);
  const targets = discoverTargetFiles(root, options.files);
  const fileResults = targets.map((p) =>
    checkFileProse(p, fpBundle.fingerprints, {
      projectRoot: root,
      indexAvailable: fpBundle.index_available,
    }),
  );
  const staleAll = fileResults.flatMap((r) => r.stale_blocks);
  const syntaxAll: ProseSyntaxError[] = fileResults.flatMap((r) =>
    r.syntax_errors.map((err) => ({ ...err, file: r.file })),
  );
  const severity: "red" | "risk" = options.allowStaleWarn ? "risk" : "red";
  const report: ProseCheckReport = {
    mode: "check",
    index_available: fpBundle.index_available,
    index_error: fpBundle.index_error,
    stale_severity: severity,
    total_files: fileResults.length,
    total_blocks: fileResults.reduce((acc, r) => acc + r.total_blocks, 0),
    unevaluated_count: fileResults.reduce((acc, r) => acc + r.unevaluated_count, 0),
    stale_count: staleAll.length,
    syntax_error_count: syntaxAll.length,
    stale_blocks: staleAll,
    syntax_errors: syntaxAll,
    files: fileResults,
  };

  const hasError = Boolean(fpBundle.index_error) || syntaxAll.length > 0;
  const hasStaleBlock = staleAll.length > 0 && !options.allowStaleWarn;
  return { exitCode: hasError || hasStaleBlock ? 1 : 0, report };
}

export function formatProseCheckText(report: ProseCheckReport): string {
  const lines: string[] = [
    `prose-sync check: files=${report.total_files} blocks=${report.total_blocks} ` +
      `stale=${report.stale_count} (${report.stale_severity}) unevaluated=${report.unevaluated_count} ` +
      `syntax_errors=${report.syntax_error_count}`,
  ];
  if (report.index_error) {
    lines.push(`  [red] Design 索引加载失败：${report.index_error}`);
  }
  for (const item of report.stale_blocks) {
    lines.push(`  [${report.stale_severity}] ${item.file}:${item.line} ${item.id} — ${item.reason}`);
  }
  for (const err of report.syntax_errors) {
    lines.push(`  [red] ${err.file ?? ""}:${err.line} ${err.code} — ${err.message}`);
  }
  return `${lines.join("\n")}\n`;
}
