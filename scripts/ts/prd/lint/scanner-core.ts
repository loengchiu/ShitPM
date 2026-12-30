/**
 * prd-style-lint 行级状态机、表格/章节扫描与官方命名白名单收集核心。
 */

import { dirname, join, resolve } from "node:path";
import type { ProjectGlossary } from "../../ir/ir-v2.ts";
import {
  DESIGN_MANIFEST_REL_POSIX,
  DESIGN_ROOT_REL_POSIX,
  isFilePath,
  isPlainRecord,
  loadDesignManifest,
  parseHeadings,
  readJsonFile,
  readUtf8Safe,
  stripHeadingNumber,
  type MarkdownHeading,
} from "../../lib/index.ts";
import { INDEX_RELATIVE_POSIX } from "../../design/index.ts";

export interface LineContextFlags {
  readonly fences: readonly boolean[];
  readonly quotes: readonly boolean[];
  readonly scafRo: readonly boolean[];
  readonly scafOpt: readonly boolean[];
}

export interface ScannedTable {
  readonly headerLine: number;
  readonly headers: readonly string[];
  readonly rows: readonly { readonly line: number; readonly cells: readonly string[] }[];
}

export interface Style025ScanResult {
  readonly visible: readonly string[];
  readonly skipped: readonly boolean[];
  readonly scafRo: readonly boolean[];
}

const SCAFFOLD_RO_BEGIN_RE = /<!--\s*scaffold:begin\b/;
const SCAFFOLD_RO_END_RE = /<!--\s*scaffold:end\b/;
const SCAFFOLD_OPT_BEGIN_RE = /<!--\s*scaffold:optional:begin\b/;
const SCAFFOLD_OPT_END_RE = /<!--\s*scaffold:optional:end\b/;
const STYLE025_FENCE_OPEN_RE = /^\s*(`{3,}|~{3,})/;
const STYLE025_PRE_HIDDEN_OPEN_RE = /<pre\b[^>]*\bhidden\b[^>]*>/i;
const STYLE025_PRE_CLOSE_RE = /<\/pre>/i;
const DESIGN_TEMPLATE_PREFIX_RE = /^(?:页面布局|模块设计|页面|区块|对象)[：:]\s*/;
const DESIGN_PAGE_ID_PREFIX_RE = /^P-[A-Z0-9]+-\d+\s+/;

export const STYLE025_URL_OR_PATH_RE =
  /https?:\/\/[^\s)>`"，；、。！？）】》」』”’,;\]]+|(?<![A-Za-z0-9_.-])(?:[A-Za-z]:[\\/]|(?:\.\.?[\\/])+)(?:[A-Za-z0-9_.-]+[\\/])*[A-Za-z0-9_.-]+|(?<![A-Za-z0-9_.-])\/(?=[A-Za-z0-9_.-]+\/)(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+|(?<![A-Za-z0-9_.-])(?:src|app|pages|components|styles|assets|scripts|docs|public|lib|utils|output|templates|contracts|references|skills)\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+|(?:(?<![A-Za-z0-9_./-])|(?<=[^A-Za-z0-9_.-]\/))(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.(?:md|py|js|mjs|cjs|ts|tsx|jsx|css|scss|less|html|htm|json|yml|yaml|png|jpg|jpeg|svg|webp|woff2?)(?![A-Za-z0-9_])/gi;

export function cleanCellLabel(text: string): string {
  return text.replace(/[`\s*]+/g, "");
}

export function normalizeHeadingTitle(title: string): string {
  const cleaned = stripHeadingNumber(title).trim();
  return cleaned.replace(/^[`*]+|[`*]+$/g, "").trim();
}

export function stripDesignTemplatePrefix(title: string): string {
  return title.trim().replace(DESIGN_TEMPLATE_PREFIX_RE, "").trim();
}

export function computeLineContextFlags(lines: readonly string[]): LineContextFlags {
  const n = lines.length;
  const fences = new Array<boolean>(n).fill(false);
  const quotes = new Array<boolean>(n).fill(false);
  const scafRo = new Array<boolean>(n).fill(false);
  const scafOpt = new Array<boolean>(n).fill(false);
  let inFence = false;
  let inRo = false;
  let inOpt = false;
  for (let i = 0; i < n; i += 1) {
    const line = lines[i] ?? "";
    const stripped = line.trim();
    if (stripped.startsWith("```")) {
      fences[i] = true;
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      fences[i] = true;
      continue;
    }
    if (line.trimStart().startsWith(">")) {
      quotes[i] = true;
    }
    if (SCAFFOLD_RO_BEGIN_RE.test(line)) {
      inRo = true;
      scafRo[i] = true;
    } else if (SCAFFOLD_RO_END_RE.test(line)) {
      scafRo[i] = true;
      inRo = false;
    } else if (inRo) {
      scafRo[i] = true;
    }
    if (SCAFFOLD_OPT_BEGIN_RE.test(line)) {
      inOpt = true;
      scafOpt[i] = true;
    } else if (SCAFFOLD_OPT_END_RE.test(line)) {
      scafOpt[i] = true;
      inOpt = false;
    } else if (inOpt) {
      scafOpt[i] = true;
    }
  }
  return { fences, quotes, scafRo, scafOpt };
}

export function funcReqRanges(
  headings: readonly MarkdownHeading[],
  totalLines: number,
  keywords: readonly string[],
): Array<readonly [number, number]> {
  const ranges: Array<readonly [number, number]> = [];
  for (let idx = 0; idx < headings.length; idx += 1) {
    const h = headings[idx];
    if (!h || h.level !== 2 || !keywords.some((kw) => h.title.includes(kw))) {
      continue;
    }
    let end = totalLines + 1;
    for (let j = idx + 1; j < headings.length; j += 1) {
      const nh = headings[j];
      if (nh && nh.level <= 2) {
        end = nh.line;
        break;
      }
    }
    ranges.push([h.line, end]);
  }
  return ranges;
}

export function inRanges(
  lineNo: number,
  ranges: readonly (readonly [number, number])[],
): boolean {
  return ranges.some(([start, end]) => start < lineNo && lineNo < end);
}

export function iterLintTables(
  lines: readonly string[],
  fences: readonly boolean[],
  quotes: readonly boolean[],
): ScannedTable[] {
  const tables: ScannedTable[] = [];
  let i = 0;
  const n = lines.length;
  while (i < n) {
    const stripped = (lines[i] ?? "").trim();
    const nextStripped = i + 1 < n ? (lines[i + 1] ?? "").trim() : "";
    if (
      !fences[i] &&
      !quotes[i] &&
      stripped.startsWith("|") &&
      stripped.slice(1).includes("|") &&
      i + 1 < n &&
      !fences[i + 1] &&
      !quotes[i + 1] &&
      /^\|[\s\-:|]+\|$/.test(nextStripped)
    ) {
      const headers = stripped.split("|").slice(1, -1).map((c) => c.trim());
      const rows: Array<{ readonly line: number; readonly cells: readonly string[] }> = [];
      let j = i + 2;
      while (j < n) {
        if (fences[j] || quotes[j]) break;
        const rowS = (lines[j] ?? "").trim();
        if (!rowS.startsWith("|")) break;
        rows.push({
          line: j + 1,
          cells: rowS.split("|").slice(1, -1).map((c) => c.trim()),
        });
        j += 1;
      }
      tables.push({ headerLine: i + 1, headers, rows });
      i = j;
    } else {
      i += 1;
    }
  }
  return tables;
}

function style025FenceToken(line: string): readonly [string, number] | null {
  const m = STYLE025_FENCE_OPEN_RE.exec(line);
  if (!m || !m[1]) return null;
  const token = m[1];
  return [token[0] ?? "`", token.length];
}

function style025IsFenceClose(line: string, ch: string, len: number): boolean {
  const stripped = line.trim();
  if (!stripped || stripped[0] !== ch) return false;
  const escaped = ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped}{${len},}$`).test(stripped);
}

/**
 * 单遍行级状态机：保留行号地剥离 HTML 注释并标记外层围栏/注释内容行及 scaffold 只读块行。
 */
export function scanStyle025LinesWithRo(lines: readonly string[]): Style025ScanResult {
  const visible: string[] = [];
  const skipped: boolean[] = [];
  const scafRo: boolean[] = [];
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;
  let inComment = false;
  let inCommentFence = false;
  let inRo = false;

  for (const raw of lines) {
    if (inFence) {
      if (style025IsFenceClose(raw, fenceChar, fenceLen)) {
        inFence = false;
      }
      visible.push("");
      skipped.push(true);
      scafRo.push(inRo);
      continue;
    }
    let line = raw;
    let justClosedComment = false;

    if (inComment) {
      if (style025FenceToken(raw) !== null) {
        inCommentFence = !inCommentFence;
        visible.push("");
        skipped.push(true);
        scafRo.push(inRo);
        continue;
      }
      if (inCommentFence) {
        const lstripped = line.trimStart();
        if (lstripped.startsWith("-->")) {
          inComment = false;
          inCommentFence = false;
          justClosedComment = true;
          line = ` ${lstripped.slice(3)}`;
        } else {
          visible.push("");
          skipped.push(true);
          scafRo.push(inRo);
          continue;
        }
      } else {
        const closeIdx = line.indexOf("-->");
        if (closeIdx === -1) {
          visible.push("");
          skipped.push(true);
          scafRo.push(inRo);
          continue;
        }
        inComment = false;
        inCommentFence = false;
        justClosedComment = true;
        line = ` ${line.slice(closeIdx + 3)}`;
      }
    }

    if (!justClosedComment) {
      const token = style025FenceToken(raw);
      if (token !== null) {
        inFence = true;
        fenceChar = token[0];
        fenceLen = token[1];
        visible.push("");
        skipped.push(true);
        scafRo.push(inRo);
        continue;
      }
    }

    let lineRo = inRo;
    const parts: string[] = [];
    let pos = 0;
    while (true) {
      const start = line.indexOf("<!--", pos);
      if (start === -1) {
        parts.push(line.slice(pos));
        break;
      }
      parts.push(line.slice(pos, start));
      const end = line.indexOf("-->", start + 4);
      if (end === -1) {
        const tailComment = line.slice(start);
        if (SCAFFOLD_RO_BEGIN_RE.test(tailComment) && tailComment.trimStart().startsWith("<!--")) {
          inRo = true;
          lineRo = true;
        } else if (SCAFFOLD_RO_END_RE.test(tailComment) && tailComment.trimStart().startsWith("<!--")) {
          lineRo = true;
          inRo = false;
        }
        parts.push(" ");
        inComment = true;
        inCommentFence = false;
        break;
      }
      const commentSeg = line.slice(start, end + 3);
      if (/^<!--\s*scaffold:begin\b/.test(commentSeg)) {
        inRo = true;
        lineRo = true;
      } else if (/^<!--\s*scaffold:end\b/.test(commentSeg)) {
        lineRo = true;
        inRo = false;
      }
      parts.push(" ");
      pos = end + 3;
    }
    visible.push(parts.join(""));
    skipped.push(false);
    scafRo.push(lineRo);
  }
  return { visible, skipped, scafRo };
}

/** 剥离同行或跨行 `<pre hidden>...</pre>` 隐藏块，保持行号对齐。 */
export function stripPreHiddenLines(
  visibleLines: readonly string[],
  skipped: readonly boolean[],
): string[] {
  const out: string[] = [];
  let inPreHidden = false;
  for (let idx = 0; idx < visibleLines.length; idx += 1) {
    if (skipped[idx]) {
      out.push("");
      continue;
    }
    let line = visibleLines[idx] ?? "";
    if (inPreHidden) {
      const mClose = STYLE025_PRE_CLOSE_RE.exec(line);
      if (!mClose) {
        out.push("");
        continue;
      }
      line = line.slice(mClose.index + mClose[0].length);
      inPreHidden = false;
    }
    while (true) {
      const mOpen = STYLE025_PRE_HIDDEN_OPEN_RE.exec(line);
      if (!mOpen) break;
      const rest = line.slice(mOpen.index + mOpen[0].length);
      const mClose = STYLE025_PRE_CLOSE_RE.exec(rest);
      if (mClose) {
        line = `${line.slice(0, mOpen.index)} ${rest.slice(mClose.index + mClose[0].length)}`;
      } else {
        line = line.slice(0, mOpen.index);
        inPreHidden = true;
        break;
      }
    }
    out.push(line);
  }
  return out;
}

/** 从 PRD 所在目录向上探测含 `output/design/设计集清单.json` 的项目根。 */
export function findProjectRoot(prdPath: string): string | null {
  let current = dirname(resolve(prdPath));
  while (true) {
    if (isFilePath(join(current, DESIGN_MANIFEST_REL_POSIX))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

export function collectOfficialNames(
  projectRoot: string | null | undefined,
  glossary: ProjectGlossary,
): { readonly names: Set<string>; readonly warnings: readonly string[] } {
  const names = new Set<string>(glossary.canonical_terms);
  const warnings: string[] = [];
  if (!projectRoot) {
    return { names, warnings };
  }
  const rootPath = resolve(projectRoot);
  const manifestRes = loadDesignManifest(rootPath);
  if (manifestRes.ok) {
    const projectName = manifestRes.data.raw["project"];
    if (typeof projectName === "string" && projectName.trim()) {
      names.add(projectName.trim());
    }
    const designDir = join(rootPath, DESIGN_ROOT_REL_POSIX);
    for (const entry of manifestRes.data.files) {
      for (const val of [entry.module, entry.title]) {
        if (typeof val === "string" && val.trim()) {
          names.add(val.trim());
        }
      }
      const fpath = join(designDir, entry.path);
      if (isFilePath(fpath)) {
        const readRes = readUtf8Safe(fpath);
        if (readRes.ok) {
          for (const h of parseHeadings(readRes.data)) {
            if (h.level <= 4) {
              const norm = normalizeHeadingTitle(h.title);
              if (norm) {
                names.add(norm);
                const stripped = stripDesignTemplatePrefix(norm);
                if (stripped) {
                  names.add(stripped);
                  const noPid = stripped.replace(DESIGN_PAGE_ID_PREFIX_RE, "").trim();
                  if (noPid) names.add(noPid);
                }
              }
            }
          }
        }
      }
    }
  }

  const indexPath = join(rootPath, INDEX_RELATIVE_POSIX);
  if (isFilePath(indexPath)) {
    const idxRes = readJsonFile(indexPath);
    if (!idxRes.ok || !isPlainRecord(idxRes.data)) {
      warnings.push(
        `[STYLE023] 跳过 design-index 白名单加载（解析失败，平滑降级）：${idxRes.ok ? "根节点非对象" : idxRes.message}`,
      );
    } else {
      const idxData = idxRes.data;
      for (const listKey of ["pages", "fields", "operations", "states"] as const) {
        const items = idxData[listKey];
        if (!Array.isArray(items)) continue;
        for (const obj of items) {
          if (!isPlainRecord(obj)) continue;
          const nm = obj["name"];
          if (typeof nm === "string" && nm.trim()) {
            const cleanNm = nm.trim();
            names.add(cleanNm);
            if (listKey === "pages") {
              const noPid = cleanNm.replace(DESIGN_PAGE_ID_PREFIX_RE, "").trim();
              if (noPid) names.add(noPid);
            }
          }
        }
      }
      for (const entKey of ["state_machines", "states"] as const) {
        const items = idxData[entKey];
        if (!Array.isArray(items)) continue;
        for (const obj of items) {
          if (!isPlainRecord(obj)) continue;
          const ent = obj["entity"];
          if (typeof ent === "string" && ent.trim()) {
            names.add(ent.trim());
          }
        }
      }
    }
  } else if (manifestRes.ok) {
    warnings.push(`[STYLE023] 未找到 design-index.json，跳过正式字段/对象白名单扩展（平滑降级）：${indexPath}`);
  }
  return { names, warnings };
}
