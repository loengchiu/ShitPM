/**
 * prd-style-lint 契约级规则（STYLE019/020/021/022/023）。
 */

import { parseHeadings, splitLines, stripHeadingNumber } from "../../lib/index.ts";
import {
  cleanCellLabel,
  computeLineContextFlags,
  funcReqRanges,
  inRanges,
  iterLintTables,
  normalizeHeadingTitle,
} from "./scanner-core.ts";
import { makeIssue, type StyleIssue } from "./types-core.ts";

const LIST_PAGE_KEYWORDS: readonly string[] = [
  "列表", "列表页", "查询", "查询页", "台账", "台账页", "清单", "清单页", "汇总", "汇总页",
];
const SUMMARY_PAGE_KEYWORDS: readonly string[] = ["汇总", "汇总页"];
const NON_SUMMARY_LIST_KEYWORDS: readonly string[] = [
  "列表", "列表页", "查询", "查询页", "台账", "台账页", "清单", "清单页",
];
const LIST_PAGE_EXCLUDES: readonly string[] = [
  "详情", "表单", "编辑", "新增", "创建", "配置", "设置", "弹窗", "抽屉", "看板", "驾驶舱", "统计图", "分析图",
];
const LIST_PAGE_REQUIRED_KEYS: readonly string[] = ["默认排序", "分页", "空状态"];

const TRANSITION_TABLE_SIGNALS: ReadonlySet<string> = new Set(["触发动作", "动作", "下一状态"]);
const FAILURE_UNDECLARED = "未声明（待核对）";
const FAILURE_SIDE_EFFECT_PHRASES: readonly string[] = [
  "状态变为", "状态转为", "流转至", "推进至", "进入下一状态",
  "提交成功", "保存成功", "刷新列表并提示成功", "并发送通知", "并生成",
];
const FAILURE_NEGATION_PREFIXES: readonly string[] = [
  "不", "未", "无", "勿", "禁止", "不得", "避免", "取消", "保持原",
];

const ACCEPTANCE_ERROR_RE =
  /(?:output\/verification\/|verification\/|验证包位置|验证包路径|见验证包|详见验证包|规则\s*ID|对应规则\s*[:：]?\s*[A-Za-z0-9_-]+|追溯规则|(?<![A-Za-z0-9_-])(?:BR|VR|RULE|TC|CASE)[-_]\d{2,4}(?![A-Za-z0-9_-]))/i;
const ACCEPTANCE_WARN_RE = /(?<![A-Za-z0-9_-])R-\d{2,4}(?![A-Za-z0-9_-])/;

const COMPOUND_NAME_RE = /[\u4e00-\u9fa5A-Za-z0-9]+\s*[与及和]\s*[\u4e00-\u9fa5A-Za-z0-9]+/;
const COMPOUND_NON_CONJ_WORDS: readonly string[] = [
  "参与", "赋予", "给予", "涉及", "及时", "普及", "总和", "求和", "饱和", "调和",
  "温和", "和解", "合计", "之和", "加权和", "和值", "中和", "附和", "与其", "及其", "以及",
];
const SCAFFOLD_PAGE_HEADER_RE = /<!--\s*scaffold:begin\s+id=page:[^\s]+:header\b/;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasIntroKey(introLines: readonly string[], key: string): boolean {
  const colonRe = new RegExp(`(?:\\*\\*)?${escapeRegExp(key)}(?:\\*\\*)?\\s*[:：]\\s*(.*)`);
  for (const line of introLines) {
    if (!line.includes(key)) continue;
    const m = colonRe.exec(line);
    if (m) {
      const val = (m[1] ?? "").trim();
      if (val && !["-", "—", "无", "暂无", "待补充", "TBD", "TODO"].includes(val)) {
        return true;
      }
      if ((val === "无" || val === "暂无") && (key === "分页" || key === "默认排序")) {
        return true;
      }
      continue;
    }
    const cleaned = line.replace(/[\s*`\-•:：]+/g, "");
    if (cleaned.length > key.length) {
      return true;
    }
  }
  return false;
}

export function checkListPageElements(
  lines: readonly string[],
  funcReqKeywords: readonly string[],
): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const headings = parseHeadings(lines.join("\n"));
  const fnRanges = funcReqRanges(headings, lines.length, funcReqKeywords);
  if (fnRanges.length === 0) return issues;
  const { fences, quotes } = computeLineContextFlags(lines);

  for (let idx = 0; idx < headings.length; idx += 1) {
    const h = headings[idx];
    if (!h || h.level !== 4 || !inRanges(h.line, fnRanges)) continue;
    if (!/^\d+\.\d+\.\d+\s+/.test(h.title)) continue;
    const cleanName = stripHeadingNumber(h.title).trim();
    const cleanNoParen = cleanName.replace(/[（(][^）)]*[）)]/g, "").trim();
    if (!LIST_PAGE_KEYWORDS.some((kw) => cleanNoParen.includes(kw))) continue;
    if (LIST_PAGE_EXCLUDES.some((ex) => cleanNoParen.includes(ex))) continue;

    let endLine = lines.length + 1;
    for (const [rStart, rEnd] of fnRanges) {
      if (rStart < h.line && h.line < rEnd) {
        endLine = rEnd;
        break;
      }
    }
    for (let j = idx + 1; j < headings.length; j += 1) {
      const nh = headings[j];
      if (!nh || nh.line >= endLine) break;
      if (nh.level <= 4) {
        endLine = nh.line;
        break;
      }
      if (nh.level === 5 && normalizeHeadingTitle(nh.title) !== "页面基础规则") {
        endLine = nh.line;
        break;
      }
    }
    const rawSlice = lines.slice(h.line, endLine - 1);
    const isScaffoldHeader = rawSlice.some((ln) => SCAFFOLD_PAGE_HEADER_RE.test(ln));
    const introLines: string[] = [];
    for (let k = h.line; k < endLine - 1; k += 1) {
      if (!fences[k] && !quotes[k]) introLines.push(lines[k] ?? "");
    }
    const missing = LIST_PAGE_REQUIRED_KEYS.filter((k) => !hasIntroKey(introLines, k));
    if (missing.length === 0) continue;

    const isSummary =
      SUMMARY_PAGE_KEYWORDS.some((kw) => cleanNoParen.includes(kw)) &&
      !NON_SUMMARY_LIST_KEYWORDS.some((kw) => cleanNoParen.includes(kw));
    let errMissing: string[] = [];
    let warnMissing: string[] = [];
    if (isScaffoldHeader) {
      warnMissing = missing;
    } else if (isSummary) {
      errMissing = missing.filter((k) => k !== "分页");
      warnMissing = missing.filter((k) => k === "分页");
    } else {
      errMissing = missing;
    }
    if (errMissing.length > 0) {
      issues.push(
        makeIssue(
          "STYLE019",
          "error",
          h.line,
          `列表/查询/汇总页“${cleanName}”导语缺少必填要素：${errMissing.join("、")}`,
          "在页面导语（或页面基础规则子节）明确写出默认排序、分页与空状态",
        ),
      );
    }
    if (warnMissing.length > 0) {
      const suffix = isScaffoldHeader
        ? "（脚手架只读投影头暂未投影该项，已降级告警）"
        : "（汇总页分页按需声明）";
      issues.push(
        makeIssue(
          "STYLE019",
          "warning",
          h.line,
          `列表/查询/汇总页“${cleanName}”导语缺少要素：${warnMissing.join("、")}${suffix}`,
          "如该页面需列表排序、分页或空态展示，请在导语区补充具体规则",
        ),
      );
    }
  }
  return issues;
}

export function checkStateTransitionContract(lines: readonly string[]): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const headings = parseHeadings(lines.join("\n"));
  const { fences, quotes } = computeLineContextFlags(lines);
  const tables = iterLintTables(lines, fences, quotes);

  for (let idx = 0; idx < headings.length; idx += 1) {
    const h = headings[idx];
    if (!h || normalizeHeadingTitle(h.title) !== "核心状态流转") continue;
    let secEnd = lines.length + 1;
    for (let j = idx + 1; j < headings.length; j += 1) {
      const nh = headings[j];
      if (nh && nh.level <= h.level) {
        secEnd = nh.line;
        break;
      }
    }
    let hasMermaid = false;
    for (let k = h.line; k < secEnd - 1; k += 1) {
      if (!quotes[k] && /^```\s*mermaid\b/i.test((lines[k] ?? "").trim())) {
        hasMermaid = true;
        break;
      }
    }
    const transitionTables = tables.filter((tbl) => {
      if (!(h.line < tbl.headerLine && tbl.headerLine < secEnd)) return false;
      const cleaned = tbl.headers.map(cleanCellLabel);
      return (
        cleaned.some((c) => TRANSITION_TABLE_SIGNALS.has(c)) &&
        cleaned.some((c) => c.includes("状态"))
      );
    });
    if (hasMermaid && transitionTables.length === 0) {
      issues.push(
        makeIssue(
          "STYLE020",
          "error",
          h.line,
          "核心状态流转仅包含 Mermaid 图，缺少 Markdown 状态迁移表",
          "补充以“状态”为首列的 Markdown 状态迁移表（含触发动作、下一状态、失败保留等列）",
        ),
      );
    }
    for (const tbl of transitionTables) {
      const firstCleaned = tbl.headers[0] !== undefined ? cleanCellLabel(tbl.headers[0]) : "";
      if (tbl.headers.length > 0 && firstCleaned !== "状态") {
        issues.push(
          makeIssue(
            "STYLE020",
            "error",
            tbl.headerLine,
            `核心状态流转状态迁移表首列必须为“状态”，当前为“${tbl.headers[0]}”`,
            "将状态迁移表首列表头改为“状态”，避免下游状态提取静默漏检初始状态",
          ),
        );
      }
    }
  }
  return issues;
}

function findUnnegatedSideEffect(text: string): string | null {
  for (const phrase of FAILURE_SIDE_EFFECT_PHRASES) {
    let start = 0;
    while (true) {
      const pos = text.indexOf(phrase, start);
      if (pos === -1) break;
      const prefix = text.slice(Math.max(0, pos - 6), pos);
      if (!FAILURE_NEGATION_PREFIXES.some((neg) => prefix.includes(neg))) {
        return phrase;
      }
      start = pos + phrase.length;
    }
  }
  return null;
}

export function checkFailureRetentionContract(lines: readonly string[]): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const { fences, quotes } = computeLineContextFlags(lines);
  for (let i = 0; i < lines.length; i += 1) {
    if (fences[i] || quotes[i]) continue;
    if ((lines[i] ?? "").includes(FAILURE_UNDECLARED)) {
      issues.push(
        makeIssue(
          "STYLE021",
          "error",
          i + 1,
          `发现未闭合失败保留占位：${FAILURE_UNDECLARED}`,
          "在 Design/PRD 中补齐明确失败保留行为（回滚范围与用户提示），移除未声明占位",
        ),
      );
    }
  }
  for (const tbl of iterLintTables(lines, fences, quotes)) {
    const failCols: number[] = [];
    for (let c = 0; c < tbl.headers.length; c += 1) {
      if (cleanCellLabel(tbl.headers[c] ?? "").includes("失败保留")) {
        failCols.push(c);
      }
    }
    if (failCols.length === 0) continue;
    for (const row of tbl.rows) {
      for (const cidx of failCols) {
        const cell = row.cells[cidx];
        if (cell === undefined) continue;
        const hit = findUnnegatedSideEffect(cell);
        if (hit) {
          issues.push(
            makeIssue(
              "STYLE021",
              "warning",
              row.line,
              `失败保留列疑似误填成功副作用：“${hit}”`,
              "失败保留应描述回滚与保留原状态，不应包含成功流转或成功通知副作用",
            ),
          );
        }
      }
    }
  }
  const failLineRe = /^\s*(?:[-*]\s*)?(?:\*\*)?失败保留(?:\*\*)?\s*[:：]\s*(.+)$/;
  for (let i = 0; i < lines.length; i += 1) {
    if (fences[i] || quotes[i]) continue;
    const m = failLineRe.exec(lines[i] ?? "");
    if (!m || !m[1]) continue;
    const hit = findUnnegatedSideEffect(m[1]);
    if (hit) {
      issues.push(
        makeIssue(
          "STYLE021",
          "warning",
          i + 1,
          `失败保留行疑似误填成功副作用：“${hit}”`,
          "失败保留应描述回滚与保留原状态，不应包含成功流转或成功通知副作用",
        ),
      );
    }
  }
  return issues;
}

export function checkAcceptanceTraceLeaks(lines: readonly string[]): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const content = lines.join("\n");
  const headings = parseHeadings(content);
  const { fences, quotes } = computeLineContextFlags(lines);
  const strippedContent = content.replace(
    /<!--\s*(?:verif-refs|ir-refs|prose:begin|prose:end|bound:begin|bound:end|scaffold:begin|scaffold:end|scaffold:optional:begin|scaffold:optional:end|slot:begin|slot:end)\b[^\n]*?-->/g,
    "",
  );
  const visibleLines = splitLines(strippedContent);

  for (let idx = 0; idx < headings.length; idx += 1) {
    const h = headings[idx];
    if (!h || (h.level !== 4 && h.level !== 5 && h.level !== 6)) continue;
    if (normalizeHeadingTitle(h.title) !== "验收场景") continue;
    let secEnd = lines.length + 1;
    for (let j = idx + 1; j < headings.length; j += 1) {
      const nh = headings[j];
      if (nh && nh.level <= h.level) {
        secEnd = nh.line;
        break;
      }
    }
    for (let k = h.line; k < secEnd - 1; k += 1) {
      if (fences[k] || quotes[k]) continue;
      const line = visibleLines[k] ?? "";
      if (!line.trim()) continue;
      const mErr = ACCEPTANCE_ERROR_RE.exec(line);
      if (mErr) {
        issues.push(
          makeIssue(
            "STYLE022",
            "error",
            k + 1,
            `验收场景残留内部追溯标识或验证包路径：“${mErr[0]}”`,
            "将验收条件直接改写为可独立验收的业务输入与预期输出，移除规则 ID 与验证包路径",
          ),
        );
        continue;
      }
      const mWarn = ACCEPTANCE_WARN_RE.exec(line);
      if (mWarn) {
        issues.push(
          makeIssue(
            "STYLE022",
            "warning",
            k + 1,
            `验收场景疑似残留规则编码：“${mWarn[0]}”`,
            "若为内部规则编码请改为自然业务描述；如属合法业务单号可忽略",
          ),
        );
      }
    }
  }
  return issues;
}

function hasCompoundNaming(candidate: string, officialNames: ReadonlySet<string>): boolean {
  const cleaned = candidate.replace(/[（(][^）)]*[）)]/g, "").replace(/[`*]+/g, "").trim();
  if (!cleaned || officialNames.has(cleaned)) return false;
  let scrubbed = cleaned;
  for (const word of COMPOUND_NON_CONJ_WORDS) {
    scrubbed = scrubbed.replaceAll(word, " ");
  }
  return COMPOUND_NAME_RE.test(scrubbed);
}

export function checkCompoundNaming(
  lines: readonly string[],
  officialNames?: ReadonlySet<string> | null,
): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const official: ReadonlySet<string> = officialNames ?? new Set();
  const headings = parseHeadings(lines.join("\n"));
  const { fences, quotes, scafRo } = computeLineContextFlags(lines);

  for (const h of headings) {
    if (h.level < 2) continue;
    const idx0 = h.line - 1;
    if (fences[idx0] || quotes[idx0] || scafRo[idx0]) continue;
    const norm = normalizeHeadingTitle(h.title);
    if (hasCompoundNaming(norm, official)) {
      issues.push(
        makeIssue(
          "STYLE023",
          "warning",
          h.line,
          `标题出现“与/及/和”拼名：“${norm}”`,
          "优先使用单一核心业务名，避免在结构化标题中拼接两个概念",
        ),
      );
    }
  }

  const stateRanges: Array<readonly [number, number]> = [];
  for (let idx = 0; idx < headings.length; idx += 1) {
    const h = headings[idx];
    if (!h || normalizeHeadingTitle(h.title) !== "核心状态流转") continue;
    let secEnd = lines.length + 1;
    for (let j = idx + 1; j < headings.length; j += 1) {
      const nh = headings[j];
      if (nh && nh.level <= h.level) {
        secEnd = nh.line;
        break;
      }
    }
    stateRanges.push([h.line, secEnd]);
  }

  for (const tbl of iterLintTables(lines, fences, quotes)) {
    if (!scafRo[tbl.headerLine - 1]) {
      for (const col of tbl.headers) {
        if (hasCompoundNaming(col, official)) {
          issues.push(
            makeIssue(
              "STYLE023",
              "warning",
              tbl.headerLine,
              `表头出现“与/及/和”拼名：“${col}”`,
              "拆分为独立列或改为单一业务列名",
            ),
          );
        }
      }
    }
    if (inRanges(tbl.headerLine, stateRanges)) {
      const cleanedHeaders = tbl.headers.map(cleanCellLabel);
      if (
        cleanedHeaders.some((c) => TRANSITION_TABLE_SIGNALS.has(c)) &&
        cleanedHeaders[0] === "状态"
      ) {
        for (const row of tbl.rows) {
          if (scafRo[row.line - 1] || !row.cells[0]) continue;
          if (hasCompoundNaming(row.cells[0], official)) {
            issues.push(
              makeIssue(
                "STYLE023",
                "warning",
                row.line,
                `状态名出现“与/及/和”拼名：“${row.cells[0]}”`,
                "保持状态名单一明确，避免把两个状态拼成一项",
              ),
            );
          }
        }
      }
    }
  }

  const boldKeyRe = /^\s*[-*]\s*\*\*([^*]+?)\*\*\s*[:：]/;
  for (let i = 0; i < lines.length; i += 1) {
    if (fences[i] || quotes[i] || scafRo[i]) continue;
    const m = boldKeyRe.exec(lines[i] ?? "");
    if (m && m[1] && hasCompoundNaming(m[1], official)) {
      issues.push(
        makeIssue(
          "STYLE023",
          "warning",
          i + 1,
          `导语键名出现“与/及/和”拼名：“${m[1]}”`,
          "拆分为独立键值项或改为单一属性名",
        ),
      );
    }
  }
  return issues;
}
