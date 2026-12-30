/**
 * `prototype-mark-notes` 组装核心：从 Design 构建条目、碰撞消歧、挂载 bound 哈希并键控合并（4.2.7 T-4）。
 */

import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { computeRefsHash, MANIFEST_RELATIVE_POSIX } from "../../design/index.ts";
import { isDirPath, isFilePath, pageHasFieldAnchor, readUtf8Safe, writeUtf8 } from "../../lib/index.ts";
import { applyDesignRules, applyExportTemplates } from "./assign-core.ts";
import { classifyRuleLine, parseDesignForMark, scanSourceMarks } from "./extract-core.ts";
import { extractDesignFromIrV2 } from "./ir-v2-core.ts";
import { mergeExistingIds } from "./merge-core.ts";
import {
  computeMarkCheckDiff,
  createModuleMatchContext,
  mergePartitionedNotes,
  mergeTodoByModule,
  pageBelongsToTargetModule,
  parseNotesTextEntries,
  partitionNotesByModule,
  type ModuleMatchContext,
} from "./partition-core.ts";
import { renderNotesMarkdown, renderTodoMarkdown } from "./render-core.ts";
import {
  ANCHOR_FIELD,
  ANCHOR_PAGE,
  DISPLAY_CONDITION_NOISE,
  FIELD_COLUMNS,
  MARK_CATEGORIES,
  OP_COLUMNS,
  addEntryItem,
  createMarkEntry,
  entryIsEmpty,
  entryOnlyGeneric,
  tableRowAnchor,
  type ExistingNote,
  type MarkDesignData,
  type MarkEntry,
  type TodoExtra,
} from "./types-core.ts";

export interface BuildMarkNotesOptions {
  readonly existingNotes?: readonly ExistingNote[];
  readonly reservedIds?: ReadonlySet<number>;
  readonly overwriteReset?: boolean;
  readonly legacyMarks?: readonly (readonly [string, string, string])[];
  readonly pagesWithoutFieldAnchor?: ReadonlySet<string>;
  readonly pagePermLines?: ReadonlyMap<string, readonly string[]>;
  readonly entryRefs?: ReadonlyMap<string, readonly string[]>;
  readonly fingerprints?: Readonly<Record<string, string>>;
  readonly sourceMode?: "ir_v2" | "legacy_regex";
}

export interface BuildMarkNotesResult {
  readonly placed: MarkEntry[];
  readonly missing: MarkEntry[];
  readonly warnings: string[];
  readonly pageNames: string[];
  readonly stray: string[];
  readonly todoExtras: TodoExtra[];
}

export function buildMarkNotes(design: MarkDesignData, options: BuildMarkNotesOptions = {}): BuildMarkNotesResult {
  const sourceMode = options.sourceMode ?? "legacy_regex";
  const missing: MarkEntry[] = [];
  const warnings: string[] = [];
  const todoExtras: TodoExtra[] = [];
  const merged = new Map<string, MarkEntry>();

  for (const table of design.tables) {
    const colMap = table.kind === "field" ? FIELD_COLUMNS : OP_COLUMNS;
    for (const row of table.rows) {
      const label = (row["字段名称"] ?? row["操作"] ?? "").trim();
      if (!label) continue;
      const anchor = tableRowAnchor(table, row);
      const key = `${table.page}\0${table.block}\0${label}\0${anchor}`;
      let entry = merged.get(key);
      if (!entry) {
        entry = createMarkEntry({ id: 0, label, anchor, page: table.page, raw_block: table.block, source: `L${table.line} ${table.block}` });
        merged.set(key, entry);
      }
      for (const [col, cat] of Object.entries(colMap)) {
        const val = row[col];
        if (val === undefined) continue;
        if (col === "展示条件" && DISPLAY_CONDITION_NOISE.test(val.trim())) continue;
        addEntryItem(entry, cat, val);
      }
    }
  }

  const opPages = new Map<string, Set<string>>();
  for (const table of design.tables) {
    if (table.kind !== "op") continue;
    for (const row of table.rows) {
      const op = (row["操作"] ?? "").trim();
      if (!op) continue;
      let set = opPages.get(op);
      if (!set) { set = new Set(); opPages.set(op, set); }
      set.add(table.page);
    }
  }
  const opOwner = new Map<string, string>();
  for (const [op, pages] of opPages) {
    if (pages.size === 1) {
      const only = [...pages][0];
      if (only !== undefined) opOwner.set(op, only);
    }
  }

  const byTarget = new Map<string, MarkEntry>();
  for (const entry of merged.values()) {
    const tk = `${entry.page}\0${entry.label}\0${entry.anchor}`;
    if (!byTarget.has(tk)) byTarget.set(tk, entry);
  }
  const entryFor = (page: string, label: string, anchor: "action", source: string): MarkEntry => {
    const tk = `${page}\0${label}\0${anchor}`;
    let found = byTarget.get(tk);
    if (!found) {
      found = createMarkEntry({ id: 0, label, anchor, page, source });
      merged.set(`${page}\0\0${label}\0${anchor}`, found);
      byTarget.set(tk, found);
    }
    return found;
  };
  applyExportTemplates(design, entryFor, warnings, todoExtras);

  const pageNameSet = new Set<string>();
  for (const t of design.tables) if (t.page) pageNameSet.add(t.page);
  for (const p of Object.keys(design.display)) if (p) pageNameSet.add(p);
  if (options.pagePermLines) for (const p of options.pagePermLines.keys()) if (p) pageNameSet.add(p);
  const pageNames = [...pageNameSet];

  const pageWords = new Map<string, Set<string>>();
  for (const table of design.tables) {
    let bucket = pageWords.get(table.page);
    if (!bucket) { bucket = new Set(); pageWords.set(table.page, bucket); }
    bucket.add(table.block);
    for (const row of table.rows) {
      const lbl = (row["字段名称"] ?? row["操作"] ?? "").trim();
      if (lbl) bucket.add(lbl);
    }
  }
  const pageEntries = new Map<string, MarkEntry>();
  for (const name of pageNames) {
    pageEntries.set(name, createMarkEntry({ id: 0, label: name, anchor: ANCHOR_PAGE, page: name, source: "页面规则" }));
  }
  for (const [name, clauses] of Object.entries(design.display)) {
    const pe = pageEntries.get(name);
    if (pe) for (const clause of clauses) addEntryItem(pe, classifyRuleLine(clause), clause);
  }
  applyDesignRules(design, pageNames, pageWords, opOwner, pageEntries, byTarget, merged, warnings);
  if (options.pagePermLines) {
    for (const [pname, plines] of options.pagePermLines) {
      let pe = pageEntries.get(pname);
      if (!pe) {
        pe = createMarkEntry({ id: 0, label: pname, anchor: ANCHOR_PAGE, page: pname, source: "页面规则" });
        pageEntries.set(pname, pe);
      }
      for (const pl of plines) if (!pe.cats["权限"].includes(pl)) pe.cats["权限"].push(pl);
    }
  }

  const noFieldAnchor = options.pagesWithoutFieldAnchor ?? new Set<string>();
  const surviving: MarkEntry[] = [];
  for (const entry of merged.values()) {
    if (entryIsEmpty(entry)) {
      if (entryOnlyGeneric(entry)) continue;
      if (entry.anchor !== ANCHOR_FIELD || !noFieldAnchor.has(entry.page)) {
        warnings.push(`${entry.page} / ${entry.label}：只有画面可见描述，抽取后无内容（${entry.source}）`);
        continue;
      }
      missing.push(entry);
      continue;
    }
    if (!entry.page || (entry.anchor === ANCHOR_FIELD && noFieldAnchor.has(entry.page))) {
      missing.push(entry);
      continue;
    }
    surviving.push(entry);
  }

  const collisionGroups = new Map<string, MarkEntry[]>();
  for (const entry of surviving) {
    const ck = `${entry.page}\0${entry.label}\0${entry.anchor}`;
    let group = collisionGroups.get(ck);
    if (!group) { group = []; collisionGroups.set(ck, group); }
    group.push(entry);
  }
  for (const group of collisionGroups.values()) {
    const distinctBlocks = new Set(group.map((e) => e.raw_block).filter(Boolean));
    if (group.length > 1 && distinctBlocks.size > 1) {
      for (const e of group) if (e.raw_block) e.block = e.raw_block;
    }
  }

  const orderedEntries: MarkEntry[] = [];
  for (const name of pageNames) {
    const pe = pageEntries.get(name);
    if (pe && !entryIsEmpty(pe)) orderedEntries.push(pe);
    for (const entry of surviving) if (entry.page === name) orderedEntries.push(entry);
  }
  if (sourceMode === "ir_v2" && options.entryRefs && options.fingerprints) {
    for (const e of orderedEntries) {
      const refs = options.entryRefs.get(`${e.page}\0${e.label}\0${e.anchor}`);
      if (refs && refs.length > 0) {
        e.bound_refs = [...new Set(refs)].sort();
        e.bound_hash = computeRefsHash(e.bound_refs, options.fingerprints).hash;
      }
    }
  }

  const mergeRes = mergeExistingIds(orderedEntries, options.existingNotes ?? [], Boolean(options.overwriteReset), sourceMode, options.reservedIds);
  warnings.push(...mergeRes.warnings);
  todoExtras.push(...mergeRes.extras);
  const stray = (options.legacyMarks ?? []).map(([where, attr]) => `${where}：源码仍残留旧属性 ${attr}，旁挂模式下应移除`);
  return { placed: mergeRes.entries, missing, warnings, pageNames, stray, todoExtras };
}

function findModuleDesignFiles(designDir: string): string[] {
  if (!isDirPath(designDir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(designDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const abs = join(designDir, entry.name);
    if (entry.isDirectory()) out.push(...findModuleDesignFiles(abs));
    else if (entry.isFile() && entry.name.endsWith(".md") && abs.includes("模块设计")) out.push(abs);
  }
  return out;
}

export interface RunMarkNotesOptions {
  readonly projectRoot: string;
  readonly designFile?: string | null;
  readonly module?: string | null;
  readonly legacyRegex?: boolean;
  readonly write?: boolean;
  readonly check?: boolean;
  readonly overwriteReset?: boolean;
  readonly reportPath?: string | null;
}

export interface RunMarkNotesOutcome {
  readonly exitCode: 0 | 1 | 2;
  readonly error?: string;
  readonly summaryText: string;
  readonly report: Readonly<Record<string, unknown>>;
  readonly wroteNotes: boolean;
  readonly wroteTodo: boolean;
  readonly shouldDeleteTodo?: boolean;
}

function failOutcome(error: string): RunMarkNotesOutcome {
  return { exitCode: 2, error, summaryText: "", report: {}, wroteNotes: false, wroteTodo: false };
}

export function runPrototypeMarkNotes(options: RunMarkNotesOptions): RunMarkNotesOutcome {
  if (options.check && (options.write || (options.reportPath !== undefined && options.reportPath !== null))) {
    return failOutcome("--check 严格只读，与 --write、--report 互斥，不可同时传入");
  }
  const modName = options.module?.trim() || null;
  if (options.module !== undefined && options.module !== null && !modName) {
    return failOutcome("--module 不能为空白");
  }
  const root = resolve(options.projectRoot);
  const manifestPath = join(root, MANIFEST_RELATIVE_POSIX);
  if (modName && (options.designFile || options.legacyRegex || !isFilePath(manifestPath))) {
    return failOutcome("--module 仅支持 IR v2 模式（需存在 output/design/设计集清单.json，且禁止传 --legacy-regex / --design）");
  }

  let sourceMode: "ir_v2" | "legacy_regex" = "legacy_regex";
  let designPath = "";
  let design: MarkDesignData | null = null;
  let fingerprints: Record<string, string> | undefined;
  let entryRefs: Map<string, string[]> | undefined;
  let pagePermLines: Map<string, string[]> | undefined;
  let matchCtx: ModuleMatchContext | null = null;

  if (!options.designFile && !options.legacyRegex && isFilePath(manifestPath)) {
    const irRes = extractDesignFromIrV2(root, modName);
    if (irRes.error) return failOutcome(irRes.error);
    if (irRes.design) {
      sourceMode = "ir_v2";
      designPath = manifestPath;
      design = irRes.design;
      fingerprints = irRes.fpBundle.fingerprints;
      entryRefs = irRes.entryRefs;
      pagePermLines = irRes.pagePermLines;
      if (modName) {
        matchCtx = createModuleMatchContext(root, modName, irRes.allowedPageNames, irRes.targetModuleKeys, irRes.pageToFileId);
      }
    }
  }
  if (modName && (sourceMode !== "ir_v2" || !matchCtx)) {
    return failOutcome("--module 仅支持 IR v2 模式，无法安全切分非 IR v2 批注");
  }

  if (!design) {
    if (options.designFile) designPath = resolve(options.designFile);
    else {
      const first = findModuleDesignFiles(join(root, "output", "design"))[0];
      if (!first) return failOutcome("找不到 output/design 下的模块设计");
      designPath = first;
    }
    const readRes = readUtf8Safe(designPath);
    if (!readRes.ok) return failOutcome(`读取设计文件失败：${readRes.message}`);
    design = parseDesignForMark(readRes.data);
  }

  const protoSrc = join(root, "output", "prototype", "src");
  const notesOut = join(root, "output", "prototype", "mark", "notes.md");
  const todoOut = join(root, "output", "prototype", "notes.todo.md");
  const { pageFiles, legacyMarks } = scanSourceMarks(protoSrc);
  const pagesWithoutFieldAnchor = new Set<string>();
  const scopedPageFiles = new Map<string, string>();
  for (const [page, source] of pageFiles) {
    if (matchCtx && !pageBelongsToTargetModule(page, matchCtx)) continue;
    scopedPageFiles.set(page, source);
    if (!pageHasFieldAnchor(protoSrc, source)) pagesWithoutFieldAnchor.add(page);
  }

  let existingNotesRaw = "";
  if (isFilePath(notesOut)) {
    const existingRaw = readUtf8Safe(notesOut);
    if (!existingRaw.ok) return failOutcome(`读取既有 notes.md 失败：${existingRaw.message}`);
    existingNotesRaw = existingRaw.data;
  }
  const partition = matchCtx ? partitionNotesByModule(existingNotesRaw, matchCtx) : null;
  const existingNotes = partition ? partition.targetExistingNotes : parseNotesTextEntries(existingNotesRaw);
  const preservedOther = partition ? partition.otherEntryCount : 0;

  const built = buildMarkNotes(design, {
    existingNotes,
    reservedIds: partition?.reservedIds,
    overwriteReset: options.overwriteReset,
    legacyMarks,
    pagesWithoutFieldAnchor,
    pagePermLines: sourceMode === "ir_v2" ? pagePermLines : undefined,
    entryRefs: sourceMode === "ir_v2" ? entryRefs : undefined,
    fingerprints: sourceMode === "ir_v2" ? fingerprints : undefined,
    sourceMode,
  });

  const targetRenderedMd = renderNotesMarkdown(built.placed, sourceMode);
  const finalNotesMd = partition ? mergePartitionedNotes(partition.headerComment, targetRenderedMd, partition.sections) : targetRenderedMd;
  const targetPlaced = built.placed.length;
  const totalPlaced = targetPlaced + preservedOther;
  const cells = built.placed.reduce((sum, e) => sum + MARK_CATEGORIES.reduce((s, c) => s + e.cats[c].length, 0), 0);

  const lines: string[] = [
    `设计：${designPath}（模式：${sourceMode}${modName ? `，模块：${modName}` : ""}）`,
    `表格 ${design.tables.length} 张 / 规则 ${design.rules.length} 条 / 页面 ${built.pageNames.length} 个`,
    `展示行为 ${Object.keys(design.display).length} 页 / 导出模板 ${Object.keys(design.templates).length} 个（通用规则 ${design.export_common.length} 条）`,
    matchCtx
      ? `落位条目 ${totalPlaced} 条（目标模块 ${targetPlaced} 条 / 原样保留 ${preservedOther} 条）/ 内容 ${cells} 行`
      : `落位条目 ${totalPlaced} 条 / 内容 ${cells} 行`,
  ];
  for (const cat of MARK_CATEGORIES) lines.push(`  ${cat}: ${built.placed.reduce((s, e) => s + e.cats[cat].length, 0)}`);
  if (built.missing.length > 0) {
    lines.push("", `无法自动归属 ${built.missing.length} 条（写入 notes.todo.md）：`);
    for (const e of [...built.missing].sort((a, b) => a.page.localeCompare(b.page) || a.label.localeCompare(b.label))) {
      lines.push(`  - ${e.page} / ${e.label}（${e.anchor}，${e.source}）`);
    }
  }
  if (built.warnings.length > 0) {
    lines.push("", `需人工确认 ${built.warnings.length} 处：`);
    for (const w of built.warnings) lines.push(`  - ${w}`);
  }
  if (built.stray.length > 0) {
    lines.push("", `检测到旧源码标记 ${built.stray.length} 处（建议清理）：`);
    for (const s of [...built.stray].sort()) lines.push(`  - ${s}`);
  }

  const diff = options.check
    ? computeMarkCheckDiff(partition ? partition.targetRawText : existingNotesRaw, targetRenderedMd)
    : undefined;
  if (diff) {
    lines.push(
      "",
      `[CHECK${modName ? `:${modName}` : ""}] has_changes=${diff.has_changes} | added=${diff.added} updated=${diff.updated} unchanged=${diff.unchanged} removed=${diff.removed} id_changed=${diff.id_changed}`,
    );
  }

  const report = {
    source_mode: sourceMode,
    design: designPath,
    ...(modName ? { module: modName } : {}),
    tables: design.tables.length,
    rules: design.rules.length,
    placed: totalPlaced,
    target_placed: targetPlaced,
    preserved_other: preservedOther,
    content_lines: cells,
    missing: built.missing.map((e) => ({ page: e.page, label: e.label, anchor: e.anchor, source: e.source })),
    warnings: built.warnings,
    ...(diff ? { diff } : {}),
  };

  let existingTodoText = "";
  if ((options.write || options.check) && isFilePath(todoOut)) {
    const existingTodoRead = readUtf8Safe(todoOut);
    if (!existingTodoRead.ok) return failOutcome(`读取既有 notes.todo.md 失败：${existingTodoRead.message}`);
    existingTodoText = existingTodoRead.data;
  }

  if (options.check) {
    return { exitCode: diff?.has_changes ? 1 : 0, summaryText: `${lines.join("\n")}\n`, report, wroteNotes: false, wroteTodo: false, shouldDeleteTodo: false };
  }
  if (options.reportPath) writeUtf8(resolve(options.reportPath), `${JSON.stringify(report, null, 2)}\n`);

  let wroteNotes = false;
  let wroteTodo = false;
  let shouldDeleteTodo = false;
  if (options.write) {
    writeUtf8(notesOut, finalNotesMd);
    wroteNotes = true;
    const rawTodoBody = renderTodoMarkdown(built.missing, matchCtx ? scopedPageFiles : pageFiles, root, built.todoExtras);
    const finalTodo = matchCtx ? mergeTodoByModule(existingTodoText, rawTodoBody, matchCtx) : rawTodoBody;
    if (finalTodo.trim()) {
      writeUtf8(todoOut, finalTodo);
      wroteTodo = true;
    } else {
      shouldDeleteTodo = true;
    }
    lines.push("", `已写入 ${notesOut}`);
    if (options.overwriteReset) {
      lines.push(
        matchCtx
          ? `已按 --module + --overwrite-reset 仅重建目标模块分区，其余模块与共享页共 ${preservedOther} 条批注已原样保留`
          : "已按 --overwrite-reset 全量重建：旧 notes.md 的人工修订未保留",
      );
    }
    if (wroteTodo) lines.push(`已写入 ${todoOut}`);
  }
  return { exitCode: 0, summaryText: `${lines.join("\n")}\n`, report, wroteNotes, wroteTodo, shouldDeleteTodo };
}
