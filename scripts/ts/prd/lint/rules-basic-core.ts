/**
 * prd-style-lint 基础规则（STYLE004/005/006/008/014/015/017/018/024）。
 */

import { findAliasHits, iterAliasScanLines } from "../../design/index.ts";
import type { ProjectGlossary } from "../../ir/ir-v2.ts";
import { parseHeadings, splitLines } from "../../lib/index.ts";
import {
  computeLineContextFlags,
  funcReqRanges,
  inRanges,
  normalizeHeadingTitle,
} from "./scanner-core.ts";
import {
  BUILTIN_PLACEHOLDER_ERRORS,
  PLACEHOLDER_ERROR_TERMS,
  PLACEHOLDER_RULES,
  STABLE_ID_PATTERN,
  makeIssue,
  type StyleIssue,
} from "./types-core.ts";

export function checkDuplicatePageIds(lines: readonly string[]): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const seen = new Map<string, number>();
  const patterns: readonly RegExp[] = [
    /^\*\*(\d+(?:\.\d+)+)\s+.+?\*\*\s*$/,
    /<!--\s*page[-_]?id\s*[:=]\s*([A-Za-z0-9_.-]+)/,
    /^#{3,4}\s+(\d+(?:\.\d+)+)\s+/,
  ];
  for (let i = 0; i < lines.length; i += 1) {
    const stripped = (lines[i] ?? "").trim();
    for (const pattern of patterns) {
      const m = pattern.exec(stripped);
      if (!m || !m[1]) continue;
      const pid = m[1];
      const prev = seen.get(pid);
      if (prev !== undefined) {
        issues.push(
          makeIssue(
            "STYLE004",
            "error",
            i + 1,
            `标题或页面编号重复：${pid}（首次出现在第 ${prev} 行）`,
            "确保章节编号与页面编号唯一；同一编号只能出现一次",
          ),
        );
      } else {
        seen.set(pid, i + 1);
      }
      break;
    }
  }
  return issues;
}

export function checkCrossSectionRefs(lines: readonly string[]): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const headingNumbers = new Set<string>();
  for (const line of lines) {
    const m = /^#{1,6}\s+(\d+(?:\.\d+)*)\s+/.exec(line.trim());
    if (m && m[1]) headingNumbers.add(m[1]);
  }
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (line.trim().startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const crossRefRe = /(?:见|参见|详见)\s*(\d+(?:\.\d+)*)/g;
    let m: RegExpExecArray | null;
    while ((m = crossRefRe.exec(line)) !== null) {
      const target = m[1] ?? "";
      if (headingNumbers.has(target)) continue;
      issues.push(
        makeIssue(
          "STYLE005",
          "error",
          i + 1,
          `内部引用目标不存在：见 ${target}`,
          "修正为当前 PRD 文档中真实存在的章节编号，或明确写成 Design 上游来源",
        ),
      );
    }
    const bareRefRe = /(?<!Design)(?<!Design\s)§\s*(\d+(?:\.\d+)*)/g;
    while ((m = bareRefRe.exec(line)) !== null) {
      const target = m[1] ?? "";
      if (headingNumbers.has(target)) continue;
      issues.push(
        makeIssue(
          "STYLE005",
          "error",
          i + 1,
          `裸引用目标不存在：§${target}`,
          `若为当前 PRD 内部章节请修正编号；若引用 Design 上游章节，请明确写成 Design §${target}`,
        ),
      );
    }
  }
  return issues;
}

export function checkStableIdLeak(lines: readonly string[]): StyleIssue[] {
  const issues: StyleIssue[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const re = new RegExp(STABLE_ID_PATTERN.source, "g");
    while (re.exec(line) !== null) {
      issues.push(
        makeIssue(
          "STYLE006",
          "error",
          i + 1,
          "机读字段泄漏：稳定 ID 出现在正文",
          "稳定 ID 只存在于外置机读物，不得出现在人读正文",
        ),
      );
    }
  }
  return issues;
}

export function checkPlaceholders(
  lines: readonly string[],
  placeholderPatterns: readonly string[],
): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const patterns = [...new Set([...placeholderPatterns, ...BUILTIN_PLACEHOLDER_ERRORS])];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    for (const pattern of patterns) {
      const rule = PLACEHOLDER_RULES[pattern];
      const hit = rule ? rule.test(line) : line.includes(pattern);
      if (!hit) continue;
      const isErr =
        PLACEHOLDER_ERROR_TERMS.has(pattern) || BUILTIN_PLACEHOLDER_ERRORS.includes(pattern);
      issues.push(
        makeIssue(
          "STYLE008",
          isErr ? "error" : "warning",
          i + 1,
          `占位符：发现 '${pattern}'`,
          "填写具体内容；若该表达只是规则引用，改为明确说明或由 AI 确认误报",
        ),
      );
    }
  }
  return issues;
}

export function checkModuleHeadingLevel(
  lines: readonly string[],
  funcReqKeywords: readonly string[],
): StyleIssue[] {
  const issues: StyleIssue[] = [];
  let inFuncReq = false;
  for (let i = 0; i < lines.length; i += 1) {
    const mTitle = /^(#{1,6})\s+(.*)/.exec((lines[i] ?? "").trim());
    if (!mTitle || !mTitle[1] || mTitle[2] === undefined) continue;
    const level = mTitle[1].length;
    const titleText = mTitle[2];
    if (level === 2) {
      inFuncReq = funcReqKeywords.some((kw) => titleText.includes(kw));
    } else if (level < 2) {
      inFuncReq = false;
    }
    if (inFuncReq && level === 3) {
      const mNum = /^(\d+(?:\.\d+)+)\s+(.*)/.exec(titleText);
      if (mNum && mNum[1] && mNum[1].split(".").length !== 2) {
        issues.push(
          makeIssue(
            "STYLE014",
            "error",
            i + 1,
            `模块编号层级错配：### 级模块标题编号应为两段，实际为 ${mNum[1]}`,
            "修正为两段模块编号（如 ### 4.1 或 ### 7.3），保持结构统一",
          ),
        );
      }
    }
  }
  return issues;
}

export function checkHeadingLevelJumps(
  lines: readonly string[],
  funcReqKeywords: readonly string[],
): StyleIssue[] {
  const issues: StyleIssue[] = [];
  let inFuncReq = false;
  let last: { level: number; num: string; line: number } | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const mTitle = /^(#{1,6})\s+(.*)/.exec((lines[i] ?? "").trim());
    if (!mTitle || !mTitle[1] || mTitle[2] === undefined) continue;
    const level = mTitle[1].length;
    const titleText = mTitle[2];
    if (level === 2) {
      inFuncReq = funcReqKeywords.some((kw) => titleText.includes(kw));
      last = null;
    } else if (level < 2) {
      inFuncReq = false;
      last = null;
    }
    if (inFuncReq) {
      const mNum = /^(\d+(?:\.\d+)+)\s+(.*)/.exec(titleText);
      if (mNum && mNum[1]) {
        const numStr = mNum[1];
        if (last && level - last.level > 1) {
          issues.push(
            makeIssue(
              "STYLE015",
              "error",
              i + 1,
              `编号标题跳级：H${last.level}（第 ${last.line} 行 ${last.num}）直接跳至 H${level}（${numStr}）`,
              "补充中间层级标题，保持相邻编号标题层级连续",
            ),
          );
        }
        last = { level, num: numStr, line: i + 1 };
      }
    }
  }
  return issues;
}

export function checkAvoidAliases(content: string, glossary: ProjectGlossary): StyleIssue[] {
  const issues: StyleIssue[] = [];
  for (const conflict of glossary.conflicts) {
    issues.push(
      makeIssue(
        "avoid_alias_conflict",
        "error",
        1,
        `术语别名冲突：${conflict.alias} 同时指向 ${conflict.canonicals.join("、")}`,
        "每个别名只能指向一个规范词；别名不得与另一规范词同名",
      ),
    );
  }
  for (const entry of glossary.unreadable) {
    issues.push(
      makeIssue(
        "STYLE018",
        "error",
        1,
        `术语表不可读：${entry.path ?? ""}（${entry.reason}）`,
        "修复设计集清单登记文件后重跑；术语检查不得静默跳过",
      ),
    );
  }
  if (glossary.manifest_error) {
    issues.push(
      makeIssue(
        "STYLE018",
        "error",
        1,
        `术语表不可读：${glossary.manifest_error}`,
        "修复设计集清单 JSON 后重跑；术语检查不得静默跳过",
      ),
    );
  }
  if (glossary.terms.length === 0) {
    return issues;
  }
  for (const hit of findAliasHits(
    iterAliasScanLines(content),
    glossary.alias_map,
    glossary.canonical_terms,
  )) {
    issues.push(
      makeIssue(
        "STYLE017",
        "error",
        hit.line,
        `禁用别名“${hit.alias}”出现在正文，应使用规范词“${hit.canonical}”`,
        `将“${hit.alias}”改为“${hit.canonical}”；如属引用原文，改为引用块并保留来源`,
      ),
    );
  }
  return issues;
}

const EMPTY_PLACEHOLDER_ONLY: ReadonlySet<string> = new Set([
  "无", "暂无", "无。", "暂无。", "—", "-", "--", "N/A", "n/a",
]);

export function checkEmptySections(
  lines: readonly string[],
  funcReqKeywords: readonly string[],
): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const headings = parseHeadings(lines.join("\n"));
  const fnRanges = funcReqRanges(headings, lines.length, funcReqKeywords);
  if (fnRanges.length === 0) return issues;
  const { scafOpt } = computeLineContextFlags(lines);

  for (let idx = 0; idx < headings.length; idx += 1) {
    const h = headings[idx];
    if (!h || (h.level !== 5 && h.level !== 6) || !inRanges(h.line, fnRanges)) continue;
    if (scafOpt[h.line - 1]) continue;
    let secEnd = lines.length + 1;
    for (const [rStart, rEnd] of fnRanges) {
      if (rStart < h.line && h.line < rEnd) {
        secEnd = rEnd;
        break;
      }
    }
    let hasChild = false;
    for (let j = idx + 1; j < headings.length; j += 1) {
      const nh = headings[j];
      if (!nh || nh.line >= secEnd) break;
      if (nh.level <= h.level) {
        secEnd = nh.line;
        break;
      }
      if (nh.level > h.level) {
        hasChild = true;
        break;
      }
    }
    if (hasChild) continue;
    const body = lines.slice(h.line, secEnd - 1).join("\n");
    const bodyNoComments = body.replace(/<!--[\s\S]*?-->/g, "");
    const meaningful = splitLines(bodyNoComments)
      .map((ln) => ln.trim())
      .filter((ln) => ln && !EMPTY_PLACEHOLDER_ONLY.has(ln));
    if (meaningful.length === 0) {
      issues.push(
        makeIssue(
          "STYLE024",
          "error",
          h.line,
          `空章节残留：H${h.level} 子节“${normalizeHeadingTitle(h.title)}”无实质内容`,
          "补充具体业务内容，或直接删除无内容的可选子节标题",
        ),
      );
    }
  }
  return issues;
}
