/**
 * 旧 6 列状态机兼容解析与页面「主要状态」属性状态提取（自 state-machine-parser.ts 拆分）。
 */

import { isPlainRecord } from "../../lib/index.ts";

export interface SmHeadingLite {
  readonly level: number;
  readonly title: string;
  readonly line: number;
}

export interface SmTableLite {
  readonly line: number;
  readonly headers: string[];
  readonly rows: string[][];
}

const SM_KEYWORD_RE = /(?:状态机|生命周期|状态流转)/;
const STATE_TARGET_PLACEHOLDER_RE = /^(?:—|-|无|N\/A|无(?:恢复|下一|后续)?状态机?)$/;

const NON_STATE_PROSE_KEYWORDS = [
  "状态操作按", "状态系统自动判定", "状态按", "保存触发", "展示态由",
  "借阅记录按", "资料状态按", "签署记录按", "检查项状态为", "条目状态为",
  "用户状态为", "角色状态为", "流程状态为", "公告状态为", "机构状态为", "仅展示已发布公告",
] as const;

export function nearestStateHeading(headings: readonly SmHeadingLite[], tableLine: number): SmHeadingLite | null {
  const sorted = [...headings].sort((a, b) => b.line - a.line);
  let nearest: SmHeadingLite | null = null;
  for (const head of sorted) {
    if (head.line >= tableLine) continue;
    if (head.level <= 2) break;
    if ((head.level === 3 || head.level === 4) && SM_KEYWORD_RE.test(head.title)) return head;
    if ((head.level === 3 || head.level === 4) && nearest === null) nearest = head;
  }
  return nearest;
}

function machineName(heading: SmHeadingLite | null): string {
  const entityName = heading ? heading.title : "未命名状态机";
  return entityName.replace(/^.*(?:状态机|生命周期|状态流转)[：:]\s*/, "").trim() || entityName;
}

function splitTargetStates(raw: string): string[] {
  if (!raw) return [];
  return raw
    .trim()
    .replace(/[（(][^）)]*[）)]/g, "")
    .split(/[、，,;；/|｜\s]+|或/)
    .map((p) => p.trim().replace(/^[。；;，,、]+|[。；;，,、]+$/g, ""))
    .filter((tok) => tok && !STATE_TARGET_PLACEHOLDER_RE.test(tok));
}

export function extractLegacyStateMachines(
  tables: readonly SmTableLite[],
  headings: readonly SmHeadingLite[],
): Record<string, unknown>[] {
  const machines: Record<string, unknown>[] = [];
  for (const t of tables) {
    const findCol = (candidates: readonly string[]): number | null => {
      for (let idx = 0; idx < t.headers.length; idx += 1) {
        const col = t.headers[idx] ?? "";
        if (candidates.some((cand) => cand === col || col.includes(cand))) return idx;
      }
      return null;
    };
    const stateCol = findCol(["状态"]);
    const actionCol = findCol(["触发动作", "动作"]);
    const nextCol = findCol(["下一状态"]);
    const opCol = findCol(["操作人", "角色", "操作角色"]);
    const condCol = findCol(["限制条件", "前置条件", "约束"]);
    const meaningCol = findCol(["含义", "说明"]);
    if (stateCol === null || nextCol === null || (actionCol === null && opCol === null)) continue;

    const heading = nearestStateHeading(headings, t.line);
    const entityName = heading ? heading.title : "未命名状态机";
    const cleanName = machineName(heading);
    const statesMap = new Map<string, Record<string, unknown>>();
    const transitions: Record<string, unknown>[] = [];
    let lastFrom = "";

    for (let rowIdx = 0; rowIdx < t.rows.length; rowIdx += 1) {
      const r = t.rows[rowIdx] ?? [];
      const rowLine = t.line + 2 + rowIdx;
      const fromS = (r[stateCol] ?? "").trim() || lastFrom;
      if (fromS) lastFrom = fromS;
      if (!fromS) continue;
      const act = actionCol !== null ? (r[actionCol] ?? "").trim() : "";
      const toS = (r[nextCol] ?? "").trim();
      const op = opCol !== null ? (r[opCol] ?? "").trim() : "";
      const cond = condCol !== null ? (r[condCol] ?? "").trim() : "";
      const meaning = meaningCol !== null ? (r[meaningCol] ?? "").trim() : "";
      const isTerminal = ["—", "-", "", "无"].includes(act) && ["—", "-", "", "无"].includes(toS);

      let existing = statesMap.get(fromS);
      if (!existing) {
        const transList: Record<string, unknown>[] = [];
        existing = { name: fromS, meaning, is_terminal: isTerminal, line: rowLine, transitions: transList };
        statesMap.set(fromS, existing);
      } else {
        if (!existing["meaning"] && meaning) { existing["meaning"] = meaning; existing["line"] = rowLine; }
        if (isTerminal) existing["is_terminal"] = true;
      }
      if (!isTerminal && toS && !["—", "-", "无"].includes(toS)) {
        const trans = { from: fromS, trigger: act, operator: op, to: toS, condition: cond, line: rowLine };
        const stTrans = existing["transitions"];
        if (Array.isArray(stTrans)) stTrans.push(trans);
        transitions.push(trans);
        for (const tok of splitTargetStates(toS)) {
          if (!statesMap.has(tok)) {
            const emptyTrans: Record<string, unknown>[] = [];
            statesMap.set(tok, { name: tok, meaning: "", is_terminal: false, line: rowLine, transitions: emptyTrans });
          }
        }
      }
    }
    if (statesMap.size > 0) {
      machines.push({ entity: cleanName, title: entityName, line: t.line, states: [...statesMap.values()], transitions, legacy_state_table: true });
    }
  }
  return machines;
}

export function extractStatesFromPages(
  pages: readonly Readonly<Record<string, unknown>>[],
): Record<string, unknown>[] {
  const states: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    const attrs = page["attributes"];
    const raw = isPlainRecord(attrs) && typeof attrs["states"] === "string" ? attrs["states"] : "";
    if (/无.{0,6}状态机/.test(raw)) continue;
    for (const part of raw.split(/[,，、/；;|]+/)) {
      const name = part.trim();
      if (!name || name === "无" || name === "无状态机" || name === "不适用" || seen.has(name)) continue;
      if (name.includes("状态机") || name.length > 12 || name.startsWith("无状态机")) continue;
      if ((name.match(/（/g)?.length ?? 0) !== (name.match(/）/g)?.length ?? 0)) continue;
      if ((name.match(/\(/g)?.length ?? 0) !== (name.match(/\)/g)?.length ?? 0)) continue;
      if (NON_STATE_PROSE_KEYWORDS.some((kw) => name.includes(kw))) continue;
      seen.add(name);
      states.push({ name, line: page["line"], page_id: page["id"] });
    }
  }
  return states;
}
