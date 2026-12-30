/**
 * prd-consistency-check PRD 字段表与正文白名单字段提取核心。
 */

import {
  splitLines,
  stripCodeBlocks,
  stripHeadingNumber,
  type MarkdownHeading,
  type MarkdownTable,
} from "../../lib/index.ts";
import { titleMatches } from "./sections-core.ts";
import {
  STRUCTURE_CONTAINER_HEADINGS,
  cleanObjectName,
  escapeRegExp,
  looksLikeEnumDeclaration,
  normalizeIndexedValue,
  parseEnumValues,
  splitFieldTokens,
  type PrdFieldRecord,
} from "./types-core.ts";

const OBJECT_CONTAINERS: ReadonlySet<string> = new Set([
  ...STRUCTURE_CONTAINER_HEADINGS,
  "功能概述",
  "对象关系",
  "字段定义",
  "字段清单",
  "字段列表",
  "数据字典",
  "数据项定义",
  "业务规则",
  "状态与规则",
  "状态与业务规则",
  "状态机",
  "状态定义",
  "状态流转",
]);

const PROSE_DEFINITION_VERBS: readonly string[] = [
  "取", "按", "由", "以", "为", "是", "指", "显示", "展示", "保留", "统计", "计算",
  "默认", "固定", "不得", "只允许", "须", "应", "等于", "四舍五入", "生成",
  "写入", "读取", "置为", "沿用", "继承", "合计", "汇总", "扣减", "记录",
  "包含", "包括", "表示", "维护", "填写", "录入",
];
const PROSE_PLACEHOLDERS: readonly string[] = [
  "按需", "按实际", "按业务", "视情况", "暂无", "待定", "待补充", "待确认口径",
  "见原型", "详见原型", "详见", "见上文", "同上", "见附件",
];
const PROSE_LINKERS: readonly string[] = ["以及", "等", "和", "与", "及", "的", "均", "都"];
const PROSE_CLAUSE_PREFIXES: readonly string[] = [
  "其中", "本页", "该页", "上述", "以上", "全部", "所有", "各", "每", "该", "此", "本",
  "以及", "与", "和", "及", "均", "都",
];
const PROSE_WINDOW = 24;
const PROSE_SENTENCE_END = "。！？；";

export function objectContextForLine(
  headings: readonly MarkdownHeading[],
  line: number,
  fallback = "",
): string {
  const candidates = headings.filter(
    (h) => h.line <= line && stripHeadingNumber(h.title).trim().length > 0,
  );
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const h = candidates[i];
    if (!h) continue;
    const title = stripHeadingNumber(h.title).trim();
    if ([...OBJECT_CONTAINERS].some((name) => titleMatches(title, name))) continue;
    return cleanObjectName(title);
  }
  return cleanObjectName(fallback);
}

function lstripChars(text: string, chars: string): string {
  let i = 0;
  while (i < text.length && chars.includes(text[i] ?? "")) i += 1;
  return text.slice(i);
}

function proseClauseStart(bodyText: string, pos: number): boolean {
  if (pos === 0) return true;
  const prev = bodyText[pos - 1] ?? "";
  if ("。！？；，、：:（(）)\n".includes(prev)) return true;
  const prefixSlice = bodyText.slice(0, pos);
  return PROSE_CLAUSE_PREFIXES.some((p) => prefixSlice.endsWith(p));
}

function prosePredicate(rawWindow: string): boolean {
  let window = lstripChars(rawWindow, "：:，,、；;（( ）)");
  let guard = 0;
  while (window && guard < 6) {
    guard += 1;
    let stripped = false;
    for (const linker of PROSE_LINKERS) {
      if (window.startsWith(linker)) {
        window = lstripChars(window.slice(linker.length), "：:，,、；;（( ）)");
        stripped = true;
        break;
      }
    }
    if (!stripped) break;
  }
  if (!window) return false;
  if (PROSE_PLACEHOLDERS.some((m) => window.startsWith(m))) return false;
  if (PROSE_DEFINITION_VERBS.some((v) => window.startsWith(v))) return true;
  const limit = Math.min(window.length, 12);
  for (let idx = 0; idx < limit; idx += 1) {
    const rest = window.slice(idx);
    for (const linker of PROSE_LINKERS) {
      if (!rest.startsWith(linker)) continue;
      const tail = lstripChars(rest.slice(linker.length), "：:，,、；;（( ）");
      if (!tail) break;
      if (PROSE_PLACEHOLDERS.some((m) => tail.startsWith(m))) break;
      if (PROSE_DEFINITION_VERBS.some((v) => tail.startsWith(v))) return true;
      break;
    }
  }
  return false;
}

export function proseMentions(bodyText: string, normName: string): boolean {
  let start = 0;
  while (true) {
    const pos = bodyText.indexOf(normName, start);
    if (pos < 0) return false;
    const end = pos + normName.length;
    start = pos + 1;
    if (!proseClauseStart(bodyText, pos)) continue;
    let window = bodyText.slice(end, end + PROSE_WINDOW);
    let cut = -1;
    for (const mark of PROSE_SENTENCE_END) {
      const idx = window.indexOf(mark);
      if (idx >= 0 && (cut < 0 || idx < cut)) cut = idx;
    }
    if (cut === 0) continue;
    if (cut > 0) window = window.slice(0, cut);
    if (prosePredicate(window)) return true;
  }
}

export function bodyWhitelistFields(
  content: string,
  tableFields: readonly PrdFieldRecord[],
  knownFields: ReadonlySet<string>,
): PrdFieldRecord[] {
  const matchedNames = new Set(
    tableFields.map((f) => normalizeIndexedValue(f.name)).filter(Boolean),
  );
  const proseLines: string[] = [];
  for (const line of splitLines(stripCodeBlocks(content))) {
    const stripped = line.trim();
    if (!stripped) continue;
    if (stripped.startsWith("#") || stripped.startsWith("|") || stripped.startsWith("```")) continue;
    if (/^\s*(?:[-*]\s*|>\s*)?\*\*[^*]+\*\*\s*[：:]/.test(stripped)) continue;
    proseLines.push(stripped);
  }
  const bodyText = proseLines.join("\n").replace(/\s+/g, "");
  if (!bodyText) return [];
  const hits: PrdFieldRecord[] = [];
  for (const rawName of [...knownFields].sort()) {
    const normName = normalizeIndexedValue(rawName);
    if (!normName || normName.length < 2 || matchedNames.has(normName)) continue;
    if (!proseMentions(bodyText, normName)) continue;
    matchedNames.add(normName);
    hits.push({
      name: rawName,
      object: "",
      line: null,
      type: "",
      required: null,
      has_required_column: false,
      constraints: "",
      length: "",
      default: "",
      format: "",
      source: "body_whitelist",
      description: "",
      combined_text: "",
      enum_values: [],
      body_whitelist: true,
    });
  }
  return hits;
}

function findHeaderIdx(
  headers: readonly string[],
  tokens: readonly string[],
  exclude: readonly string[] = [],
): number | null {
  for (let i = 0; i < headers.length; i += 1) {
    const h = headers[i] ?? "";
    if (tokens.some((t) => h.includes(t)) && !exclude.some((ex) => h.includes(ex))) {
      return i;
    }
  }
  return null;
}

function cellAt(row: readonly string[], idx: number | null): string {
  return idx !== null && idx < row.length ? (row[idx] ?? "").trim() : "";
}

function labeledValue(raw: string, labels: readonly string[]): string {
  if (!raw) return "";
  const pat = labels.map(escapeRegExp).join("|");
  const m = new RegExp(`(?:${pat})\\s*(?:[：:]|≤|≥|<=|>=|<|>)\\s*([^；;\\n]+)`).exec(raw);
  return m && m[1] ? m[1].trim() : "";
}

export function extractPrdFields(
  headings: readonly MarkdownHeading[],
  tables: readonly MarkdownTable[],
  content: string,
  options: {
    readonly knownFields?: ReadonlySet<string> | null;
    readonly warnings?: Array<Record<string, unknown>> | null;
  } = {},
): PrdFieldRecord[] {
  const fields: PrdFieldRecord[] = [];
  const knownFields = options.knownFields ?? null;
  const warnings = options.warnings ?? null;

  for (const table of tables) {
    const headers = table.headers;
    if (headers.length === 0 || !headers.join("|").includes("字段")) continue;
    const nameIdx = findHeaderIdx(headers, ["字段"], ["字段权限"]);
    if (nameIdx === null) continue;
    const typeIdx = findHeaderIdx(headers, ["类型"]);
    const descIdx = findHeaderIdx(headers, ["说明", "含义", "用途", "展示规则", "口径", "校验"]);
    if (typeIdx === null && descIdx === null) {
      if (warnings) {
        warnings.push({
          code: "field_table_uncollectable",
          line: table.lineOffset,
          headers: [...headers],
          message: "字段表缺少类型、说明、口径或校验列，检查器无法采集；请补一列可采集表头。",
        });
      }
      continue;
    }
    const reqIdx = findHeaderIdx(headers, ["必填"]);
    const constraintIdx = findHeaderIdx(headers, ["取值约束", "约束", "规则", "枚举", "计算口径"]);
    const lengthIdx = findHeaderIdx(headers, ["长度"]);
    const defaultIdx = findHeaderIdx(headers, ["默认值", "默认"]);
    const formatIdx = findHeaderIdx(headers, ["格式"]);
    const sourceIdx = findHeaderIdx(headers, ["业务来源", "来源"]);
    const objectName = objectContextForLine(headings, table.lineOffset, table.sectionTitle);

    for (const row of table.rows) {
      if (row.length === 0) continue;
      const rawName = cellAt(row, nameIdx);
      if (!rawName || rawName === "---" || rawName === "字段") continue;
      const normRaw = normalizeIndexedValue(rawName);
      let isKnownWhole = false;
      if (knownFields) {
        if (knownFields.has(rawName) || knownFields.has(rawName.replaceAll("/", ""))) {
          isKnownWhole = true;
        } else if (knownFields.has(normRaw) || knownFields.has(normRaw.replaceAll("/", ""))) {
          isKnownWhole = true;
        }
      }
      const nameTokens = isKnownWhole ? [rawName] : splitFieldTokens(rawName);
      if (nameTokens.length === 0) continue;
      const merged = nameTokens.length > 1;
      const reqCell = cellAt(row, reqIdx);
      const required: boolean | null = reqCell === "是" ? true : reqCell === "否" ? false : null;
      const fieldType = cellAt(row, typeIdx);
      const constraintText = cellAt(row, constraintIdx);
      const description = cellAt(row, descIdx);
      const length = cellAt(row, lengthIdx) || labeledValue(constraintText, ["最大长度", "长度", "字符数"]);
      const fieldFormat = cellAt(row, formatIdx) || labeledValue(constraintText, ["格式"]);
      const def =
        defaultIdx !== null
          ? cellAt(row, defaultIdx)
          : labeledValue(constraintText, ["默认值", "默认"]) || labeledValue(description, ["默认值", "默认"]);
      const source =
        sourceIdx !== null
          ? cellAt(row, sourceIdx)
          : labeledValue(constraintText, ["业务来源", "来源"]) || labeledValue(description, ["业务来源", "来源"]);
      const combinedText = [constraintText, length, fieldFormat, def, source, description]
        .filter(Boolean)
        .join("；");
      let enumValues: string[] = [];
      if (fieldType.toLowerCase().includes("enum") || fieldType.includes("枚举")) {
        if (looksLikeEnumDeclaration(fieldType)) enumValues = parseEnumValues(fieldType);
        if (enumValues.length === 0) enumValues = parseEnumValues(constraintText);
        if (enumValues.length === 0) enumValues = parseEnumValues(description);
      }
      for (const name of nameTokens) {
        fields.push({
          name,
          object: objectName,
          line: table.lineOffset,
          type: fieldType,
          required,
          has_required_column: reqIdx !== null,
          constraints: constraintText,
          length,
          default: def,
          format: fieldFormat,
          source,
          description,
          combined_text: combinedText,
          enum_values: enumValues,
          ...(merged ? { merged_split: true, raw_name: rawName } : {}),
        });
      }
    }
  }
  if (knownFields) {
    fields.push(...bodyWhitelistFields(content, fields, knownFields));
  }
  return fields;
}
