/**
 * prd-scaffold 已有 PRD 合并、遗留字段口径补充包裹与过期只读块清理核心。
 */

import { basename, extname } from "node:path";
import {
  hasConflictingPageCodePrefix,
  isPlainRecord,
  modulePrdAliases,
  normalizePageMatchKey,
  pageMatchKey,
  splitLines,
  titleMatchesAliases,
} from "../../lib/index.ts";
import {
  BEGIN_RE,
  FIELD_NOTES_SLOT,
  escapeRegExp,
  fieldNotesHumanLines,
  makeScaffoldError,
  moduleName,
  pageCollisionKeys,
  pageDisplayName,
  renderBlock,
  sha25612,
  type ScaffoldContext,
  type ScaffoldIssue,
  type ScaffoldWarning,
} from "./types-core.ts";
import { moduleSection, pageSection } from "./render-sections-core.ts";

export function headingTitle(raw: string): string {
  return raw.replace(/^\d+(?:\.\d+)*\s+/, "").trim();
}

export function findHeading(
  lines: readonly string[],
  predicate: (hashes: string, title: string) => boolean,
): number | null {
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^(#{3,4})\s+(.+?)\s*$/.exec(lines[i] ?? "");
    if (m && m[1] && m[2] && predicate(m[1], m[2])) return i;
  }
  return null;
}

export function insertBeforeHeading(
  lines: readonly string[],
  start: number,
  level: number,
  content: string,
): string {
  for (let i = start + 1; i < lines.length; i += 1) {
    const m = /^(#{1,6})\s+/.exec(lines[i] ?? "");
    if (m && m[1] && m[1].length <= level) {
      return [...lines.slice(0, i), ...splitLines(content), "", ...lines.slice(i)].join("\n");
    }
  }
  return `${[...lines, "", ...splitLines(content)].join("\n")}\n`;
}

export function extractDocDate(content: string, fallback: string): string {
  const m = /\|\s*v?\d+(?:\.\d+)*\s*\|\s*(\d{4}-\d{2}-\d{2})\s*\|/.exec(content);
  return m && m[1] ? m[1] : fallback;
}

export function findModuleEnd(lines: readonly string[], moduleHeading: number): number {
  for (let i = moduleHeading + 1; i < lines.length; i += 1) {
    if (/^(#{1,3})\s+/.test(lines[i] ?? "")) return i;
  }
  return lines.length;
}

function hasBlockBegin(content: string, blockId: string): boolean {
  const re = new RegExp(BEGIN_RE.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    if (m[1] === blockId) return true;
  }
  return false;
}

function resolveModuleIdForHeading(
  context: ScaffoldContext,
  moduleHeading: string | null,
): string | null {
  if (!moduleHeading) return null;
  const modTitle = headingTitle(moduleHeading.replace(/^###\s+/, "").trim());
  if (!modTitle) return null;
  const candidates = context.allModules.length > 0 ? context.allModules : context.modules;
  const hits: string[] = [];
  const seenIds = new Set<string>();
  for (const entry of candidates) {
    const modId = String(entry["id"] ?? "");
    if (!modId || seenIds.has(modId)) continue;
    const modKey = typeof entry["module"] === "string" ? entry["module"].trim() : "";
    const aliases = new Set<string>([moduleName(entry), modKey, modId]);
    const relPath = typeof entry["path"] === "string" ? entry["path"].trim() : "";
    if (relPath) {
      const stem = basename(relPath, extname(relPath));
      aliases.add(stem);
      const t1 = stem.replace(/(?:模块设计|模块|设计|管理)$/, "").trim();
      const t2 = stem.replace(/(?:模块设计|模块|设计)$/, "").trim();
      if (t1) aliases.add(t1);
      if (t2) aliases.add(t2);
    }
    if (context.root && modKey) {
      const aliasInfo = modulePrdAliases(context.root, modKey);
      for (const a of aliasInfo.targetAliases) aliases.add(a);
    }
    const cleanAliases = [...aliases].filter(Boolean);
    const normTitle = modTitle.replace(/(?:模块设计|模块|设计|管理)$/, "").trim();
    const matched =
      cleanAliases.includes(modTitle) ||
      (normTitle.length > 0 &&
        cleanAliases.some(
          (a) =>
            normTitle === a.replace(/(?:模块设计|模块|设计|管理)$/, "").trim() ||
            titleMatchesAliases(modTitle, new Set([a])),
        ));
    if (matched) {
      hits.push(modId);
      seenIds.add(modId);
    }
  }
  return hits.length === 1 ? (hits[0] ?? null) : null;
}

function fieldNotesKey(
  context: ScaffoldContext,
  pageHeading: string,
  moduleHeading: string | null,
): string | null {
  const title = headingTitle(pageHeading.replace(/^####\s+/, "").trim());
  const colliding = pageCollisionKeys(context);
  const modId = resolveModuleIdForHeading(context, moduleHeading);
  const pages = context.pages.filter(
    (p) => modId === null || String(p["source_file_id"] ?? "") === modId,
  );
  const matchedKeys: string[] = [];
  for (const page of pages) {
    const name = typeof page["name"] === "string" ? page["name"] : "";
    const pid = String(page["source_file_id"] ?? "");
    if (!name) continue;
    const expectedKey = pageMatchKey(name, pid, colliding);
    const candKey = pageMatchKey(title, pid, colliding);
    if (
      name === title ||
      (!hasConflictingPageCodePrefix(title, name) && expectedKey && candKey === expectedKey)
    ) {
      const proj = context.projections.get(String(page["id"] ?? ""));
      if (proj?.page_key) {
        matchedKeys.push(`page:${proj.page_key}:${FIELD_NOTES_SLOT}`);
      }
    }
  }
  return matchedKeys.length === 1 ? (matchedKeys[0] ?? null) : null;
}

function lastMatchText(text: string, re: RegExp): string {
  const rx = new RegExp(re.source, re.flags);
  let last = "";
  let m: RegExpExecArray | null;
  while ((m = rx.exec(text)) !== null) {
    last = m[0];
  }
  return last;
}

function lastModuleHeading(prefix: string): string | null {
  const rx = /^(#{1,3})[ \t]+.+$/gm;
  let last: string | null = null;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(prefix)) !== null) {
    last = m[1] === "###" ? m[0] : null;
  }
  return last;
}

export function wrapLegacyFieldNotes(
  rawContent: string,
  context: ScaffoldContext,
  warnings: ScaffoldWarning[],
): { readonly content: string; readonly changed: string[] } {
  let content = rawContent;
  const changed: string[] = [];
  let cursor = 0;
  const processedKeys = new Set<string>();
  const headingRe = /^#####[ \t]+字段口径补充[ \t]*$/gm;

  const pageRx = /^####[ \t]+.+$/gm;
  let pageMatch: RegExpExecArray | null;
  while ((pageMatch = pageRx.exec(content)) !== null) {
    const startAfter = pageMatch.index + pageMatch[0].length;
    const nextHeading = /^#{1,4}[ \t]+/m.exec(content.slice(startAfter));
    const sectionEnd = nextHeading ? startAfter + nextHeading.index : content.length;
    const modHeading = lastModuleHeading(content.slice(0, pageMatch.index));
    const key = fieldNotesKey(context, pageMatch[0], modHeading);
    if (key) {
      const subMatches = content.slice(startAfter, sectionEnd).match(headingRe) ?? [];
      if (subMatches.length >= 2) {
        warnings.push({
          code: "field_notes_duplicate_heading",
          key,
          message: "同一页面存在重复的字段口径补充标题，仅包裹首个",
        });
      }
    }
  }

  while (true) {
    const rx = /^#####[ \t]+字段口径补充[ \t]*$/gm;
    rx.lastIndex = cursor;
    const match = rx.exec(content);
    if (!match) break;
    const headingStart = match.index;
    const headingEnd = match.index + match[0].length;
    const pageHeading = lastMatchText(content.slice(0, headingStart), /^####[ \t]+.+$/gm);
    const modHeading = lastModuleHeading(content.slice(0, headingStart));
    const key = pageHeading ? fieldNotesKey(context, pageHeading, modHeading) : null;
    if (!key || processedKeys.has(key)) {
      cursor = headingEnd;
      continue;
    }
    processedKeys.add(key);
    const begin = `<!-- scaffold:optional:begin key=${key} -->`;
    const end = `<!-- scaffold:optional:end key=${key} -->`;
    if (content.includes(begin)) {
      cursor = headingEnd;
      continue;
    }
    const boundary = /^(?:#{1,5}[ \t]+|<!-- scaffold:)/m.exec(content.slice(headingEnd));
    const stop = boundary ? headingEnd + boundary.index : content.length;
    const body = content.slice(headingEnd, stop);
    if (fieldNotesHumanLines(splitLines(body)).length > 0) {
      warnings.push({
        code: "field_notes_legacy_wrapped",
        key,
        message: "旧 PRD 字段口径补充已加可选标记，人工正文保持原样",
      });
    }
    const block = content.slice(headingStart, stop);
    const trailing = block.endsWith("\n") ? "\n" : "";
    const core = trailing ? block.slice(0, -1) : block;
    const replacement = `${begin}\n${core}\n${end}${trailing}`;
    content = content.slice(0, headingStart) + replacement + content.slice(stop);
    changed.push(`${key}:wrapped`);
    cursor = headingStart + replacement.length;
  }
  return { content, changed };
}

export function mergeExisting(
  context: ScaffoldContext,
  rawContent: string,
  blocks: Readonly<Record<string, string>>,
  warnings: ScaffoldWarning[],
): { readonly content: string; readonly changed: string[] } {
  let content = rawContent;
  const changed: string[] = [];
  for (const [blockId, body] of Object.entries(blocks)) {
    const rendered = renderBlock(blockId, body);
    const pattern = new RegExp(
      `<!-- scaffold:begin id=${escapeRegExp(blockId)} hash=[0-9a-f]{12} -->\\n[\\s\\S]*?\\n<!-- scaffold:end id=${escapeRegExp(blockId)} -->`,
    );
    if (pattern.test(content)) {
      const updated = content.replace(pattern, () => rendered);
      if (updated !== content) {
        changed.push(blockId);
        content = updated;
      }
    } else {
      changed.push(blockId);
    }
  }

  let lines = splitLines(content);
  if (!hasBlockBegin(content, "doc:meta")) {
    const anchor = lines.findIndex((line) => /^##\s+3\.\s+功能需求/.test(line));
    const metaBody = blocks["doc:meta"] ?? "";
    const insertion = `\n${renderBlock("doc:meta", metaBody)}`;
    if (anchor >= 0) {
      lines.splice(anchor + 1, 0, insertion);
    } else {
      lines.push("## 3. 功能需求", insertion);
    }
    content = `${lines.join("\n").replace(/\n+$/, "")}\n`;
    changed.push("doc:meta");
  }

  lines = splitLines(content);
  const colliding = pageCollisionKeys(context);
  for (let modIdx = 0; modIdx < context.modules.length; modIdx += 1) {
    const mod = context.modules[modIdx];
    if (!mod) continue;
    const modId = String(mod["id"] ?? "");
    const modName = moduleName(mod);
    const moduleHeading = findHeading(
      lines,
      (hashes, title) => hashes === "###" && headingTitle(title) === modName,
    );
    if (moduleHeading === null) {
      content = `${content.replace(/\n+$/, "")}\n\n${moduleSection(
        context,
        mod,
        `3.${modIdx + 1}`,
        blocks,
        warnings,
      )}`;
      lines = splitLines(content);
      continue;
    }

    const machines = context.machinesByModule.get(modId) ?? [];
    const statesId = `doc:states:${modId}`;
    const statesBody = blocks[statesId];
    if (statesBody !== undefined && !hasBlockBegin(content, statesId)) {
      let firstPage: number | null = null;
      for (let i = moduleHeading + 1; i < lines.length; i += 1) {
        const m = /^(#{3,4})\s+/.exec(lines[i] ?? "");
        if (m && m[1]?.length === 3) break;
        if (m && m[1]?.length === 4) {
          firstPage = i;
          break;
        }
      }
      const target = firstPage !== null ? firstPage : moduleHeading + 1;
      lines.splice(target, 0, renderBlock(statesId, statesBody), "");
      content = `${lines.join("\n").replace(/\n+$/, "")}\n`;
      lines = splitLines(content);
      changed.push(statesId);
    }

    let moduleEnd = findModuleEnd(lines, moduleHeading);
    const modPages = context.pages.filter((p) => String(p["source_file_id"] ?? "") === modId);
    for (const page of modPages) {
      const proj = context.projections.get(String(page["id"] ?? ""));
      if (!proj) continue;
      const key = proj.page_key;
      const pageName = String(page["name"] ?? key);
      const expectedKey = pageMatchKey(pageName, modId, colliding);
      const rawExpectedKey = normalizePageMatchKey(pageName, false);
      let pageHeading: number | null = null;
      let compatHeading: number | null = null;
      for (let i = moduleHeading + 1; i < moduleEnd; i += 1) {
        const m = /^(####)\s+(.+?)\s*$/.exec(lines[i] ?? "");
        if (!m || !m[2]) continue;
        const candTitle = headingTitle(m[2]);
        const candRawKey = normalizePageMatchKey(candTitle, false);
        if (candTitle === pageName || candRawKey === rawExpectedKey) {
          pageHeading = i;
          break;
        }
        if (
          compatHeading === null &&
          !hasConflictingPageCodePrefix(candTitle, pageName) &&
          expectedKey &&
          pageMatchKey(candTitle, modId, colliding) === expectedKey
        ) {
          compatHeading = i;
        }
      }
      if (pageHeading === null) pageHeading = compatHeading;
      if (pageHeading === null) {
        let pageCount = 0;
        for (let i = moduleHeading + 1; i < moduleEnd; i += 1) {
          const m = /^(#{3,4})\s+/.exec(lines[i] ?? "");
          if (m && m[1] && m[1].length <= 3) break;
          if (/^####\s+\d+(?:\.\d+){2}\s+/.test(lines[i] ?? "")) pageCount += 1;
        }
        const section = pageSection(
          page,
          proj,
          blocks,
          `3.${modIdx + 1}.${pageCount + 1}`,
          pageDisplayName(context, page),
        );
        content = insertBeforeHeading(lines, moduleHeading, 3, section);
        lines = splitLines(content);
        moduleEnd = findModuleEnd(lines, moduleHeading);
        changed.push(`page:${key}:section`);
        continue;
      }

      for (const blockId of [`page:${key}:header`, `page:${key}:fields`, `page:${key}:states`]) {
        const body = blocks[blockId];
        if (body === undefined || hasBlockBegin(content, blockId)) continue;
        let anchor: number | null = null;
        for (let i = pageHeading + 1; i < lines.length; i += 1) {
          const m = /^(#{1,6})\s+/.exec(lines[i] ?? "");
          if (m && m[1] && m[1].length <= 4) break;
          if (blockId.endsWith(":header") && anchor === null) anchor = pageHeading + 1;
          if ((lines[i] ?? "").includes("验收场景") && anchor === null) anchor = i;
        }
        const target = anchor !== null ? anchor : pageHeading + 1;
        lines.splice(target, 0, renderBlock(blockId, body), "");
        content = `${lines.join("\n").replace(/\n+$/, "")}\n`;
        lines = splitLines(content);
        moduleEnd = findModuleEnd(lines, moduleHeading);
        changed.push(blockId);
      }
    }
    void machines;
  }

  const wrapped = wrapLegacyFieldNotes(content, context, warnings);
  changed.push(...wrapped.changed);
  return { content: wrapped.content, changed };
}

export function cleanupStaleBlocks(
  rawContent: string,
  context: ScaffoldContext,
  oldBlocks: Readonly<Record<string, unknown>>,
  blocks: Readonly<Record<string, string>>,
  moduleFilter?: string | null,
): { readonly content: string; readonly changed: string[]; readonly errors: ScaffoldIssue[] } {
  let content = rawContent;
  const changed: string[] = [];
  const errors: ScaffoldIssue[] = [];
  const moduleIds = new Set(context.modules.map((e) => String(e["id"] ?? "")));
  for (const [blockId, info] of Object.entries(oldBlocks)) {
    if (!isPlainRecord(info)) continue;
    if (blockId in blocks) continue;
    const rec = info;
    let modId = "";
    if (blockId.startsWith("page:") && blockId.endsWith(":states")) {
      modId = String(rec["module_id"] ?? "");
    } else if (blockId.startsWith("doc:states:")) {
      modId = blockId.split(":", 3)[2] ?? "";
    } else {
      continue;
    }
    if (moduleFilter && !moduleIds.has(modId)) continue;
    const pattern = new RegExp(
      `<!-- scaffold:begin id=${escapeRegExp(blockId)} hash=([0-9a-f]{12}) -->\\n([\\s\\S]*?)\\n<!-- scaffold:end id=${escapeRegExp(blockId)} -->\\n?`,
    );
    const match = pattern.exec(content);
    if (!match || match[1] === undefined || match[2] === undefined) continue;
    const recorded = String(rec["sha256_12"] ?? "");
    const actual = sha25612(match[2]);
    if (recorded && (match[1] !== recorded || actual !== recorded)) {
      errors.push(makeScaffoldError("readonly_block_tampered", `只读块内容被修改：${blockId}`, { block_id: blockId }));
      continue;
    }
    content = content.replace(pattern, "");
    changed.push(`${blockId}:removed`);
  }
  return { content, changed, errors };
}
