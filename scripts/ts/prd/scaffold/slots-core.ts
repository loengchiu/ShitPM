/**
 * prd-scaffold 三层槽位文件读写、只读块完整性校验与可选字段口径补充槽位辅助。
 */

import { existsSync } from "node:fs";
import { relative } from "node:path";
import { closureIds } from "../../design/index.ts";
import type { Result } from "../../ir/ir-v2.ts";
import {
  isFilePath,
  isPlainRecord,
  readUtf8Safe,
  resolveWithinRoot,
  sha256Text,
  splitLines,
  toPosixPath,
  validatePathSegment,
  type PathErrorCode,
} from "../../lib/index.ts";
import { roleRows } from "./render-core.ts";
import {
  DOC_META_SLOT_FILE,
  FIELD_NOTES_SLOT,
  REQUIRED_MARKER,
  SLOT_BLOCK_RE,
  escapeRegExp,
  fieldNotesHumanLines,
  isOptionalSlotKey,
  makeScaffoldError,
  slotPlaceholder,
  type ScaffoldContext,
  type ScaffoldIssue,
  type ScaffoldWarning,
} from "./types-core.ts";

export function pageSlotKeys(pageKey: string): string[] {
  const keys = [
    `page:${pageKey}:business-flow`,
    `page:${pageKey}:operations`,
    `page:${pageKey}:boundary`,
    `page:${pageKey}:${FIELD_NOTES_SLOT}`,
  ];
  for (const scenario of ["normal", "boundary", "isolation"] as const) {
    for (const part of ["input", "expected", "precision"] as const) {
      keys.push(`page:${pageKey}:acceptance:${scenario}:${part}`);
    }
  }
  return keys;
}

export function moduleSlotKeys(
  context: ScaffoldContext,
  moduleEntry: Readonly<Record<string, unknown>>,
): string[] {
  const modId = String(moduleEntry["id"] ?? "");
  const keys = [`module:${modId}:business-flow`];
  const roles = roleRows(context, moduleEntry);
  for (let i = 0; i < roles.length; i += 1) {
    keys.push(`module:${modId}:role:${i + 1}:data_scope`);
    keys.push(`module:${modId}:role:${i + 1}:isolation`);
  }
  return keys;
}

export function renderSlotFile(
  title: string,
  meta: string,
  entries: readonly (readonly [string, string])[],
): string {
  const lines = [`# ${title}`, "", `<!-- ${meta} -->`, ""];
  for (const [key, value] of entries) {
    lines.push(`## ${key}`, "", `<!-- slot:begin key=${key} -->`, value, `<!-- slot:end key=${key} -->`, "");
  }
  return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}

/** 严格读取槽位文件：仅不存在时返回 `{ ok: true, data: null }`；不可读或非 UTF-8 均返回错误。 */
export function parseSlotFile(
  filePath: string,
): Result<Record<string, string> | null, "io_error" | "invalid_utf8"> {
  if (!existsSync(filePath)) return { ok: true, data: null };
  if (!isFilePath(filePath)) {
    return { ok: false, code: "io_error", message: `槽位路径不是普通文件：${filePath}` };
  }
  const readRes = readUtf8Safe(filePath);
  if (!readRes.ok) return readRes;
  const out: Record<string, string> = {};
  const rx = new RegExp(SLOT_BLOCK_RE.source, "gs");
  let m: RegExpExecArray | null;
  while ((m = rx.exec(readRes.data)) !== null) {
    if (m[1] !== undefined && m[2] !== undefined) {
      out[m[1]] = m[2].trim();
    }
  }
  return { ok: true, data: out };
}

export function slotValueOrPlaceholder(
  existing: Readonly<Record<string, string>> | null,
  key: string,
): string {
  if (existing && key in existing) {
    const val = (existing[key] ?? "").trim();
    if (val && !val.includes(REQUIRED_MARKER)) return val;
  }
  return slotPlaceholder(key);
}

export function moduleDesignFingerprint(
  context: ScaffoldContext,
  moduleEntry: Readonly<Record<string, unknown>>,
): string {
  const modId = String(moduleEntry["id"] ?? "");
  const res = closureIds({ files: context.rawFiles }, [modId]);
  const ordered = res.ok ? res.data.ordered : [modId];
  const parts = ordered.map((fid) => `${fid}:${context.designFileSha256[fid] ?? ""}`);
  return sha256Text(parts.join(""));
}

export function slotDirPath(
  root: string,
  moduleId: string,
  slotsRel: string,
): Result<string, PathErrorCode> {
  const segRes = validatePathSegment(moduleId, "module_id");
  if (!segRes.ok) return segRes;
  const dirRes = resolveWithinRoot(root, `${slotsRel}/${segRes.data}`, { allowRoot: false });
  if (!dirRes.ok) return dirRes;
  return { ok: true, data: dirRes.data.absolute };
}

export function safeSlotFilePath(
  root: string,
  slotDir: string,
  fileName: string,
  label = "slot_file",
): Result<string, PathErrorCode> {
  const segRes = validatePathSegment(fileName, label);
  if (!segRes.ok) return segRes;
  const relDir = toPosixPath(relative(root, slotDir));
  const resolved = resolveWithinRoot(root, `${relDir}/${segRes.data}`, { allowRoot: false });
  if (!resolved.ok) return resolved;
  return { ok: true, data: resolved.data.absolute };
}

export function slotDocFilePath(root: string, slotsRel: string): Result<string, PathErrorCode> {
  const docRes = resolveWithinRoot(root, `${slotsRel}/${DOC_META_SLOT_FILE}`, { allowRoot: false });
  if (!docRes.ok) return docRes;
  return { ok: true, data: docRes.data.absolute };
}

export function verifyReadonlyBlocks(
  prdContent: string,
  recorded: Readonly<Record<string, unknown>>,
): ScaffoldIssue[] {
  const errors: ScaffoldIssue[] = [];
  const blocks = new Map<string, string>();
  const rx =
    /<!-- scaffold:begin id=([A-Za-z0-9:_-]+) hash=[0-9a-f]{12} -->\n([\s\S]*?)\n<!-- scaffold:end id=\1 -->/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(prdContent)) !== null) {
    if (m[1] !== undefined && m[2] !== undefined) {
      blocks.set(m[1], m[2]);
    }
  }
  for (const [blockId, info] of Object.entries(recorded)) {
    const expected = isPlainRecord(info) ? String(info["sha256"] ?? "") : "";
    const body = blocks.get(blockId);
    if (body === undefined) {
      errors.push(makeScaffoldError("readonly_block_missing", `PRD 缺少只读块：${blockId}`, { block_id: blockId }));
    } else if (sha256Text(body) !== expected) {
      errors.push(makeScaffoldError("readonly_block_tampered", `只读块内容被修改：${blockId}`, { block_id: blockId }));
    }
  }
  return errors;
}

export function slotFileUnfilled(
  filePath: string,
  keys: readonly string[],
  declared: Readonly<Record<string, string>> | null,
  options: { readonly allowPlaceholder?: boolean; readonly optionalKeys?: ReadonlySet<string> } = {},
): ScaffoldIssue[] {
  if (declared === null) {
    return [makeScaffoldError("slot_file_missing", `槽位文件不存在：${filePath}`)];
  }
  const errors: ScaffoldIssue[] = [];
  for (const key of keys) {
    if (options.optionalKeys?.has(key)) continue;
    const value = declared[key];
    if (value === undefined) {
      errors.push(makeScaffoldError("slot_missing", `槽位缺少 key：${key}`, { key }));
    } else if (!options.allowPlaceholder && value.includes(REQUIRED_MARKER)) {
      errors.push(makeScaffoldError("slot_required_remaining", `槽位仍为占位：${key}`, { key }));
    } else if (!options.allowPlaceholder && !value.trim()) {
      errors.push(makeScaffoldError("slot_required_remaining", `槽位为空：${key}`, { key }));
    }
  }
  return errors;
}

export function fieldNotesBlock(
  content: string,
  key: string,
): { readonly start: number; readonly stop: number; readonly body: string[] } | null {
  const begin = `<!-- scaffold:optional:begin key=${key} -->`;
  const end = `<!-- scaffold:optional:end key=${key} -->`;
  const lines = splitLines(content);
  for (let i = 0; i < lines.length; i += 1) {
    if ((lines[i] ?? "").trim() !== begin) continue;
    for (let stop = i + 1; stop < lines.length; stop += 1) {
      if ((lines[stop] ?? "").trim() === end) {
        return { start: i, stop, body: lines.slice(i + 1, stop) };
      }
    }
    return null;
  }
  return null;
}

export function fieldNotesConflict(
  content: string,
  key: string,
  value: string,
): "missing" | "empty" | "same" | "conflict" {
  const block = fieldNotesBlock(content, key);
  if (!block) return "missing";
  const human = fieldNotesHumanLines(block.body).map((ln) => ln.trim());
  const incoming = fieldNotesHumanLines(splitLines(value)).map((ln) => ln.trim());
  if (human.length === 0) return "empty";
  if (human.length === incoming.length && human.every((v, i) => v === incoming[i])) {
    return "same";
  }
  return "conflict";
}

export function fieldNotesBody(value: string): string {
  const text = value.trim().replace(/^#####[ \t]+字段口径补充[ \t]*\n+/m, "");
  return `##### 字段口径补充\n\n${text}`;
}

export function replaceFieldNotesBody(content: string, key: string, body: string): string {
  const begin = `<!-- scaffold:optional:begin key=${key} -->`;
  const end = `<!-- scaffold:optional:end key=${key} -->`;
  const pattern = new RegExp(`${escapeRegExp(begin)}\\n[\\s\\S]*?\\n${escapeRegExp(end)}`);
  return content.replace(pattern, () => `${begin}\n${body}\n${end}`);
}

export function insertFieldNotesBlock(content: string, key: string, body: string): string {
  const parts = key.split(":", 3);
  if (parts.length !== 3 || !parts[1]) return content;
  const pageKey = parts[1];
  const headerMarker = `<!-- scaffold:begin id=page:${pageKey}:header`;
  const sectionStart = content.indexOf(headerMarker);
  if (sectionStart < 0) return content;
  const nextPage = content.indexOf("\n#### ", sectionStart + 1);
  const sectionEnd = nextPage >= 0 ? nextPage : content.length;
  let insertAt = sectionEnd;
  for (const heading of ["\n##### 页面状态", "\n##### 验收场景"]) {
    const pos = content.indexOf(heading, sectionStart);
    if (pos >= 0 && pos < sectionEnd) {
      insertAt = pos + 1;
      break;
    }
  }
  const block = `<!-- scaffold:optional:begin key=${key} -->\n${body}\n<!-- scaffold:optional:end key=${key} -->\n\n`;
  return content.slice(0, insertAt) + block + content.slice(insertAt);
}

export function optionalSlotPending(
  root: string,
  slotDir: string,
  pageKeys: Readonly<Record<string, readonly string[]>>,
  prdContent: string,
): Result<boolean, PathErrorCode | "io_error" | "invalid_utf8"> {
  for (const [pageKey, keys] of Object.entries(pageKeys)) {
    const fileRes = safeSlotFilePath(root, slotDir, `${pageKey}.md`, "page_key");
    if (!fileRes.ok) return fileRes;
    const pageSlotsRes = parseSlotFile(fileRes.data);
    if (!pageSlotsRes.ok) return pageSlotsRes;
    const pageSlots = pageSlotsRes.data;
    if (!pageSlots) continue;
    for (const key of keys) {
      if (!isOptionalSlotKey(key)) continue;
      const value = pageSlots[key] ?? "";
      if (!value.trim() || value.includes(REQUIRED_MARKER)) continue;
      if (fieldNotesConflict(prdContent, key, value) !== "same") {
        return { ok: true, data: true };
      }
    }
  }
  return { ok: true, data: false };
}

export function cleanEmptyOptionalBlocks(
  rawContent: string,
  values: Readonly<Record<string, string>>,
  optionalKeys: ReadonlySet<string>,
  warnings: ScaffoldWarning[],
): string {
  let content = rawContent;
  for (const key of [...optionalKeys].sort()) {
    const value = values[key] ?? "";
    if (value.trim() && !value.includes(REQUIRED_MARKER)) continue;
    const block = fieldNotesBlock(content, key);
    if (!block) continue;
    if (fieldNotesHumanLines(block.body).length > 0) {
      warnings.push({
        code: "optional_slot_human_content_preserved",
        key,
        message: "槽位留空但块内有人工正文，整段保留",
      });
      continue;
    }
    const lines = splitLines(content);
    lines.splice(block.start, block.stop - block.start + 1);
    content = `${lines.join("\n").replace(/\n+$/, "")}\n`;
  }
  return content;
}
