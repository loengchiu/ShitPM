/**
 * Design Index 8+7 状态机解析与闭环校验前端（迁自 scripts/python/design-index.py）。
 */

import { computeFenceFlags, splitLines } from "../../lib/index.ts";
import { headerHas, splitIndexTableRow, tableCell } from "./common.ts";
import {
  extractLegacyStateMachines,
  extractStatesFromPages,
  nearestStateHeading,
  type SmHeadingLite,
  type SmTableLite,
} from "./state-machine-legacy.ts";

export { extractStatesFromPages };

const STATE_TARGET_PLACEHOLDER_RE = /^(?:—|-|无|N\/A|无(?:恢复|下一|后续)?状态机?)$/;
const STATE_KEY_RE = /^[a-z0-9_]+$/;
const MISSING_ROLE_VALUES: ReadonlySet<string> = new Set(["", "—", "-", "无"]);
const QUOTED_STATE_RE = /「([^」]+)」|“([^”]+)”|"([^"]+)"/g;
const CANONICAL_STATE_RE = /「([^」]+)」/g;
const FAILURE_QUOTED_STATE_RE = /(?:回到|进入|置为|退回至|退回|变为|返回|改为|保持|→)\s*(?:“([^”]+)”|"([^"]+)")/g;

export const VALID_LIFECYCLES = ["单向", "循环", "仅枚举"] as const;
export const VALID_EDITABILITY = ["可编辑", "只读", "部分可编辑"] as const;
export const VALID_INITIAL_FLAGS = ["是", "否"] as const;

const VALID_LIFECYCLE_SET: ReadonlySet<string> = new Set(VALID_LIFECYCLES);
const VALID_EDITABILITY_SET: ReadonlySet<string> = new Set(VALID_EDITABILITY);
const VALID_INITIAL_SET: ReadonlySet<string> = new Set(VALID_INITIAL_FLAGS);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseListStates(text: string, declaredStates: ReadonlySet<string>): string[] {
  const quoted: string[] = [];
  const re = new RegExp(QUOTED_STATE_RE.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const val = (m[1] ?? m[2] ?? m[3] ?? "").trim();
    if (val) quoted.push(val);
  }
  if (quoted.length > 0) return quoted;
  if (/[「」“”"]/.test(text) || declaredStates.size === 0) return [];
  const words = text.split(/[、,，/／\s]+|或/).map((w) => w.trim()).filter((w) => w && !STATE_TARGET_PLACEHOLDER_RE.test(w));
  return words.length > 0 && words.every((w) => declaredStates.has(w)) ? words : [];
}

function parseFailureStates(text: string, declaredStates: ReadonlySet<string>): string[] {
  const matches: Array<{ pos: number; state: string }> = [];
  const canonicalRe = new RegExp(CANONICAL_STATE_RE.source, "g");
  let m: RegExpExecArray | null;
  while ((m = canonicalRe.exec(text)) !== null) {
    const s = (m[1] ?? "").trim();
    if (s) matches.push({ pos: m.index, state: s });
  }
  const quotedRe = new RegExp(FAILURE_QUOTED_STATE_RE.source, "g");
  while ((m = quotedRe.exec(text)) !== null) {
    const s = (m[1] ?? m[2] ?? "").trim();
    if (s) matches.push({ pos: m.index, state: s });
  }
  if (declaredStates.size > 0) {
    const sorted = [...declaredStates].filter(Boolean).sort((a, b) => b.length - a.length);
    if (sorted.length > 0) {
      const re = new RegExp(`(?:回到|进入|置为|退回至|退回|变为|返回|改为|保持|→)\\s*(${sorted.map(escapeRegExp).join("|")})(?=$|[\\s，。；、,;!?！？）)\\]])`, "g");
      while ((m = re.exec(text)) !== null) {
        const s = (m[1] ?? "").trim();
        if (s) matches.push({ pos: m.index, state: s });
      }
    }
  }
  matches.sort((a, b) => a.pos - b.pos);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of matches) {
    if (!seen.has(item.state)) { seen.add(item.state); out.push(item.state); }
  }
  return out;
}

export function extractStateMachines(content: string): {
  stateMachines: Record<string, unknown>[];
  errors: Record<string, unknown>[];
} {
  const lines = splitLines(content);
  const fences = computeFenceFlags(lines);
  const headings: SmHeadingLite[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (fences[i]) continue;
    const m = /^(#{1,6})\s+(.+)$/.exec((lines[i] ?? "").trim());
    if (m && m[1] && m[2]) headings.push({ level: m[1].length, title: m[2].trim(), line: i + 1 });
  }

  const tables: SmTableLite[] = [];
  let i = 0;
  while (i < lines.length) {
    if (fences[i]) { i += 1; continue; }
    const line = (lines[i] ?? "").trim();
    if (line.startsWith("|") && line.endsWith("|")) {
      const startLine = i + 1;
      const tableLines = [line];
      i += 1;
      while (i < lines.length && !fences[i]) {
        const cur = (lines[i] ?? "").trim();
        if (!(cur.startsWith("|") && cur.endsWith("|"))) break;
        tableLines.push(cur);
        i += 1;
      }
      if (tableLines.length >= 3) {
        const headers = splitIndexTableRow(tableLines[0] ?? "", false);
        const sep = splitIndexTableRow(tableLines[1] ?? "", false);
        if (headers.length > 0 && sep.length === headers.length && sep.every((s) => /^:?-+:?$/.test(s))) {
          tables.push({ line: startLine, headers, rows: tableLines.slice(2).map((rl) => splitIndexTableRow(rl, false)) });
        }
      }
      continue;
    }
    i += 1;
  }

  const stateTables: SmTableLite[] = [];
  const transitionTables: SmTableLite[] = [];
  const legacyTables: SmTableLite[] = [];
  const errors: Record<string, unknown>[] = [];
  for (const t of tables) {
    const h = t.headers;
    if (headerHas(h, "英文键") && headerHas(h, "生命周期类型") && headerHas(h, "是否终态")) {
      if (!headerHas(h, "所属对象")) {
        errors.push({ code: "missing_state_object_column", message: "8 列状态清单缺少「所属对象」列，无法按对象校验状态机", line: t.line, object: null });
        continue;
      }
      stateTables.push(t);
    } else if (headerHas(h, "动作名") && headerHas(h, "前置状态") && headerHas(h, "目标状态") && headerHas(h, "失败与逆向")) {
      transitionTables.push(t);
    } else {
      legacyTables.push(t);
    }
  }

  const stateObjectsSeen = new Map<string, { line: number; lifecycle: string }>();
  for (const t of stateTables) {
    for (const row of t.rows) {
      const obj = tableCell(t.headers, row, "所属对象");
      if (obj && !stateObjectsSeen.has(obj)) stateObjectsSeen.set(obj, { line: t.line, lifecycle: tableCell(t.headers, row, "生命周期类型") });
    }
  }
  const transitionObjectsSeen = new Map<string, number>();
  for (const t of transitionTables) {
    for (const row of t.rows) {
      const obj = tableCell(t.headers, row, "所属对象");
      if (obj && !transitionObjectsSeen.has(obj)) transitionObjectsSeen.set(obj, t.line);
    }
  }
  for (const [obj, info] of stateObjectsSeen) {
    if (info.lifecycle !== "仅枚举" && !transitionObjectsSeen.has(obj)) {
      errors.push({ code: "missing_transition_table", message: `对象“${obj}”有状态清单，但缺少 7 列流转表；完整模式必须同时提供状态清单与流转表`, line: info.line, object: obj });
    }
  }
  for (const [obj, line] of transitionObjectsSeen) {
    if (!stateObjectsSeen.has(obj)) {
      errors.push({ code: "missing_state_table", message: `对象“${obj}”有流转表，但缺少 8 列状态清单；完整模式必须同时提供状态清单与流转表`, line, object: obj });
    }
  }
  if (stateTables.length === 0 && transitionTables.length === 0) {
    return { stateMachines: extractLegacyStateMachines(legacyTables, headings), errors };
  }

  const objects = new Map<string, { title: string; line: number; states: Record<string, unknown>[]; lifecycles: Set<string>; keys: Map<string, string> }>();
  for (const t of stateTables) {
    const heading = nearestStateHeading(headings, t.line);
    for (let rowIdx = 0; rowIdx < t.rows.length; rowIdx += 1) {
      const row = t.rows[rowIdx] ?? [];
      const rowLine = t.line + 2 + rowIdx;
      const name = tableCell(t.headers, row, "状态名");
      if (!name) continue;
      const obj = tableCell(t.headers, row, "所属对象");
      const key = tableCell(t.headers, row, "英文键");
      const lifecycle = tableCell(t.headers, row, "生命周期类型");
      const initialRaw = tableCell(t.headers, row, "初始状态");
      const editable = tableCell(t.headers, row, "可编辑性");
      const terminalRaw = tableCell(t.headers, row, "是否终态");
      const meaning = tableCell(t.headers, row, "业务含义");
      if (!obj) { errors.push({ code: "missing_state_object_column", message: `状态“${name}”缺少所属对象`, line: rowLine, object: null }); continue; }
      if (!VALID_LIFECYCLE_SET.has(lifecycle)) errors.push({ code: "invalid_lifecycle_type", message: `对象“${obj}”的生命周期类型“${lifecycle}”非法，只允许 ${VALID_LIFECYCLES.join("/")}`, line: rowLine, object: obj, value: lifecycle });
      if (!VALID_INITIAL_SET.has(initialRaw)) errors.push({ code: "invalid_initial_flag", message: `状态“${name}”的初始状态“${initialRaw}”非法，只允许 是/否`, line: rowLine, object: obj, state: name, value: initialRaw });
      if (!VALID_EDITABILITY_SET.has(editable)) errors.push({ code: "invalid_editable_value", message: `状态“${name}”的可编辑性“${editable}”非法，只允许 ${VALID_EDITABILITY.join("/")}`, line: rowLine, object: obj, state: name, value: editable });
      if (!STATE_KEY_RE.test(key)) errors.push({ code: "invalid_state_key", message: `状态“${name}”的英文键“${key}”非法，只允许小写字母、数字和下划线`, line: rowLine, object: obj, state: name, key });

      let bucket = objects.get(obj);
      if (!bucket) { bucket = { title: heading ? heading.title : obj, line: t.line, states: [], lifecycles: new Set(), keys: new Map() }; objects.set(obj, bucket); }
      const prevOwner = bucket.keys.get(key);
      if (prevOwner !== undefined && prevOwner !== name) {
        errors.push({ code: "invalid_state_key", message: `对象“${obj}”的英文键“${key}”重复，同一对象内必须唯一`, line: rowLine, object: obj, state: name, key });
      }
      bucket.keys.set(key, name);
      bucket.lifecycles.add(lifecycle);
      const emptyTrans: Record<string, unknown>[] = [];
      bucket.states.push({ name, key, object: obj, lifecycle, initial: initialRaw === "是", terminal: terminalRaw === "是", editable, meaning, is_terminal: terminalRaw === "是", line: rowLine, transitions: emptyTrans });
    }
  }

  const transitionsByObj = new Map<string, Record<string, unknown>[]>();
  for (const t of transitionTables) {
    for (let rowIdx = 0; rowIdx < t.rows.length; rowIdx += 1) {
      const row = t.rows[rowIdx] ?? [];
      const rowLine = t.line + 2 + rowIdx;
      const action = tableCell(t.headers, row, "动作名");
      const obj = tableCell(t.headers, row, "所属对象");
      if (!action || !obj) continue;
      const bucket = objects.get(obj);
      const declared = new Set(bucket ? bucket.states.map((s) => String(s["name"] ?? "")).filter(Boolean) : []);
      const fromStates = parseListStates(tableCell(t.headers, row, "前置状态"), declared);
      const toStates = parseListStates(tableCell(t.headers, row, "目标状态"), declared);
      const failureStates = parseFailureStates(tableCell(t.headers, row, "失败与逆向"), declared);
      const operator = tableCell(t.headers, row, "执行角色");
      const trans: Record<string, unknown> = { trigger: action, action, object: obj, from: fromStates.join("、"), to: toStates.join("、"), from_states: fromStates, to_states: toStates, operator, condition: tableCell(t.headers, row, "前置条件与副作用"), failure: tableCell(t.headers, row, "失败与逆向"), failure_states: failureStates, line: rowLine };
      if (MISSING_ROLE_VALUES.has(operator)) errors.push({ code: "missing_transition_role", message: `迁移“${action}”缺少执行角色，必须写清执行角色；系统动作写“系统”`, line: rowLine, object: obj, action, value: operator });
      let list = transitionsByObj.get(obj);
      if (!list) { list = []; transitionsByObj.set(obj, list); }
      list.push(trans);
    }
  }

  const machines: Record<string, unknown>[] = [];
  const enumStates = new Map<string, Set<string>>();
  for (const [obj, bucket] of objects) {
    const transitions = transitionsByObj.get(obj) ?? [];
    const stateNames = new Set(bucket.states.map((s) => String(s["name"] ?? "")));
    const lifecycles = [...bucket.lifecycles].filter((v) => VALID_LIFECYCLE_SET.has(v)).sort();
    if (lifecycles.length > 1) errors.push({ code: "inconsistent_object_lifecycle", message: `对象“${obj}”的状态写了多个生命周期类型：${lifecycles.join("、")}`, line: bucket.line, object: obj, values: lifecycles });
    const lifecycle = lifecycles[0] ?? "";
    if (lifecycle === "仅枚举") {
      for (const st of bucket.states) {
        const sname = String(st["name"] ?? "");
        let owners = enumStates.get(sname);
        if (!owners) { owners = new Set(); enumStates.set(sname, owners); }
        owners.add(obj);
      }
    }
    for (const st of bucket.states) {
      const sname = String(st["name"] ?? "");
      const outgoing = transitions.filter((tr) => Array.isArray(tr["from_states"]) && tr["from_states"].includes(sname));
      st["transitions"] = outgoing;
      if (lifecycle === "仅枚举") continue;
      if (st["terminal"] && outgoing.length > 0) errors.push({ code: "terminal_with_outgoing", message: `终态“${sname}”仍有出边，终态不能再流转`, line: st["line"], object: obj, state: sname });
      if (!st["terminal"] && outgoing.length === 0) errors.push({ code: "non_terminal_without_outgoing", message: `非终态“${sname}”没有出边，状态机悬空`, line: st["line"], object: obj, state: sname });
    }
    for (const st of bucket.states) {
      if (st["initial"] || lifecycle === "仅枚举") continue;
      const sname = String(st["name"] ?? "");
      if (!transitions.some((tr) => Array.isArray(tr["to_states"]) && tr["to_states"].includes(sname))) {
        errors.push({ code: "non_initial_state_unreachable", message: `非初始状态“${sname}”没有任何入边，无法到达`, line: st["line"], object: obj, state: sname });
      }
    }
    if (lifecycle === "单向" && !bucket.states.some((s) => Boolean(s["terminal"]))) {
      errors.push({ code: "missing_terminal_for_oneway", message: `单向对象“${obj}”没有任何终态`, line: bucket.line, object: obj });
    }
    for (const tr of transitions) {
      for (const [label, key] of [["前置状态", "from_states"], ["目标状态", "to_states"]] as const) {
        const refs = tr[key];
        if (Array.isArray(refs)) {
          for (const ref of refs) {
            if (typeof ref === "string" && !stateNames.has(ref)) errors.push({ code: "unknown_state", message: `${label}引用了对象“${obj}”不存在状态“${ref}”`, line: tr["line"], object: obj, state: ref });
          }
        }
      }
      const fRefs = tr["failure_states"];
      if (Array.isArray(fRefs)) {
        for (const ref of fRefs) {
          if (typeof ref === "string" && !stateNames.has(ref)) errors.push({ code: "invalid_failure_reference", message: `失败与逆向引用了对象“${obj}”不存在状态“${ref}”`, line: tr["line"], object: obj, state: ref });
        }
      }
    }
    machines.push({ entity: obj, title: bucket.title, line: bucket.line, states: bucket.states, transitions, legacy_state_table: false });
  }

  for (const list of transitionsByObj.values()) {
    for (const tr of list) {
      const refs = [...(Array.isArray(tr["from_states"]) ? tr["from_states"] : []), ...(Array.isArray(tr["to_states"]) ? tr["to_states"] : [])];
      for (const ref of refs) {
        if (typeof ref === "string" && enumStates.get(ref)?.has(String(tr["object"] ?? ""))) {
          errors.push({ code: "enum_object_in_transition", message: `仅枚举对象“${String(tr["object"])}”的状态“${ref}”出现在流转表中`, line: tr["line"], object: tr["object"], state: ref });
        }
      }
    }
  }
  machines.push(...extractLegacyStateMachines(legacyTables, headings));
  return { stateMachines: machines, errors };
}
