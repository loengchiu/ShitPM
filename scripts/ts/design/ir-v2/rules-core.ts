/**
 * Design IR v2 规则底账抽取与未覆盖结构化口径探测核心（迁自 scripts/python/ir_v2_extract.py）。
 *
 * 闭环体检第 2 批缺陷：
 * - 支持有序列表规则定义（如 `1. R-ORD-01：...` / `1) BR-01：...`）与有序列表口径行，
 *   防止有序列表规则变动在规则抽取与语义指纹计算中静默漏检。
 */

import type { DesignFileType, IrRule } from "../../ir/ir-v2.ts";
import { computeFenceFlags, parseTables, splitLines } from "../../lib/index.ts";

export const RULE_ID_PATTERN = "[A-Z][A-Z0-9_]*(?:-[A-Z0-9_]+)+";
export const RULE_ID_RE = new RegExp(`^${RULE_ID_PATTERN}$`);
export const RULE_DEFINITION_RE = new RegExp(`(?<!见)规则\\s+(${RULE_ID_PATTERN})\\s*[：:]\\s*(.+?)\\s*$`);
/** 同时兼容无序列表（`-`/`*`/`+`）与有序列表（`1.`/`1)`/`1、`）。 */
export const RULE_BARE_DEFINITION_RE = new RegExp(
  `^\\s*(?:[-*+]|\\d+[.．)）、])\\s+\`?\\*?\\*?(${RULE_ID_PATTERN})\`?\\*?\\*?\\s*[：:]\\s*(.+?)\\s*$`,
);
/** 同时兼容无序与有序列表的 `key：value` 口径行。 */
export const KEY_VALUE_LIST_RE = /^\s*(?:[-*+]|\d+[.．)）、])\s+(?:`|\*\*|__)?([^：:\n]{1,40})(?:`|\*\*|__)?[：:]\s*(\S.+)$/;

function defaultLayer(fileType: string): string {
  if (fileType === "system") {
    return "系统级基线";
  }
  if (fileType === "contract") {
    return "跨模块契约";
  }
  return "模块设计";
}

/** 抽取 4 列标准规则表 + 3.4.0 权威规则定义（含无序与有序列表写法）。 */
export function extractRules(
  content: string,
  fileId: string,
  filePath: string,
  fileType: DesignFileType | string,
): IrRule[] {
  const rules: IrRule[] = [];
  const seenIds = new Set<string>();
  const layerDefault = defaultLayer(fileType);

  const lines = splitLines(content);
  const fences = computeFenceFlags(lines);
  const tables = parseTables(content);
  const tableLines = new Set<number>();

  for (const tbl of tables) {
    for (let ln = tbl.lineOffset; ln <= tbl.endLine; ln += 1) {
      tableLines.add(ln);
    }
    const firstHeader = tbl.headers[0] ?? "";
    if (!firstHeader.includes("规则")) {
      continue;
    }
    const isFourCol = tbl.headers.length >= 4 && (tbl.headers[1] ?? "").includes("归属层");
    for (let idx = 0; idx < tbl.rows.length; idx += 1) {
      const cells = tbl.rows[idx] ?? [];
      const lineNo = tbl.lineOffset + 2 + idx;
      const ruleId = (cells[0] ?? "").trim().replace(/^[`*_ ]+|[`*_ ]+$/g, "");
      if (!RULE_ID_RE.test(ruleId) || seenIds.has(ruleId)) {
        continue;
      }
      let layer = layerDefault;
      let statement = "";
      let targets = "";
      if (isFourCol) {
        layer = (cells[1] ?? "").trim() || layerDefault;
        statement = (cells[2] ?? "").trim();
        targets = (cells[3] ?? "").trim();
      } else {
        statement = cells.slice(1).map((c) => c.trim()).filter(Boolean).join(" ");
      }
      if (!statement || statement.startsWith("见规则")) {
        continue;
      }
      seenIds.add(ruleId);
      rules.push({
        id: ruleId,
        layer,
        statement,
        targets,
        file_id: fileId,
        path: filePath,
        line: lineNo,
      });
    }
  }

  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1;
    if (fences[i] || tableLines.has(lineNo)) {
      continue;
    }
    const raw = lines[i] ?? "";
    const mBare = RULE_BARE_DEFINITION_RE.exec(raw);
    if (mBare && mBare[1] && mBare[2]) {
      const ruleId = mBare[1];
      const body = mBare[2].trim();
      if (body && !body.startsWith("见规则") && !seenIds.has(ruleId)) {
        seenIds.add(ruleId);
        rules.push({
          id: ruleId,
          layer: layerDefault,
          statement: body,
          targets: "",
          file_id: fileId,
          path: filePath,
          line: lineNo,
        });
      }
      continue;
    }
    const mInline = RULE_DEFINITION_RE.exec(raw);
    if (mInline && mInline[1] && mInline[2]) {
      const ruleId = mInline[1];
      const body = mInline[2].trim();
      if (body && !body.startsWith("见规则") && !seenIds.has(ruleId)) {
        seenIds.add(ruleId);
        rules.push({
          id: ruleId,
          layer: layerDefault,
          statement: body,
          targets: "",
          file_id: fileId,
          path: filePath,
          line: lineNo,
        });
      }
    }
  }

  return rules;
}

function isParsedStructuredTable(headers: readonly string[], rows: readonly (readonly string[])[]): boolean {
  const hSet = new Set(headers.map((h) => h.trim()));
  if (hSet.has("英文键") && hSet.has("生命周期类型") && hSet.has("是否终态")) {
    return true;
  }
  if (
    hSet.has("动作名") &&
    hSet.has("前置状态") &&
    hSet.has("目标状态") &&
    hSet.has("失败与逆向")
  ) {
    return true;
  }
  if (headers.some((h) => h.includes("规范词") || h.includes("禁用别名"))) {
    return true;
  }
  const firstHeader = headers[0] ?? "";
  if (firstHeader.includes("规则") && rows.length > 0) {
    const nonEmpty = rows
      .map((r) => (r[0] ?? "").trim().replace(/^[`*_ ]+|[`*_ ]+$/g, ""))
      .filter(Boolean);
    if (nonEmpty.length > 0 && nonEmpty.every((cell) => RULE_ID_RE.test(cell))) {
      return true;
    }
  }
  return false;
}

/**
 * 保守探测 `system` / `contract` 文件是否存在未纳入结构化抽取的口径内容。
 * 若存在，调用方回退整文件 `file_sha256`，不写入 `file_semantic_sha256`。
 */
export function hasUncoveredStructuredContent(content: string, fileType: string): boolean {
  if (fileType !== "system" && fileType !== "contract") {
    return false;
  }
  const parsedTableLines = new Set<number>();
  for (const tbl of parseTables(content)) {
    if (isParsedStructuredTable(tbl.headers, tbl.rows)) {
      for (let ln = tbl.lineOffset; ln <= tbl.endLine; ln += 1) {
        parsedTableLines.add(ln);
      }
      continue;
    }
    if (tbl.rows.some((row) => row.some((c) => c.trim().length > 0))) {
      return true;
    }
  }

  const lines = splitLines(content);
  const fences = computeFenceFlags(lines);
  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1;
    if (fences[i] || parsedTableLines.has(lineNo)) {
      continue;
    }
    const raw = lines[i] ?? "";
    if (RULE_BARE_DEFINITION_RE.test(raw) || RULE_DEFINITION_RE.test(raw)) {
      continue;
    }
    if (KEY_VALUE_LIST_RE.test(raw)) {
      return true;
    }
  }
  return false;
}
