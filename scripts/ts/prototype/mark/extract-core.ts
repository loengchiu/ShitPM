/**
 * `prototype-mark-notes` 设计正文解析、既有 notes.md 解析、规则归属与导出模板匹配核心。
 */

import { readdirSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { isDirPath, isFilePath, readUtf8Safe, splitLines } from "../../lib/index.ts";
import {
  ANCHOR_ACTION,
  ANCHOR_FIELD,
  ANCHOR_INPUT,
  ANCHOR_PAGE,
  type ExistingNote,
  type MarkAnchor,
  type MarkCategory,
  type MarkDesignData,
  type MarkTable,
} from "./types-core.ts";

function splitRow(line: string): string[] {
  return line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
}

function isSeparator(cells: readonly string[]): boolean {
  const real = cells.filter(Boolean);
  return real.length > 0 && real.every((c) => /^:?-{2,}:?$/.test(c.replace(/\s+/g, "")));
}

export function parseDesignForMark(text: string): MarkDesignData {
  const lines = splitLines(text);
  const tables: MarkTable[] = [];
  const rules: Array<readonly [string, string, number]> = [];
  const display: Record<string, string[]> = {};
  const exportCommon: string[] = [];
  const templates: Record<string, Record<string, string[]>> = {};

  let page = "";
  let block = "";
  let pending: "field" | "op" | null = null;
  let pendingLine = 0;
  let ruleTitle: string | null = null;
  let ruleLine = 0;
  let ruleBody: string[] = [];
  let exportScope = "";
  let exportKey = "";

  const flushRule = (): void => {
    if (ruleTitle !== null) rules.push([ruleTitle, ruleBody.join("\n"), ruleLine]);
    ruleTitle = null;
    ruleBody = [];
  };

  let i = 0;
  while (i < lines.length) {
    const stripped = (lines[i] ?? "").trim();
    if (stripped.startsWith("### 页面：")) {
      flushRule();
      page = stripped.slice(stripped.indexOf("：") + 1).trim();
      block = "";
      exportScope = "";
    } else if (stripped.startsWith("#### 区块：")) {
      flushRule();
      block = stripped.slice(stripped.indexOf("：") + 1).trim();
    } else if (/^#### 规则/.test(stripped)) {
      flushRule();
      ruleTitle = stripped.replace(/^[# ]+/, "").trim();
      ruleLine = i + 1;
    } else if (stripped === "### 导出模板") {
      flushRule();
      page = "";
      block = "";
      exportScope = "common";
      exportKey = "";
    } else if (stripped.startsWith("#### 通用导出规则")) {
      flushRule();
      exportScope = "common";
      exportKey = "";
    } else if (stripped.startsWith("#### 导出模板：")) {
      flushRule();
      const name = stripped.slice(stripped.indexOf("：") + 1).trim();
      exportScope = name;
      exportKey = "";
      templates[name] ??= {};
    } else if (/^#{1,2} /.test(stripped)) {
      flushRule();
      page = "";
      block = "";
      exportScope = "";
      exportKey = "";
    } else if (stripped.startsWith("##### ")) {
      flushRule();
      const title = stripped.replace(/^[# ]+/, "").trim();
      pending = title === "字段表" ? "field" : title === "操作表" ? "op" : null;
      pendingLine = i + 1;
    } else if (stripped.startsWith("#### ")) {
      flushRule();
    } else if (stripped.startsWith("#")) {
      flushRule();
      page = "";
      block = "";
      exportScope = "";
      exportKey = "";
    } else if (stripped.startsWith("|") && pending) {
      const cells = splitRow(stripped);
      if (cells[0] === "字段名称" || cells[0] === "操作") {
        const header = cells;
        const rows: Record<string, string>[] = [];
        let j = i + 1;
        while (j < lines.length) {
          const nxt = (lines[j] ?? "").trim();
          if (!nxt.startsWith("|")) break;
          const ncells = splitRow(nxt);
          if (isSeparator(ncells) || ncells.length < 2) {
            j += 1;
            continue;
          }
          const row: Record<string, string> = {};
          for (let k = 0; k < header.length; k += 1) {
            const hKey = header[k];
            if (hKey !== undefined) row[hKey] = ncells[k] ?? "";
          }
          rows.push(row);
          j += 1;
        }
        tables.push({ kind: pending, header, rows, page, block, line: pendingLine });
        i = j;
        continue;
      }
    } else if (stripped.startsWith("- 页面展示行为：") && page) {
      const body = stripped.slice(stripped.indexOf("：") + 1);
      const bucket = (display[page] ??= []);
      for (const part of body.split(/[；;]/)) {
        const cleaned = part.trim();
        if (cleaned) bucket.push(cleaned);
      }
    } else if (exportScope && stripped.startsWith("- ")) {
      const body = stripped.replace(/^[-*]\s*/, "").trim();
      const m = /^([^：]{1,12})：(.+)$/.exec(body);
      if (exportScope === "common") {
        exportCommon.push(body);
      } else if (m?.[1] && m[2]) {
        exportKey = m[1].trim();
        const tpl = (templates[exportScope] ??= {});
        (tpl[exportKey] ??= []).push(m[2].trim());
      } else if (exportKey) {
        const tpl = (templates[exportScope] ??= {});
        (tpl[exportKey] ??= []).push(body);
      }
    } else if (ruleTitle !== null && stripped && !stripped.startsWith("#")) {
      ruleBody.push(stripped);
    }
    i += 1;
  }
  flushRule();
  return { tables, rules, display, export_common: exportCommon, templates };
}

function walkFiles(dir: string): string[] {
  if (!isDirPath(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(abs));
    else if (entry.isFile()) out.push(abs);
  }
  return out;
}

export function scanSourceMarks(srcDir: string): {
  readonly pageFiles: Map<string, string>;
  readonly legacyMarks: Array<readonly [string, string, string]>;
} {
  const pageFiles = new Map<string, string>();
  const legacyMarks: Array<readonly [string, string, string]> = [];
  if (!isDirPath(srcDir)) return { pageFiles, legacyMarks };

  const sourceSuffixes = new Set([".js", ".mjs", ".html"]);
  const markRe = /data-pm-mark(?:-page)?="(\d+)"/g;
  const routeTitleRe = /\btitle\s*:\s*['"]([^'"]+)['"]/;
  const routePageRe = /\bpage\s*:\s*['"]([^'"]+)['"]/;
  const allFiles = walkFiles(srcDir);

  for (const routeFile of allFiles) {
    const name = basename(routeFile);
    if (!name.startsWith("routes.") || !sourceSuffixes.has(extname(routeFile))) continue;
    const readRes = readUtf8Safe(routeFile);
    if (!readRes.ok) continue;
    const routeText = readRes.data;
    const routeObj = /routes\s*=\s*(\[[\s\S]*?\])\s*;?\s*$/.exec(routeText);
    const blocks: string[] = [];
    if (routeObj?.[1]) {
      for (const line of splitLines(routeObj[1])) {
        if (line.includes("path:")) blocks.push(line.trim());
      }
    } else {
      for (const m of routeText.matchAll(/\{[^{}]*?\bpath\s*:\s*['"][^'"]+['"][^{}]*?\}/g)) {
        blocks.push(m[0]);
      }
    }
    for (const block of blocks) {
      const tm = routeTitleRe.exec(block);
      const pm = routePageRe.exec(block);
      const title = tm?.[1]?.trim();
      const pageName = pm?.[1]?.trim();
      if (!title || !pageName) continue;
      for (const suffix of sourceSuffixes) {
        const cand = join(srcDir, "pages", `${pageName}${suffix}`);
        if (isFilePath(cand)) {
          if (!pageFiles.has(title)) pageFiles.set(title, cand);
          break;
        }
      }
    }
  }

  for (const file of allFiles) {
    if (!sourceSuffixes.has(extname(file))) continue;
    const readRes = readUtf8Safe(file);
    if (!readRes.ok) continue;
    for (const m of readRes.data.matchAll(markRe)) {
      legacyMarks.push([basename(file), m[0], m[1] ?? ""]);
    }
  }
  return { pageFiles, legacyMarks };
}

function isMarkAnchor(value: string): value is MarkAnchor {
  return value === ANCHOR_FIELD || value === ANCHOR_INPUT || value === ANCHOR_ACTION || value === ANCHOR_PAGE;
}

export function parseExistingNotes(notesPath: string): ExistingNote[] {
  if (!isFilePath(notesPath)) return [];
  const readRes = readUtf8Safe(notesPath);
  if (!readRes.ok) return [];
  const cleaned = readRes.data
    .replace(/\r\n?/g, "\n")
    .replace(/<!--(?!\s*(?:bound|prose):)[\s\S]*?-->/g, "");
  const entries: ExistingNote[] = [];
  const headerRe = /^(\d+)\s+(.+?)\s+(field|input|action|page)(?:\s+(.+))?$/;
  let currentPage = "";
  let order = 0;
  let cur: {
    id: number;
    page: string;
    label: string;
    anchor: MarkAnchor;
    block: string;
    body: string[];
    order: number;
  } | null = null;

  const flush = (): void => {
    if (cur !== null) {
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
    }
  };

  for (const rawLine of cleaned.split("\n")) {
    const line = rawLine.trimEnd();
    const stripped = line.trim();
    if (stripped.startsWith("# ")) {
      flush();
      currentPage = stripped.slice(2).trim();
      continue;
    }
    if (stripped.startsWith("## ") && currentPage) {
      flush();
      const m = headerRe.exec(stripped.slice(3).trim());
      if (!m?.[1] || !m[2] || !m[3]) continue;
      const mid = Number.parseInt(m[1], 10);
      if (!Number.isFinite(mid) || mid <= 0) continue;
      if (!isMarkAnchor(m[3])) continue;
      order += 1;
      cur = {
        id: mid,
        page: currentPage,
        label: m[2].trim(),
        anchor: m[3],
        block: (m[4] ?? "").trim(),
        body: [],
        order,
      };
      continue;
    }
    if (cur !== null) cur.body.push(line);
  }
  flush();
  return entries;
}

export function classifyRuleLine(line: string): MarkCategory {
  if (/失败|不产生|不写入|阻止|回滚|不得生成|不向用户/.test(line)) return "结果";
  if (/必须|不得|禁止|校验|为空|不能|至少|等于|不允许|不通过/.test(line)) return "校验";
  if (/状态|提交|审批|驳回|流转|生成|快照|锁定|进入/.test(line)) return "流转";
  if (/权限|角色|管理员|可见|可用|仅限|只对/.test(line)) return "权限";
  return "口径";
}

export function pickRulePage(
  title: string,
  body: string,
  pageNames: readonly string[],
  pageWords: ReadonlyMap<string, ReadonlySet<string>>,
  opOwner: ReadonlyMap<string, string>,
): readonly [string | null, number] {
  let best: string | null = null;
  let bestLen = 0;
  for (const name of pageNames) {
    if (name && title.includes(name) && name.length > bestLen) {
      best = name;
      bestLen = name.length;
    }
  }
  if (best) return [best, bestLen + 10];

  const opScore = new Map<string, number>();
  for (const [op, page] of opOwner) {
    if (op.length >= 2 && body.includes(op)) {
      opScore.set(page, (opScore.get(page) ?? 0) + 6);
    }
  }
  if (opScore.size > 0) {
    let topPage: string | null = null;
    let topVal = -1;
    for (const [page, val] of opScore) {
      if (val > topVal) {
        topPage = page;
        topVal = val;
      }
    }
    return [topPage, topVal];
  }

  let bestScore = 0;
  for (const name of pageNames) {
    const words = pageWords.get(name);
    let score = 0;
    if (words) {
      for (const w of words) {
        if (w.length >= 2 && body.includes(w)) score += 1;
      }
    }
    if (name && body.includes(name)) score += 2;
    if (score > bestScore) {
      best = name;
      bestScore = score;
    }
  }
  return [best, bestScore];
}

const VERB_PREFIX = /^(?:导出|生成|新增|删除|提交|导入|打印|下载|创建|发起)/;

export const EXPORT_TEMPLATE_PRIORITY: Readonly<Record<number, string>> = {
  1: "操作名去掉动词前缀后与模板名完全相同",
  2: "操作名与模板名互相包含",
  3: "成功结果或数据与状态变化里提到模板名",
};

export interface OpMatchRow {
  readonly page: string;
  readonly op: string;
  readonly success: string;
  readonly data: string;
}

export function matchExportTemplate(
  name: string,
  rows: readonly OpMatchRow[],
): readonly [OpMatchRow | null, number | null, OpMatchRow[]] {
  if (!name) return [null, null, []];
  const clean = (op: string): string => op.replace(VERB_PREFIX, "").trim();
  const levels: ReadonlyArray<readonly [number, (r: OpMatchRow) => boolean]> = [
    [1, (r) => clean(r.op) === name],
    [2, (r) => clean(r.op).length >= 2 && (name.includes(clean(r.op)) || clean(r.op).includes(name))],
    [3, (r) => r.success.includes(name) || r.data.includes(name)],
  ];
  for (const [priority, pred] of levels) {
    const cands = rows.filter(pred);
    if (cands.length > 0) {
      return [cands.length === 1 ? (cands[0] ?? null) : null, priority, cands];
    }
  }
  return [null, null, []];
}
