/**
 * prd-style-lint 表达卫生规则（STYLE025/026/027）。
 */

import { PAGE_CODE_TOKEN_RE } from "../../lib/index.ts";
import {
  STYLE025_URL_OR_PATH_RE,
  cleanCellLabel,
  scanStyle025LinesWithRo,
  stripPreHiddenLines,
} from "./scanner-core.ts";
import { makeIssue, type StyleIssue } from "./types-core.ts";

const STYLE025_FRONTEND_CS_RE =
  /(?<![A-Za-z0-9_])(?:CSS|Tailwind|localStorage|sessionStorage|Tone[A-Z][A-Za-z0-9_]+)(?![A-Za-z0-9_])/g;
const STYLE025_PIXEL_CI_RE =
  /(?<![A-Za-z0-9_])(?:\d+(?:\.\d+)?(?:px|rem|vh|vw)|(?:390\s*[×x]\s*844|1440\s*[×x]\s*900)(?:px)?)(?![A-Za-z0-9_])|(?<![A-Za-z0-9_])(?:safe-area(?:-inset-(?:top|bottom|left|right))?|(?:data-)?prototype-role)(?![A-Za-z0-9_])|--tone-[A-Za-z0-9_-]*/gi;
const STYLE025_SHELL_RE = /手机框|预览顶条|演示数据|重置演示|热区/g;

export function checkPrototypePixelLeaks(lines: readonly string[]): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const { visible, skipped } = scanStyle025LinesWithRo(lines);
  const cleanLines = stripPreHiddenLines(visible, skipped);

  for (let idx = 0; idx < cleanLines.length; idx += 1) {
    if (skipped[idx]) continue;
    const cleaned = (cleanLines[idx] ?? "").replace(STYLE025_URL_OR_PATH_RE, " ");
    if (!cleaned.trim()) continue;
    const matches: Array<{ pos: number; token: string; kind: string }> = [];
    const scan = (re: RegExp, kind: string): void => {
      const rx = new RegExp(re.source, re.flags);
      let m: RegExpExecArray | null;
      while ((m = rx.exec(cleaned)) !== null) {
        matches.push({ pos: m.index, token: m[0], kind });
      }
    };
    scan(STYLE025_PIXEL_CI_RE, "像素/CSS/前端实现词");
    scan(STYLE025_FRONTEND_CS_RE, "像素/CSS/前端实现词");
    scan(STYLE025_SHELL_RE, "原型演示壳词");
    matches.sort((a, b) => a.pos - b.pos);
    const seenSpans = new Set<string>();
    for (const item of matches) {
      const key = `${item.pos}\u0000${item.token}`;
      if (seenSpans.has(key)) continue;
      seenSpans.add(key);
      issues.push(
        makeIssue(
          "STYLE025",
          "warning",
          idx + 1,
          `PRD 正文混入${item.kind}：“${item.token}”`,
          "改写为业务可读的交互/展示规则，将像素尺寸、前端实现词与原型演示壳说明留在原型或体验指南中",
        ),
      );
    }
  }
  return issues;
}

const STYLE026_DOC_INFO_KEYWORDS: readonly string[] = ["文档信息", "版本", "修订", "变更记录"];
const STYLE026_PROCESS_RE =
  /(?:PRD\s*审查|代码审查|盲审|审查报告|审查意见|评审意见|独立审查|定点复核|业主拍板|拍板\s*[A-Z](?![A-Za-z0-9_-])|按\s*\d{4}-\d{2}-\d{2}\s*(?:PRD\s*)?(?:审查|盲审)|(?<![A-Za-z0-9_-])(?:review|fix|code-review|stage-verify|prd-review-check|prd-style-lint|scaffold|STYLE\d{3})(?![A-Za-z0-9_-])|(?:修正|修复|闭合|解决|遗留|整改|阻塞|(?<!\d)\d{1,6}\s*个)\s*P[012](?![A-Za-z0-9_-])|(?<![A-Za-z0-9_-])P[012]\s*(?:问题|缺陷|阻塞|项)|缺陷核销|逐号核销|问题核销|(?:审查|盲审|评审|修复\s*(?<!\d)\d{1,6}\s*个|闭合[^\n，。；]{0,6})缺陷|(?:第\s*[0-9一二三四五六七八九十]{1,6}\s*轮|独立)复审|复审(?:意见|报告|结论)|(?:审查|盲审|评审)打回|第\s*[0-9一二三四五六七八九十]{1,6}\s*轮(?:审查|评审|盲审|复核|复审|修改|返工|review))/gi;

function style026ScanRanges(
  cleanLines: readonly string[],
  skipped: readonly boolean[],
  funcReqKeywords: readonly string[],
): Array<readonly [number, number]> {
  const h2List: Array<readonly [number, string]> = [];
  for (let i = 0; i < cleanLines.length; i += 1) {
    if (skipped[i]) continue;
    const m = /^##\s+(.+)$/.exec((cleanLines[i] ?? "").trim());
    if (m && m[1]) h2List.push([i, m[1].trim()]);
  }
  let firstFuncIdx0: number | null = null;
  for (const [idx0, title] of h2List) {
    if (funcReqKeywords.some((kw) => title.includes(kw))) {
      firstFuncIdx0 = idx0;
      break;
    }
  }
  const upperBound = firstFuncIdx0 !== null ? firstFuncIdx0 : cleanLines.length;
  const tier1: Array<readonly [number, number]> = [];
  for (let pos = 0; pos < h2List.length; pos += 1) {
    const cur = h2List[pos];
    if (!cur || cur[0] >= upperBound) break;
    if (STYLE026_DOC_INFO_KEYWORDS.some((kw) => cur[1].includes(kw))) {
      const next = h2List[pos + 1];
      const endIdx0 = next ? next[0] : cleanLines.length;
      tier1.push([cur[0] + 1, Math.min(endIdx0, upperBound)]);
    }
  }
  if (tier1.length > 0) return tier1;
  if (firstFuncIdx0 !== null) return [[0, firstFuncIdx0]];
  if (h2List[0]) return [[0, h2List[0][0]]];
  return [[0, cleanLines.length]];
}

export function checkVersionLogProcessWords(
  lines: readonly string[],
  funcReqKeywords: readonly string[],
): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const { visible, skipped } = scanStyle025LinesWithRo(lines);
  const cleanLines = stripPreHiddenLines(visible, skipped);

  for (const [startIdx, endIdx] of style026ScanRanges(cleanLines, skipped, funcReqKeywords)) {
    let inTable = false;
    let noteCol: number | null = null;
    let verCol: number | null = null;
    for (let i = startIdx; i < endIdx; i += 1) {
      if (skipped[i]) {
        inTable = false;
        noteCol = null;
        verCol = null;
        continue;
      }
      const stripped = (cleanLines[i] ?? "").trim();
      if (!(stripped.startsWith("|") && stripped.endsWith("|"))) {
        inTable = false;
        noteCol = null;
        verCol = null;
        continue;
      }
      const cells = stripped.replace(/^\|+|\|+$/g, "").split("|").map((c) => c.trim());
      if (!inTable) {
        const cleanedHeaders = cells.map(cleanCellLabel);
        const vIdx = cleanedHeaders.indexOf("版本");
        const nIdx = cleanedHeaders.indexOf("修订说明");
        if (vIdx >= 0 && nIdx >= 0) {
          inTable = true;
          verCol = vIdx;
          noteCol = nIdx;
        }
        continue;
      }
      if (cells.every((c) => /^[-:\s]*$/.test(c))) continue;
      if (noteCol === null || noteCol >= cells.length) continue;
      const note = cells[noteCol] ?? "";
      const ver = verCol !== null && verCol < cells.length ? (cells[verCol] ?? "") : "";
      const matched: string[] = [];
      const rx = new RegExp(STYLE026_PROCESS_RE.source, STYLE026_PROCESS_RE.flags);
      let m: RegExpExecArray | null;
      while ((m = rx.exec(note)) !== null) {
        if (!matched.includes(m[0])) matched.push(m[0]);
      }
      if (matched.length > 0) {
        const verLabel = ver ? `（${ver}）` : "";
        issues.push(
          makeIssue(
            "STYLE026",
            "warning",
            i + 1,
            `版本记录${verLabel}修订说明混入内部审查/修复过程词：“${matched.join("、")}”`,
            "面向业务与研发读者改写为文档内容变化（如“补充移动端三个页面节”），移除内部 review/fix/盲审/拍板过程记录（见 references/prd-versioning.md）",
          ),
        );
      }
    }
  }
  return issues;
}

export function checkPageCodeLeaks(lines: readonly string[]): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const { visible, skipped, scafRo } = scanStyle025LinesWithRo(lines);
  const cleanLines = stripPreHiddenLines(visible, skipped);

  for (let idx = 0; idx < cleanLines.length; idx += 1) {
    if (skipped[idx]) continue;
    const cleaned = (cleanLines[idx] ?? "").replace(STYLE025_URL_OR_PATH_RE, " ");
    if (!cleaned.trim()) continue;
    const isHeading = /^#{1,6}\s/.test(cleaned.trim());
    const kind = isHeading ? "标题残留页面代称" : "正文泄漏页面代称";
    const inRo = Boolean(scafRo[idx]);
    const re = new RegExp(PAGE_CODE_TOKEN_RE.source, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(cleaned)) !== null) {
      const token = m[0];
      const suggestion = inRo
        ? "该页面代称源自上游 Design 只读投影，严禁手改只读块，请回写上游 Design 后重跑 prd-scaffold.ts --write"
        : isHeading
          ? "改为中文页面名（同模块剥前缀重名冲突时除外）；若来自旧 Design 可运行 prd-scaffold.ts --write 对齐"
          : "将页面代称改为中文页面名（见 references/prd-writing-rules.md §9）";
      issues.push(makeIssue("STYLE027", "warning", idx + 1, `${kind}：“${token}”`, suggestion));
    }
  }
  return issues;
}
