/**
 * `prototype-mark-notes` 按模块原始行块隔离切分、待办局部合并与只读 `--check` 差异核心（4.2.7 T-4）。
 *
 * - 对非目标模块 / 全局共享页 / 孤儿条目绕过 `parseExistingNotes`，逐字保留原始 Markdown 与 HTML 注释；
 * - 单独提取并单次输出顶部 HTML 头注释，扫描 `# `/`## ` 时跟踪多行 `<!-- ... -->` 状态防注释腰斩；
 * - `notes.todo.md` 剥离 H1 尾部 `  （<相对路径>）` 括注按模块段局部合并，保留顶部注释及两个固定尾段。
 */

import { join } from "node:path";
import {
  hasConflictingPageCodePrefix,
  isFilePath,
  modulePrdAliases,
  normalizePageMatchKey,
  readUtf8Safe,
  splitLines,
} from "../../lib/index.ts";
import { normBodyLines } from "./merge-core.ts";
import {
  ANCHOR_ACTION,
  ANCHOR_FIELD,
  ANCHOR_INPUT,
  ANCHOR_PAGE,
  type ExistingNote,
  type MarkAnchor,
  type MarkCheckDiff,
  type MarkCheckDiffItem,
  type MarkPartitionResult,
  type RawNoteSection,
} from "./types-core.ts";

const TODO_TAIL_TEMPLATE = "未匹配或歧义导出模板";
const TODO_TAIL_MERGE = "待人工合并的备注条目";
const ENTRY_HEADER_RE = /^(\d+)\s+(.+?)\s+(field|input|action|page)(?:\s+(.+))?$/;

export interface ModuleMatchContext {
  readonly projectRoot: string;
  readonly moduleName: string;
  readonly allowedPageNames: ReadonlySet<string>;
  readonly targetModuleKeys: ReadonlySet<string>;
  readonly pageToFileId: ReadonlyMap<string, string>;
  readonly routeMeta: ReadonlyMap<string, { readonly sourceFileId: string; readonly module: string }>;
  readonly moduleAliasSet: ReadonlySet<string>;
}

function isMarkAnchor(value: string): value is MarkAnchor {
  return value === ANCHOR_FIELD || value === ANCHOR_INPUT || value === ANCHOR_ACTION || value === ANCHOR_PAGE;
}

function updateCommentState(line: string, inComment: boolean): boolean {
  let active = inComment;
  let idx = 0;
  while (idx < line.length) {
    if (!active) {
      const open = line.indexOf("<!--", idx);
      if (open === -1) break;
      active = true;
      idx = open + 4;
    } else {
      const close = line.indexOf("-->", idx);
      if (close === -1) break;
      active = false;
      idx = close + 3;
    }
  }
  return active;
}

function stripTodoPathSuffix(heading: string): string {
  return heading.replace(/\s+（[^）]+）\s*$/, "").trim();
}

export function loadRouteModuleMeta(projectRoot: string): Map<string, { readonly sourceFileId: string; readonly module: string }> {
  const out = new Map<string, { readonly sourceFileId: string; readonly module: string }>();
  const routesPath = join(projectRoot, "output", "prototype", "src", "routes.js");
  if (!isFilePath(routesPath)) return out;
  const readRes = readUtf8Safe(routesPath);
  if (!readRes.ok) return out;
  const objRe = /\{[^{}]*\}/g;
  const titleRe = /\btitle\s*:\s*["']([^"']+)["']/;
  const modRe = /\bmodule\s*:\s*["']([^"']+)["']/;
  const sfidRe = /\bsource_file_id\s*:\s*["']([^"']+)["']/;
  for (const m of readRes.data.matchAll(objRe)) {
    const block = m[0];
    const title = titleRe.exec(block)?.[1]?.trim();
    if (!title) continue;
    const mod = modRe.exec(block)?.[1]?.trim() ?? "";
    const sfid = sfidRe.exec(block)?.[1]?.trim() ?? "";
    if (!mod && !sfid) continue;
    if (!out.has(title)) out.set(title, { sourceFileId: sfid, module: mod });
  }
  return out;
}

export function createModuleMatchContext(
  projectRoot: string,
  moduleName: string,
  allowedPageNames: ReadonlySet<string>,
  targetModuleKeys: ReadonlySet<string>,
  pageToFileId: ReadonlyMap<string, string>,
): ModuleMatchContext {
  const aliases = modulePrdAliases(projectRoot, moduleName);
  const aliasSet = new Set<string>([...targetModuleKeys, ...aliases.targetAliases, moduleName]);
  return {
    projectRoot,
    moduleName,
    allowedPageNames,
    targetModuleKeys,
    pageToFileId,
    routeMeta: loadRouteModuleMeta(projectRoot),
    moduleAliasSet: aliasSet,
  };
}

export function pageBelongsToTargetModule(pageName: string, ctx: ModuleMatchContext): boolean {
  const clean = stripTodoPathSuffix(pageName);
  if (!clean) return false;
  if (ctx.allowedPageNames.has(clean)) return true;

  const cleanKey = normalizePageMatchKey(clean, true);
  if (cleanKey) {
    for (const [irPage, fid] of ctx.pageToFileId) {
      if (hasConflictingPageCodePrefix(clean, irPage)) continue;
      if (normalizePageMatchKey(irPage, true) === cleanKey) {
        return ctx.targetModuleKeys.has(fid);
      }
    }
  }

  const exactRoute = ctx.routeMeta.get(clean);
  if (exactRoute) {
    if (exactRoute.sourceFileId) return ctx.targetModuleKeys.has(exactRoute.sourceFileId);
    if (exactRoute.module) return ctx.moduleAliasSet.has(exactRoute.module);
  }
  if (cleanKey) {
    for (const [rTitle, meta] of ctx.routeMeta) {
      if (hasConflictingPageCodePrefix(clean, rTitle)) continue;
      if (normalizePageMatchKey(rTitle, true) === cleanKey) {
        if (meta.sourceFileId) return ctx.targetModuleKeys.has(meta.sourceFileId);
        if (meta.module) return ctx.moduleAliasSet.has(meta.module);
      }
    }
  }
  // 两处均未命中（或为共享页/孤儿条目）：fail-safe 归入 otherNotes 原样保留
  return false;
}

export function parseNotesTextEntries(rawText: string): ExistingNote[] {
  if (!rawText.trim()) return [];
  const cleaned = rawText
    .replace(/\r\n?/g, "\n")
    .replace(/<!--(?!\s*(?:bound|prose):)[\s\S]*?-->/g, "");
  const entries: ExistingNote[] = [];
  let currentPage = "";
  let order = 0;
  let cur: { id: number; page: string; label: string; anchor: MarkAnchor; block: string; body: string[]; order: number } | null = null;
  const flush = (): void => {
    if (!cur) return;
    entries.push({
      id: cur.id,
      page: cur.page,
      label: cur.label,
      anchor: cur.anchor,
      block: cur.block,
      body: cur.body.join("\n").replace(/^\n+|\n+$/g, ""),
      order: cur.order,
    });
    cur = null;
  };
  let inComment = false;
  for (const line of splitLines(cleaned)) {
    const lineStartsOutsideComment = !inComment;
    if (lineStartsOutsideComment && line.startsWith("# ") && !line.startsWith("## ")) {
      flush();
      currentPage = line.slice(2).trim();
    } else if (lineStartsOutsideComment && line.startsWith("## ")) {
      flush();
      const m = ENTRY_HEADER_RE.exec(line.slice(3).trim());
      const anchorToken = m?.[3] ?? "";
      if (m && isMarkAnchor(anchorToken)) {
        order += 1;
        cur = {
          id: Number(m[1]),
          page: currentPage,
          label: (m[2] ?? "").trim(),
          anchor: anchorToken,
          block: (m[4] ?? "").trim(),
          body: [],
          order,
        };
      }
    } else if (cur) {
      cur.body.push(line);
    }
    inComment = updateCommentState(line, inComment);
  }
  flush();
  return entries;
}

function splitTopSections(rawText: string): { readonly headerComment: string; readonly blocks: readonly { readonly heading: string; readonly rawText: string }[] } {
  const lines = splitLines(rawText);
  const headerLines: string[] = [];
  const blocks: Array<{ heading: string; lines: string[] }> = [];
  let cur: { heading: string; lines: string[] } | null = null;
  let inComment = false;

  for (const line of lines) {
    const outside = !inComment;
    if (outside && line.startsWith("# ") && !line.startsWith("## ")) {
      cur = { heading: line.slice(2).trim(), lines: [line] };
      blocks.push(cur);
    } else if (cur) {
      cur.lines.push(line);
    } else {
      headerLines.push(line);
    }
    inComment = updateCommentState(line, inComment);
  }
  return {
    headerComment: headerLines.join("\n").replace(/\n+$/, ""),
    blocks: blocks.map((b) => ({ heading: b.heading, rawText: b.lines.join("\n").replace(/\n+$/, "") })),
  };
}

function extractEntryIdsAndCount(rawText: string): { readonly ids: Set<number>; readonly count: number } {
  const ids = new Set<number>();
  let count = 0;
  let inComment = false;
  for (const line of splitLines(rawText)) {
    if (!inComment && line.startsWith("## ")) {
      const m = ENTRY_HEADER_RE.exec(line.slice(3).trim());
      if (m && isMarkAnchor(m[3] ?? "")) {
        ids.add(Number(m[1]));
        count += 1;
      }
    }
    inComment = updateCommentState(line, inComment);
  }
  return { ids, count };
}

export function partitionNotesByModule(rawText: string, ctx: ModuleMatchContext): MarkPartitionResult {
  if (!rawText.trim()) {
    return {
      headerComment: "",
      sections: [],
      targetExistingNotes: [],
      otherEntryCount: 0,
      reservedIds: new Set<number>(),
      targetRawText: "",
    };
  }
  const { headerComment, blocks } = splitTopSections(rawText);
  const sections: RawNoteSection[] = [];
  const targetChunks: string[] = [];
  const reservedIds = new Set<number>();
  let otherEntryCount = 0;

  for (const block of blocks) {
    const isTarget = pageBelongsToTargetModule(block.heading, ctx);
    sections.push({ pageName: block.heading, rawText: block.rawText, isTarget });
    if (isTarget) {
      targetChunks.push(block.rawText);
    } else {
      const extracted = extractEntryIdsAndCount(block.rawText);
      for (const id of extracted.ids) reservedIds.add(id);
      otherEntryCount += extracted.count;
    }
  }
  const targetRawText = targetChunks.join("\n\n");
  return {
    headerComment,
    sections,
    targetExistingNotes: parseNotesTextEntries(targetRawText),
    otherEntryCount,
    reservedIds,
    targetRawText,
  };
}

export function mergePartitionedNotes(
  existingHeaderComment: string,
  targetRenderedMd: string,
  existingSections: readonly RawNoteSection[],
): string {
  const rendered = splitTopSections(targetRenderedMd);
  const header = existingHeaderComment.trim() ? existingHeaderComment.replace(/\n+$/, "") : rendered.headerComment;
  const newTargetMap = new Map<string, string>();
  const newOrder: string[] = [];
  for (const b of rendered.blocks) {
    newTargetMap.set(b.heading, b.rawText);
    if (!newOrder.includes(b.heading)) newOrder.push(b.heading);
  }

  const outSections: string[] = [];
  const emittedTargets = new Set<string>();
  for (const sec of existingSections) {
    if (!sec.isTarget) {
      outSections.push(sec.rawText);
    } else {
      const replacement = newTargetMap.get(sec.pageName);
      if (replacement !== undefined && !emittedTargets.has(sec.pageName)) {
        outSections.push(replacement);
        emittedTargets.add(sec.pageName);
      }
    }
  }
  for (const pageName of newOrder) {
    if (emittedTargets.has(pageName)) continue;
    const raw = newTargetMap.get(pageName);
    if (raw !== undefined) outSections.push(raw);
  }

  const parts: string[] = [];
  if (header.trim()) parts.push(header.trimEnd());
  if (outSections.length > 0) parts.push(outSections.join("\n\n"));
  return parts.length > 0 ? `${parts.join("\n\n").replace(/\s+$/, "")}\n` : "";
}

function splitTailItems(rawText: string): readonly { readonly title: string; readonly raw: string }[] {
  const lines = splitLines(rawText);
  const items: Array<{ title: string; lines: string[] }> = [];
  let cur: { title: string; lines: string[] } | null = null;
  let inComment = false;
  for (const line of lines) {
    const outside = !inComment;
    if (outside && line.startsWith("# ") && !line.startsWith("## ")) {
      inComment = updateCommentState(line, inComment);
      continue;
    }
    if (outside && line.startsWith("## ")) {
      cur = { title: line.slice(3).trim(), lines: [line] };
      items.push(cur);
    } else if (cur) {
      cur.lines.push(line);
    }
    inComment = updateCommentState(line, inComment);
  }
  return items.map((i) => ({ title: i.title, raw: i.lines.join("\n").replace(/\n+$/, "") }));
}

function mergeTailItems(
  existingRaw: string,
  newRaw: string,
): readonly string[] {
  const existingItems = splitTailItems(existingRaw);
  const newItems = splitTailItems(newRaw);
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const item of [...existingItems, ...newItems]) {
    if (seen.has(item.title)) continue;
    seen.add(item.title);
    merged.push(item.raw);
  }
  return merged;
}

export function mergeTodoByModule(
  existingTodoText: string,
  newTargetTodoText: string,
  ctx: ModuleMatchContext,
): string {
  const existing = existingTodoText.trim() ? splitTopSections(existingTodoText) : { headerComment: "", blocks: [] };
  const incoming = newTargetTodoText.trim() ? splitTopSections(newTargetTodoText) : { headerComment: "", blocks: [] };

  let existingTemplateRaw = "";
  let existingMergeRaw = "";
  let newTemplateRaw = "";
  let newMergeRaw = "";
  const pageBlocks: string[] = [];
  const newPageMap = new Map<string, string>();
  const newPageOrder: string[] = [];

  for (const b of incoming.blocks) {
    if (b.heading === TODO_TAIL_TEMPLATE) newTemplateRaw = b.rawText;
    else if (b.heading === TODO_TAIL_MERGE) newMergeRaw = b.rawText;
    else {
      const key = stripTodoPathSuffix(b.heading);
      newPageMap.set(key, b.rawText);
      if (!newPageOrder.includes(key)) newPageOrder.push(key);
    }
  }

  const emitted = new Set<string>();
  for (const b of existing.blocks) {
    if (b.heading === TODO_TAIL_TEMPLATE) { existingTemplateRaw = b.rawText; continue; }
    if (b.heading === TODO_TAIL_MERGE) { existingMergeRaw = b.rawText; continue; }
    const key = stripTodoPathSuffix(b.heading);
    if (pageBelongsToTargetModule(key, ctx)) {
      const replacement = newPageMap.get(key);
      if (replacement !== undefined && !emitted.has(key)) {
        pageBlocks.push(replacement);
        emitted.add(key);
      }
    } else {
      pageBlocks.push(b.rawText);
    }
  }
  for (const key of newPageOrder) {
    if (emitted.has(key)) continue;
    const raw = newPageMap.get(key);
    if (raw !== undefined) pageBlocks.push(raw);
  }

  const templateItems = mergeTailItems(existingTemplateRaw, newTemplateRaw);
  const mergeItems = mergeTailItems(existingMergeRaw, newMergeRaw);
  if (pageBlocks.length === 0 && templateItems.length === 0 && mergeItems.length === 0) {
    return "";
  }

  const parts: string[] = [];
  const header = pageBlocks.length > 0
    ? (existing.headerComment.trim() ? existing.headerComment.trimEnd() : incoming.headerComment.trimEnd())
    : "";
  if (header) parts.push(header);
  if (pageBlocks.length > 0) parts.push(pageBlocks.join("\n\n"));
  if (templateItems.length > 0) parts.push(`# ${TODO_TAIL_TEMPLATE}\n\n${templateItems.join("\n\n")}`);
  if (mergeItems.length > 0) parts.push(`# ${TODO_TAIL_MERGE}\n\n${mergeItems.join("\n\n")}`);
  return `${parts.join("\n\n").replace(/\s+$/, "")}\n`;
}

export function computeMarkCheckDiff(existingRaw: string, candidateRaw: string): MarkCheckDiff {
  const oldNotes = parseNotesTextEntries(existingRaw);
  const newNotes = parseNotesTextEntries(candidateRaw);
  const keyOf = (n: ExistingNote): string => `${n.page}\0${n.label}\0${n.anchor}\0${n.block}`;
  const oldMap = new Map<string, ExistingNote>();
  const newMap = new Map<string, ExistingNote>();
  for (const n of oldNotes) if (!oldMap.has(keyOf(n))) oldMap.set(keyOf(n), n);
  for (const n of newNotes) if (!newMap.has(keyOf(n))) newMap.set(keyOf(n), n);

  const items: MarkCheckDiffItem[] = [];
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  let removed = 0;
  let idChanged = 0;

  for (const [key, n] of newMap) {
    const old = oldMap.get(key);
    if (!old) {
      added += 1;
      items.push({ status: "added", page: n.page, label: n.label, anchor: n.anchor, block: n.block, new_id: n.id });
      continue;
    }
    const oldNorm = normBodyLines(old.body).join("\n");
    const newNorm = normBodyLines(n.body).join("\n");
    const oldBound = old.body.match(/hash=([0-9a-f]{12})/)?.[1] ?? "";
    const newBound = n.body.match(/hash=([0-9a-f]{12})/)?.[1] ?? "";
    const oldStale = old.body.includes("status=stale");
    const newStale = n.body.includes("status=stale");
    if (oldNorm !== newNorm || oldBound !== newBound || oldStale !== newStale) {
      updated += 1;
      items.push({ status: "updated", page: n.page, label: n.label, anchor: n.anchor, block: n.block, old_id: old.id, new_id: n.id });
    } else if (old.id !== n.id) {
      idChanged += 1;
      items.push({ status: "id_changed", page: n.page, label: n.label, anchor: n.anchor, block: n.block, old_id: old.id, new_id: n.id });
    } else {
      unchanged += 1;
    }
  }
  for (const [key, old] of oldMap) {
    if (!newMap.has(key)) {
      removed += 1;
      items.push({ status: "removed", page: old.page, label: old.label, anchor: old.anchor, block: old.block, old_id: old.id });
    }
  }
  return {
    has_changes: added > 0 || updated > 0 || removed > 0 || idChanged > 0,
    added,
    updated,
    unchanged,
    removed,
    id_changed: idChanged,
    items,
  };
}
