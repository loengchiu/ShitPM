/**
 * 唯一 CommonMark 代码围栏、Markdown 表格、标题编号与页面代称解析器。
 *
 * 一次性修复 shared_md.py 第 2 批公共解析器缺陷：
 * 1. CommonMark 围栏状态机：配对 `` ``` `` / `~~~` / 4+ 反引号、排除行内三反引号、未闭合回退；
 * 2. 表格切分与解析：空行立即结束当前表（防吞双表）、正确处理 `\|` 转义与无尾 `|` 行；
 * 3. `stripHeadingNumber()`：仅剥真正章节序号，不误剥 `3D` / `5G` / `2024` / `2.4GHz`。
 */

import { splitLines } from "./fs-safe.ts";

export interface MarkdownHeading {
  readonly level: number;
  readonly title: string;
  /** 1-based 行号。 */
  readonly line: number;
}

export interface HeadingRange {
  readonly start: number;
  readonly end: number | null;
  readonly level: number;
}

export interface MarkdownTable {
  readonly sectionTitle: string;
  /** 1-based 所属章节标题行号。 */
  readonly sectionLine: number;
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
  /** 1-based 表头行号。 */
  readonly lineOffset: number;
  /** 1-based 表格末尾行号。 */
  readonly endLine: number;
}

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING_RE = /^ {0,3}(#{1,6})\s+(.+?)\s*$/;
const TRAILING_HASH_RE = /\s+#+\s*$/;
const TABLE_SEP_CELL_RE = /^:?-+:?$/;

/**
 * 计算每一行是否位于 fenced code block 内部或围栏行本身（CommonMark 规则）。
 *
 * - 支持 `` ``` ``、`~~~` 及 4+ 反引号/波浪线配对；
 * - 反引号围栏 info string 中若再次出现 `` ` ``（如行内 ```` ```code``` ````），不视为围栏；
 * - 关闭围栏必须与开启围栏字符相同、长度 >= 开启长度，且行尾仅允许空白；
 * - 未闭合围栏在 EOF 回退为 false，避免吞掉文件尾部正文。
 */
export function computeFenceFlags(lines: readonly string[]): boolean[] {
  const flags: boolean[] = new Array<boolean>(lines.length).fill(false);
  let openChar: "`" | "~" | null = null;
  let openLen = 0;
  let openIndex = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (openChar === null) {
      const m = FENCE_OPEN_RE.exec(line);
      if (!m) {
        continue;
      }
      const marker = m[1] ?? "";
      const info = m[2] ?? "";
      const ch = marker.startsWith("~") ? "~" : "`";
      if (ch === "`" && info.includes("`")) {
        continue;
      }
      openChar = ch;
      openLen = marker.length;
      openIndex = i;
      flags[i] = true;
      continue;
    }

    flags[i] = true;
    const closeRe = new RegExp(`^ {0,3}${openChar}{${openLen},}\\s*$`);
    if (closeRe.test(line)) {
      openChar = null;
      openLen = 0;
      openIndex = -1;
    }
  }

  // 未闭合围栏回退保留原文，避免吞掉文件尾部正文
  if (openChar !== null && openIndex >= 0) {
    for (let i = openIndex; i < flags.length; i += 1) {
      flags[i] = false;
    }
  }

  return flags;
}

/** 排除 fenced code block，保留原始行数与行号对齐（未闭合围栏回退保留）。 */
export function stripCodeBlocks(content: string): string {
  const lines = splitLines(content);
  const flags = computeFenceFlags(lines);
  return lines.map((line, idx) => (flags[idx] ? "" : line)).join("\n");
}

function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text.charCodeAt(i) === 92; i -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

/** 判断一行文本中是否包含未转义的 `|`。 */
function hasUnescapedPipe(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 124 && !isEscaped(text, i)) {
      return true;
    }
  }
  return false;
}

/**
 * 切分 Markdown 表格单行。
 *
 * - 正确识别 `\|` 转义（不误拆单元格），并将单元格内 `\|` 还原为 `|`；
 * - 正确处理 `\\|`（偶数量反斜杠视为转义反斜杠 + 真分隔符）；
 * - 兼容有/无尾随 `|` 的 GFM 表格行（绝不丢末列）。
 */
export function splitTableRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith("|")) {
    text = text.slice(1);
  }
  if (text.endsWith("|") && !isEscaped(text, text.length - 1)) {
    text = text.slice(0, -1);
  }

  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charAt(i);
    if (ch === "\\" && i + 1 < text.length && text.charAt(i + 1) === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (ch === "\\") {
      if (i + 1 < text.length && text.charAt(i + 1) === "\\") {
        current += "\\\\";
        i += 1;
        continue;
      }
      current += ch;
      continue;
    }
    if (ch === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

/** 判断切分后的单元格是否为合法 GFM 表格分隔行。 */
export function isTableSeparatorCells(cells: readonly string[]): boolean {
  return cells.length > 0 && cells.every((c) => TABLE_SEP_CELL_RE.test(c.trim()));
}

/** 解析 Markdown 标题列表（1-based 行号），严格跳过围栏代码块。 */
export function parseHeadings(content: string): MarkdownHeading[] {
  const lines = splitLines(content);
  const flags = computeFenceFlags(lines);
  const headings: MarkdownHeading[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    if (flags[i]) {
      continue;
    }
    const line = lines[i] ?? "";
    const match = HEADING_RE.exec(line);
    if (!match) {
      continue;
    }
    const hashes = match[1] ?? "";
    const rawTitle = match[2] ?? "";
    const title = rawTitle.replace(TRAILING_HASH_RE, "").trim();
    if (!title) {
      continue;
    }
    headings.push({
      level: hashes.length,
      title,
      line: i + 1,
    });
  }
  return headings;
}

/** 当前标题的作用域结束行号（1-based，含）。 */
export function headingScopeEnd(
  headings: readonly MarkdownHeading[],
  index: number,
  totalLines: number,
): number {
  const current = headings[index];
  if (!current) {
    return totalLines;
  }
  for (let i = index + 1; i < headings.length; i += 1) {
    const next = headings[i];
    if (next && next.level <= current.level) {
      return next.line - 1;
    }
  }
  return totalLines;
}

/** 解析 Markdown 表格并关联所在章节（修复空行吞双表、`\|` 转义与无尾 `|` 丢列）。 */
export function parseTables(
  content: string,
  headings?: readonly MarkdownHeading[],
): MarkdownTable[] {
  const lines = splitLines(content);
  const flags = computeFenceFlags(lines);
  const resolvedHeadings = headings ?? parseHeadings(content);
  const headingMap = new Map<number, string>();
  for (const h of resolvedHeadings) {
    headingMap.set(h.line, h.title);
  }

  const tables: MarkdownTable[] = [];
  let currentSection = "";
  let currentSectionLine = 1;
  let i = 0;

  while (i < lines.length) {
    const lineNo = i + 1;
    const hTitle = headingMap.get(lineNo);
    if (hTitle !== undefined && !flags[i]) {
      currentSection = hTitle;
      currentSectionLine = lineNo;
    }

    const trimmed = (lines[i] ?? "").trim();
    if (
      !flags[i] &&
      trimmed.startsWith("|") &&
      hasUnescapedPipe(trimmed.slice(1)) &&
      i + 1 < lines.length &&
      !flags[i + 1]
    ) {
      const sepTrimmed = (lines[i + 1] ?? "").trim();
      if (sepTrimmed.startsWith("|")) {
        const headers = splitTableRow(trimmed);
        const sepCells = splitTableRow(sepTrimmed);
        if (headers.length > 0 && sepCells.length === headers.length && isTableSeparatorCells(sepCells)) {
          const rows: string[][] = [];
          let j = i + 2;
          while (j < lines.length) {
            if (flags[j]) {
              break;
            }
            const rowTrimmed = (lines[j] ?? "").trim();
            // 空行必须立即终止当前表，绝不能吞并下一张表
            if (rowTrimmed === "" || !rowTrimmed.startsWith("|")) {
              break;
            }
            rows.push(splitTableRow(rowTrimmed));
            j += 1;
          }
          tables.push({
            sectionTitle: currentSection,
            sectionLine: currentSectionLine,
            headers,
            rows,
            lineOffset: i + 1,
            endLine: j,
          });
          i = j;
          continue;
        }
      }
    }
    i += 1;
  }

  return tables;
}

/** 按行区间截取 Markdown 文本，区间外用空行填充以保持行号不变。 */
export function linesInRanges(content: string, ranges: readonly HeadingRange[]): string {
  const lines = splitLines(content);
  return lines
    .map((line, idx) => {
      const lineNo = idx + 1;
      const inAny = ranges.some(
        (r) => r.start <= lineNo && (r.end === null || lineNo < r.end),
      );
      return inAny ? line : "";
    })
    .join("\n");
}

/** 在标题列表中查找名称匹配的章节行区间。 */
export function findNamedHeadingRanges(
  headings: readonly MarkdownHeading[],
  targetNames: readonly string[],
): HeadingRange[] {
  const ranges: HeadingRange[] = [];
  for (let i = 0; i < headings.length; i += 1) {
    const h = headings[i];
    if (!h) {
      continue;
    }
    const clean = stripHeadingNumber(h.title).trim();
    if (!targetNames.some((name) => clean.includes(name))) {
      continue;
    }
    let end: number | null = null;
    for (let j = i + 1; j < headings.length; j += 1) {
      const nxt = headings[j];
      if (nxt && nxt.level <= h.level) {
        end = nxt.line;
        break;
      }
    }
    ranges.push({ start: h.line, end, level: h.level });
  }
  return ranges;
}

/**
 * 去除 Markdown 标题的章节编号前缀（阿拉伯/中文序号）。
 *
 * 严格保留业务数字前缀：`3D 建模`、`5G 网络`、`2024 年度规划`、`2024年总结`、`2.4GHz 频段`。
 */
export function stripHeadingNumber(title: string): string {
  const original = title.trim();
  if (!original) {
    return "";
  }

  // 按单次匹配剥离首个章节前缀，避免 `5.1.1 24 小时监控` / `1. 2 期工程` 被二次剥离
  const patterns: readonly RegExp[] = [
    // 1) 多段点分章节号（如 5.1.1.1 我的周报 / 5.1.1 P-LEASE-01 / 1.2. 规则），保留 2.4GHz / 1.5G 等紧接字母
    /^\d+(?:\.\d+)+(?:[.．、]?\s+|[.．、](?![A-Za-z0-9]))/,
    // 2) 带明确标点分隔的单号（如 1. 概述 / 1.概述 / 1、背景 / 1．背景），防 2024.Q1 / 3D / 5G
    /^\d{1,3}[.．、](?:\s+|(?![A-Za-z0-9]))/,
    // 3) 仅空白分隔的 1~2 位短序号（如 1 概述 / 12 明细），保留 2024 年度总结 / 100 台设备 / 24 小时监控 / 30 天回款
    /^\d{1,2}\s+(?!(?:小时|分钟|秒钟?|天|日|周|月|年|季|倍|次|个|条|项|页|人|台|件|元|万|亿|%|％|度|米|千克|克|吨|升|期|GHz|MHz|Hz|KB|MB|GB|TB|px|ms))(?=\S)/,
    // 4) 括号数字序号（如 (1) 概述 / （2）明细）
    /^[（(]\d+[）)]\s*/,
    // 5) 中文括号序号 / 中文顿号序号（如 （一）总览 / 一、总览）
    /^[（(][一二三四五六七八九十百]+[）)]\s*/,
    /^[一二三四五六七八九十百]+[、，。.,．]\s*/,
  ];

  for (const re of patterns) {
    if (re.test(original)) {
      const stripped = original.replace(re, "").trim();
      return stripped || original;
    }
  }
  return original;
}

/** 清理页面标题前缀（保留 `3D`/`5G`/`2024` 与 `P-` 页面代称前缀）。 */
export function cleanPageTitle(title: string): string {
  let cleaned = stripHeadingNumber(title);
  cleaned = cleaned.replace(/^page[-_\s]?\d+\s*/i, "");
  cleaned = cleaned.replace(/^(?:页面|区块|字段|操作)[：:]\s*/, "");
  return cleaned.trim();
}

// ── 页面代称前缀兼容辅助（对齐 shared_md.py 4.2.3）────────────

export const PAGE_CODE_PREFIX_RE = /^P-[A-Z][A-Z0-9]+-\d{2,}\s+/;
export const PAGE_CODE_TOKEN_RE = /(?<![A-Za-z0-9_-])P-[A-Z][A-Z0-9]+-\d{2,}(?![A-Za-z0-9_-])/g;

const PAGE_EMPTY_SENTINELS: ReadonlySet<string> = new Set([
  "",
  "—",
  "-",
  "无",
  "不适用",
  "N/A",
  "NA",
  "null",
  "None",
]);

/** 若两侧均显式携带页面代称前缀且编号不同，返回 true（严禁剥离互配）。 */
export function hasConflictingPageCodePrefix(a: string, b: string): boolean {
  const ma = PAGE_CODE_PREFIX_RE.exec(a.trim());
  const mb = PAGE_CODE_PREFIX_RE.exec(b.trim());
  if (ma && mb) {
    return ma[0].trim().toUpperCase() !== mb[0].trim().toUpperCase();
  }
  return false;
}

/** 仅剥除行首 `P-<MODULE>-<NN> ` 页面代称前缀；若剥后为空则原样返回。 */
export function stripPageCodePrefix(title: string): string {
  const raw = title.trim();
  if (!raw) {
    return "";
  }
  const stripped = raw.replace(PAGE_CODE_PREFIX_RE, "").trim();
  return stripped || raw;
}

/** 页面级归一化匹配键：全角括号统一转半角并保留括号（防端形态碰撞）。 */
export function normalizePageMatchKey(title: string, stripCode = true): string {
  let text = title.trim().replace(/^`+|`+$/g, "");
  if (PAGE_EMPTY_SENTINELS.has(text)) {
    return "";
  }
  if (stripCode) {
    text = stripPageCodePrefix(text);
  }
  text = text.replaceAll("（", "(").replaceAll("）", ")");
  return text.replace(/[\s，,；;。、：:]+/g, "").toLowerCase();
}

export function collisionMapKey(scopeId: string, strippedKey: string): string {
  return `${scopeId}\u0000${strippedKey}`;
}

/** 按 (scopeId, strippedKey) 统计碰撞：同模块内不同原名剥前缀后同名即判冲突。 */
export function buildPageCollisionKeys(
  entries: readonly (readonly [string, string])[],
): Set<string> {
  const seen = new Map<string, Set<string>>();
  for (const [scopeId, rawName] of entries) {
    const name = rawName.trim();
    if (!name) {
      continue;
    }
    const strippedKey = normalizePageMatchKey(name, true);
    const rawKey = normalizePageMatchKey(name, false);
    if (!strippedKey) {
      continue;
    }
    const key = collisionMapKey(scopeId, strippedKey);
    let bucket = seen.get(key);
    if (!bucket) {
      bucket = new Set<string>();
      seen.set(key, bucket);
    }
    bucket.add(rawKey);
  }
  const colliding = new Set<string>();
  for (const [key, rawKeys] of seen) {
    if (rawKeys.size > 1) {
      colliding.add(key);
    }
  }
  return colliding;
}

/** 同模块无碰撞时剥除页面代称前缀；有碰撞或 stripPrefix=false 时保留原名。 */
export function resolvePageDisplayName(
  rawName: string,
  scopeId: string,
  collidingKeys: ReadonlySet<string>,
  stripPrefix = true,
): string {
  const name = rawName.trim();
  if (!name || !stripPrefix) {
    return name;
  }
  const strippedKey = normalizePageMatchKey(name, true);
  if (collidingKeys.has(collisionMapKey(scopeId, strippedKey))) {
    return name;
  }
  return stripPageCodePrefix(name);
}

/** 用于比对的页面键：若该 (scopeId, strippedKey) 存在冲突则 fail-closed 保留前缀。 */
export function pageMatchKey(
  rawName: string,
  scopeId: string,
  collidingKeys: ReadonlySet<string>,
): string {
  const strippedKey = normalizePageMatchKey(rawName, true);
  if (!strippedKey) {
    return "";
  }
  if (collidingKeys.has(collisionMapKey(scopeId, strippedKey))) {
    return normalizePageMatchKey(rawName, false);
  }
  return strippedKey;
}
