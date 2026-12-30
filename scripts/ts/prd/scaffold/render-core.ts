/**
 * prd-scaffold 基础投影渲染核心（目录、状态表、Mermaid、页头、字段、角色）。
 */

import {
  classifyPrdRole,
  splitHumanApplicableRoles,
  splitPrdRolesRaw,
  splitStandardHumanRoles,
  type PageProjection,
} from "../../design/index.ts";
import { isPlainRecord, resolvePageDisplayName } from "../../lib/index.ts";
import {
  EMPTY_STATE_MARKERS,
  FAILURE_UNDECLARED,
  cleanCell,
  moduleName,
  pageCollisionKeys,
  splitValues,
  type ScaffoldContext,
  type ScaffoldWarning,
} from "./types-core.ts";

export interface TransitionRow {
  readonly from: string;
  readonly action: string;
  readonly role: string;
  readonly condition: string;
  readonly to: string;
  readonly failure: string;
  readonly object: string;
}

export function docMeta(
  context: ScaffoldContext,
  moduleIds?: ReadonlySet<string> | null,
  stripPrefix = true,
): string {
  const modules = moduleIds
    ? context.allModules.filter((entry) => moduleIds.has(String(entry["id"] ?? "")))
    : context.modules;
  const pages = moduleIds
    ? context.allPages.filter((page) => moduleIds.has(String(page["source_file_id"] ?? "")))
    : context.pages;
  const colliding = pageCollisionKeys(context);
  const lines = ["### 模块导览", ""];
  for (const entry of modules) {
    const modId = String(entry["id"] ?? "");
    const names = pages
      .filter((page) => String(page["source_file_id"] ?? "") === modId)
      .map((page) => resolvePageDisplayName(String(page["name"] ?? ""), modId, colliding, stripPrefix));
    lines.push(`- ${moduleName(entry)}：${names.length > 0 ? names.join("、") : "暂无页面"}`);
  }
  return lines.join("\n");
}

export function stateDictionaryTable(machines: readonly Record<string, unknown>[]): string[] {
  const lines = [
    "| 状态名 | 英文键 | 所属对象 | 生命周期类型 | 初始状态 | 业务含义 | 可编辑性 | 是否终态 |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const machine of machines) {
    const states = Array.isArray(machine["states"]) ? machine["states"] : [];
    for (const state of states) {
      if (!isPlainRecord(state)) continue;
      lines.push(
        `| ${[
          cleanCell(state["name"]),
          cleanCell(state["key"]),
          cleanCell(state["object"]),
          cleanCell(state["lifecycle"]),
          state["initial"] ? "是" : "否",
          cleanCell(state["meaning"]),
          cleanCell(state["editable"]),
          state["is_terminal"] ? "是" : "否",
        ].join(" | ")} |`,
      );
    }
  }
  return lines;
}

export function transitionRows(
  machines: readonly Record<string, unknown>[],
  stateNames?: ReadonlySet<string> | null,
): TransitionRow[] {
  const rows: TransitionRow[] = [];
  const seen = new Set<string>();
  for (const machine of machines) {
    const states = Array.isArray(machine["states"]) ? machine["states"] : [];
    for (const state of states) {
      if (!isPlainRecord(state)) continue;
      const transitions = Array.isArray(state["transitions"]) ? state["transitions"] : [];
      for (const transition of transitions) {
        if (!isPlainRecord(transition)) continue;
        const fromStates = Array.isArray(transition["from_states"])
          ? transition["from_states"].map((x) => String(x)).filter((x) => x.trim().length > 0)
          : [];
        const toStates = Array.isArray(transition["to_states"])
          ? transition["to_states"].map((x) => String(x)).filter((x) => x.trim().length > 0)
          : [];
        if (stateNames && ![...fromStates, ...toStates].some((s) => stateNames.has(s))) {
          continue;
        }
        const row: TransitionRow = {
          from: fromStates.join("、") || String(transition["from"] ?? ""),
          action: String(transition["action"] ?? transition["trigger"] ?? ""),
          role: String(transition["operator"] ?? ""),
          condition: String(transition["condition"] ?? ""),
          to: toStates.join("、") || String(transition["to"] ?? ""),
          failure: String(transition["failure"] ?? ""),
          object: String(transition["object"] ?? ""),
        };
        const sig = [row.from, row.action, row.role, row.condition, row.to, row.failure, row.object].join("\u0000");
        if (seen.has(sig)) continue;
        seen.add(sig);
        rows.push(row);
      }
    }
  }
  return rows;
}

export function transitionTable(rows: readonly TransitionRow[], pageLevel: boolean): string[] {
  const header = pageLevel
    ? "| 状态 | 触发动作 | 角色 | 条件 | 下一状态 | 失败保留 |"
    : "| 状态 | 触发动作 | 角色 | 条件 | 下一状态 | 失败保留 | 所属对象 |";
  const sep = pageLevel
    ? "| --- | --- | --- | --- | --- | --- |"
    : "| --- | --- | --- | --- | --- | --- | --- |";
  const keys: readonly (keyof TransitionRow)[] = pageLevel
    ? ["from", "action", "role", "condition", "to", "failure"]
    : ["from", "action", "role", "condition", "to", "failure", "object"];
  const lines = [header, sep];
  for (const row of rows) {
    const cells = keys.map((key) => {
      const value = cleanCell(row[key]);
      return key === "failure" && !value ? FAILURE_UNDECLARED : value;
    });
    lines.push(`| ${cells.join(" | ")} |`);
  }
  return lines;
}

function mermaidText(value: unknown): string {
  let text = cleanCell(value);
  for (const ch of ['"', "'", "`"]) text = text.replaceAll(ch, "");
  for (const ch of ["|", "\\"]) text = text.replaceAll(ch, "／");
  for (const ch of ["[", "{", "("]) text = text.replaceAll(ch, "（");
  for (const ch of ["]", "}", ")"]) text = text.replaceAll(ch, "）");
  return text.replaceAll(":", "：").replaceAll(";", "；").replace(/\s+/g, " ").trim();
}

export function mermaidDiagram(rows: readonly TransitionRow[]): string[] {
  const grouped = new Map<string, TransitionRow[]>();
  for (const row of rows) {
    const objName = row.object.trim() || "状态";
    const list = grouped.get(objName) ?? [];
    list.push(row);
    grouped.set(objName, list);
  }
  const lines: string[] = [];
  for (const [objName, objRows] of grouped) {
    const nodes = new Map<string, string>();
    for (const row of objRows) {
      for (const name of [...splitValues(row.from), ...splitValues(row.to)]) {
        if (!nodes.has(name)) nodes.set(name, `N${nodes.size}`);
      }
    }
    if (nodes.size === 0) continue;
    if (lines.length > 0) lines.push("");
    lines.push(`**${mermaidText(objName)}状态流转**`, "", "```mermaid", "flowchart LR");
    const edges = new Set<string>();
    for (const row of objRows) {
      const role = splitPrdRolesRaw(row.role)
        .map(mermaidText)
        .filter((item) => item && !["无", "—", "-"].includes(item))
        .join("、");
      const action = mermaidText(row.action);
      const label = role ? `${role}：${action}` : action;
      for (const fromName of splitValues(row.from)) {
        for (const toName of splitValues(row.to)) {
          const fromId = nodes.get(fromName);
          const toId = nodes.get(toName);
          if (!fromId || !toId) continue;
          const sig = `${fromName}\u0000${role}\u0000${action}\u0000${toName}`;
          if (edges.has(sig)) continue;
          edges.add(sig);
          lines.push(`    ${fromId}["${mermaidText(fromName)}"] -->|"${label}"| ${toId}["${mermaidText(toName)}"]`);
        }
      }
    }
    lines.push("```");
  }
  return lines;
}

export function moduleStatesBody(machines: readonly Record<string, unknown>[]): string {
  const rows = transitionRows(machines);
  const lines = ["##### 核心状态流转", "", ...stateDictionaryTable(machines), "", ...transitionTable(rows, false)];
  const diagram = mermaidDiagram(rows);
  if (diagram.length > 0) lines.push("", ...diagram);
  return lines.join("\n");
}

export function pageHeaderBody(
  page: Readonly<Record<string, unknown>>,
  projection: PageProjection,
  warnings: ScaffoldWarning[],
): string {
  const attrs = isPlainRecord(page["attributes"]) ? page["attributes"] : {};
  const menu = projection.menu_hierarchy.join(" / ") || String(attrs["terminal"] ?? "");
  const entryReturn = String(attrs["entry_return"] ?? "");
  const rawRoles = String(attrs["roles"] ?? "").trim();
  const splitRoles = splitPrdRolesRaw(rawRoles);
  const humanRoles = splitRoles.filter((role) => {
    const kind = classifyPrdRole(role);
    return kind === "standard" || kind === "wildcard" || kind === "conditional";
  });
  let roleText: string;
  if (humanRoles.length > 0) {
    roleText = humanRoles.join("、");
  } else if (splitRoles.some((role) => classifyPrdRole(role) === "system")) {
    roleText = "无（系统自动）";
    warnings.push({
      code: "page_roles_non_human_only",
      page_key: projection.page_key,
      page_name: String(page["name"] ?? ""),
      raw_roles: rawRoles,
      message: `页面适用角色只有系统：${rawRoles}`,
    });
  } else {
    roleText = "—";
  }
  const lines = [
    `- **页面目的**：${cleanCell(attrs["purpose"])}`,
    `- **菜单路径**：${cleanCell(menu)}`,
    `- **适用角色**：${cleanCell(roleText)}`,
    `- **可见数据范围**：${cleanCell(attrs["data_scope"])}`,
  ];
  if (entryReturn) lines.push(`- **入口与返回目标**：${cleanCell(entryReturn)}`);
  return lines.join("\n");
}

export function pageFields(page: Readonly<Record<string, unknown>>): Record<string, unknown>[] {
  const fields: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  const blocks = Array.isArray(page["blocks"]) ? page["blocks"] : [];
  for (const block of blocks) {
    if (!isPlainRecord(block)) continue;
    for (const field of Array.isArray(block["fields"]) ? block["fields"] : []) {
      if (!isPlainRecord(field)) continue;
      const name = String(field["name"] ?? "").trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      fields.push(field);
    }
  }
  return fields;
}

export function pageFieldsBody(page: Readonly<Record<string, unknown>>): string {
  const lines = ["| 字段名 | 口径说明 | 校验规则 |", "| --- | --- | --- |"];
  for (const field of pageFields(page)) {
    const attrs = isPlainRecord(field["attributes"]) ? field["attributes"] : {};
    const meaning = cleanCell(attrs["meaning"]) || cleanCell(attrs["source"]) || "按 Design 定义";
    const validation = cleanCell(attrs["validation_feedback"]) || "按 Design 定义";
    lines.push(`| ${cleanCell(field["name"])} | ${meaning} | ${validation} |`);
  }
  return lines.join("\n");
}

export function pageStatesBody(
  page: Readonly<Record<string, unknown>>,
  machines: readonly Record<string, unknown>[],
  warnings: ScaffoldWarning[],
  projection: PageProjection,
): string | null {
  const attrs = isPlainRecord(page["attributes"]) ? page["attributes"] : {};
  const rawStates = String(attrs["states"] ?? "").trim();
  const pageKey = projection.page_key;
  const pageName = String(page["name"] ?? "");
  if (rawStates && EMPTY_STATE_MARKERS.has(rawStates)) return null;
  if (machines.length === 0) {
    if (rawStates) {
      warnings.push({
        code: "page_states_unmatched",
        page_key: pageKey,
        page_name: pageName,
        message: `页面声明的状态未匹配到任何模块流转：${rawStates}`,
      });
    }
    return null;
  }
  const stateNames = new Set(splitValues(rawStates));
  if (stateNames.size === 0) {
    warnings.push({
      code: "page_states_undeclared",
      page_key: pageKey,
      page_name: pageName,
      message: "Design 未声明本页主要状态，暂沿用模块状态流转，请补全 Design 后复核",
    });
    const rows = transitionRows(machines);
    return [
      "##### 页面状态",
      "",
      "> 说明：Design 未声明本页主要状态，以下暂沿用模块状态流转，请补全 Design 后复核。",
      "",
      ...transitionTable(rows, true),
    ].join("\n");
  }
  const rows = transitionRows(machines, stateNames);
  if (rows.length === 0) {
    warnings.push({
      code: "page_states_unmatched",
      page_key: pageKey,
      page_name: pageName,
      message: `页面声明的状态未匹配到任何模块流转：${rawStates}`,
    });
    return null;
  }
  return ["##### 页面状态", "", ...transitionTable(rows, true)].join("\n");
}

export function roleRows(
  context: ScaffoldContext,
  moduleEntry: Readonly<Record<string, unknown>>,
): Array<readonly [string, string]> {
  const modId = String(moduleEntry["id"] ?? "");
  const roles: string[] = [];
  const fallbackRoles: string[] = [];
  const operations = new Map<string, string[]>();
  for (const page of context.pages) {
    if (String(page["source_file_id"] ?? "") !== modId) continue;
    const attrs = isPlainRecord(page["attributes"]) ? page["attributes"] : {};
    for (const role of splitStandardHumanRoles(attrs["roles"])) {
      if (!roles.includes(role)) {
        roles.push(role);
        operations.set(role, []);
      }
    }
    for (const role of splitHumanApplicableRoles(attrs["roles"])) {
      if (!fallbackRoles.includes(role)) fallbackRoles.push(role);
    }
    for (const block of Array.isArray(page["blocks"]) ? page["blocks"] : []) {
      if (!isPlainRecord(block)) continue;
      for (const op of Array.isArray(block["operations"]) ? block["operations"] : []) {
        if (!isPlainRecord(op)) continue;
        const opAttrs = isPlainRecord(op["attributes"]) ? op["attributes"] : {};
        const opName = String(op["name"] ?? "").trim();
        for (const role of splitStandardHumanRoles(opAttrs["roles"])) {
          if (!roles.includes(role)) {
            roles.push(role);
            operations.set(role, []);
          }
          const list = operations.get(role);
          if (opName && list && !list.includes(opName)) list.push(opName);
        }
      }
    }
  }
  if (roles.length > 0) {
    return roles.map((role) => [role, (operations.get(role) ?? []).join("、") || "访问已授权页面"]);
  }
  if (fallbackRoles.length > 0) {
    return fallbackRoles.map((role) => [role, "访问已授权页面"]);
  }
  return [["全部适用角色", "访问已授权页面"]];
}
