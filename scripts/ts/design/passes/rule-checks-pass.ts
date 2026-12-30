/**
 * Design Index 规则重复定义检测 pass（迁自 scripts/python/design-index.py）。
 *
 * 复用 `ir-v2/rules-core.ts` 规则 ID 正则（含无序与有序列表规则写法）。
 */

import { computeFenceFlags, parseTables, splitLines } from "../../lib/index.ts";
import { addDesignError } from "../frontends/common.ts";
import {
  RULE_BARE_DEFINITION_RE,
  RULE_DEFINITION_RE,
  RULE_ID_RE,
} from "../ir-v2/rules-core.ts";

export interface RuleDefinitionHit {
  readonly line: number;
  readonly ruleId: string;
  readonly body: string;
}

export function iterRuleDefinitions(content: string): RuleDefinitionHit[] {
  const hits: RuleDefinitionHit[] = [];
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
    for (let idx = 0; idx < tbl.rows.length; idx += 1) {
      const cells = tbl.rows[idx] ?? [];
      const ruleId = (cells[0] ?? "").trim().replace(/^[`*_ ]+|[`*_ ]+$/g, "");
      if (!RULE_ID_RE.test(ruleId)) {
        continue;
      }
      const body = cells.slice(1).map((c) => c.trim()).filter(Boolean).join(" ");
      hits.push({ line: tbl.lineOffset + 2 + idx, ruleId, body });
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
      hits.push({ line: lineNo, ruleId: mBare[1], body: mBare[2].trim() });
      continue;
    }
    const mInline = RULE_DEFINITION_RE.exec(raw);
    if (mInline && mInline[1] && mInline[2]) {
      hits.push({ line: lineNo, ruleId: mInline[1], body: mInline[2].trim() });
    }
  }

  return hits;
}

export function checkDuplicateRuleDefinitions(
  content: string,
  errors: Record<string, unknown>[],
  seen: Map<string, { line: number; fileLabel: string }>,
  fileLabel = "",
): void {
  for (const hit of iterRuleDefinitions(content)) {
    if (!hit.body || hit.body.startsWith("见规则")) {
      continue;
    }
    const existing = seen.get(hit.ruleId);
    if (existing) {
      const location = existing.fileLabel
        ? `${existing.fileLabel} 第 ${existing.line} 行`
        : `第 ${existing.line} 行`;
      addDesignError(
        errors,
        "duplicate_rule_definition",
        `规则 ${hit.ruleId} 已在${location}完整定义，此处是第二份全文定义；请改用“见规则 ${hit.ruleId}”引用`,
        { line: hit.line, path: [hit.ruleId] },
      );
    } else {
      seen.set(hit.ruleId, { line: hit.line, fileLabel });
    }
  }
}
