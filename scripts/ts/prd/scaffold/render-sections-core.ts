/**
 * prd-scaffold 模块/页面/规则/验收区块渲染核心（自 render-core.ts 拆分）。
 */

import { computeRefsHash, formatRefsAttr, type PageProjection } from "../../design/index.ts";
import {
  FIELD_NOTES_SLOT,
  FAILURE_UNDECLARED,
  REQUIRED_MARKER,
  cleanCell,
  moduleName,
  pageDisplayName,
  pageMatchTokens,
  renderBlock,
  type ScaffoldContext,
  type ScaffoldWarning,
} from "./types-core.ts";
import {
  docMeta,
  moduleStatesBody,
  pageFieldsBody,
  pageHeaderBody,
  pageStatesBody,
  roleRows,
} from "./render-core.ts";

export function pageSection(
  page: Readonly<Record<string, unknown>>,
  projection: PageProjection,
  blocks: Readonly<Record<string, string>>,
  pageNumber: string,
  displayName?: string | null,
): string {
  const key = projection.page_key;
  const pageName = displayName || String(page["name"] ?? key);
  const lines = [
    `#### ${pageNumber} ${pageName}`,
    "",
    renderBlock(`page:${key}:header`, blocks[`page:${key}:header`] ?? ""),
    "",
    "##### 业务流转",
    "",
    `${REQUIRED_MARKER}page:${key}:business-flow⟫`,
    "",
    "##### 页面操作",
    "",
    `${REQUIRED_MARKER}page:${key}:operations⟫`,
    "",
    "##### 字段口径",
    "",
    renderBlock(`page:${key}:fields`, blocks[`page:${key}:fields`] ?? ""),
    "",
    `<!-- scaffold:optional:begin key=page:${key}:${FIELD_NOTES_SLOT} -->`,
    "##### 字段口径补充",
    "",
    "<!-- 在此补充 Design 未覆盖的业务口径，不修改上方只读字段表。 -->",
    `<!-- scaffold:optional:end key=page:${key}:${FIELD_NOTES_SLOT} -->`,
    "",
  ];
  const rulesBody = blocks[`page:${key}:rules`];
  if (rulesBody !== undefined) lines.push(renderBlock(`page:${key}:rules`, rulesBody), "");
  const statesBody = blocks[`page:${key}:states`];
  if (statesBody !== undefined) lines.push(renderBlock(`page:${key}:states`, statesBody), "");
  const acceptanceBody = blocks[`page:${key}:acceptance`];
  if (acceptanceBody !== undefined) {
    lines.push(
      "##### 验收场景",
      "",
      `- **边界情形**：${REQUIRED_MARKER}page:${key}:boundary⟫`,
      "",
      renderBlock(`page:${key}:acceptance`, acceptanceBody),
    );
  } else {
    lines.push(
      "##### 验收场景",
      "",
      `- **边界情形**：${REQUIRED_MARKER}page:${key}:boundary⟫`,
      "",
      "| 场景 | 输入 | 预期输出 | 精度或判定 |",
      "| --- | --- | --- | --- |",
      `| 正常流程 | ${REQUIRED_MARKER}page:${key}:acceptance:normal:input⟫ | ${REQUIRED_MARKER}page:${key}:acceptance:normal:expected⟫ | ${REQUIRED_MARKER}page:${key}:acceptance:normal:precision⟫ |`,
      `| 边界情形 | ${REQUIRED_MARKER}page:${key}:acceptance:boundary:input⟫ | ${REQUIRED_MARKER}page:${key}:acceptance:boundary:expected⟫ | ${REQUIRED_MARKER}page:${key}:acceptance:boundary:precision⟫ |`,
      `| 权限隔离 | ${REQUIRED_MARKER}page:${key}:acceptance:isolation:input⟫ | ${REQUIRED_MARKER}page:${key}:acceptance:isolation:expected⟫ | ${REQUIRED_MARKER}page:${key}:acceptance:isolation:precision⟫ |`,
    );
  }
  return lines.join("\n");
}

export function moduleSection(
  context: ScaffoldContext,
  moduleEntry: Readonly<Record<string, unknown>>,
  moduleNumber: string,
  blocks: Readonly<Record<string, string>>,
  warnings: ScaffoldWarning[],
): string {
  void warnings;
  const modId = String(moduleEntry["id"] ?? "");
  const lines = [
    `### ${moduleNumber} ${moduleName(moduleEntry)}`,
    "",
    `#### ${moduleNumber}.1 模块公共规则`,
    "",
    "##### 业务主流程",
    "",
    `${REQUIRED_MARKER}module:${modId}:business-flow⟫`,
    "",
    "##### 角色权限",
    "",
    "| 角色 | 核心能力 | 可见数据范围 | 隔离规则 |",
    "| --- | --- | --- | --- |",
  ];
  const rows = roleRows(context, moduleEntry);
  for (let i = 0; i < rows.length; i += 1) {
    const pair = rows[i];
    if (!pair) continue;
    lines.push(
      `| ${cleanCell(pair[0])} | ${cleanCell(pair[1])} | ${REQUIRED_MARKER}module:${modId}:role:${i + 1}:data_scope⟫ | ${REQUIRED_MARKER}module:${modId}:role:${i + 1}:isolation⟫ |`,
    );
  }
  lines.push("");
  const rulesBody = blocks[`doc:rules:${modId}`];
  if (rulesBody !== undefined) lines.push(renderBlock(`doc:rules:${modId}`, rulesBody), "");
  const statesBody = blocks[`doc:states:${modId}`];
  if (statesBody !== undefined) lines.push(renderBlock(`doc:states:${modId}`, statesBody), "");
  const modPages = context.pages.filter((p) => String(p["source_file_id"] ?? "") === modId);
  for (let i = 0; i < modPages.length; i += 1) {
    const page = modPages[i];
    if (!page) continue;
    const proj = context.projections.get(String(page["id"] ?? ""));
    if (!proj) continue;
    lines.push(
      pageSection(page, proj, blocks, `${moduleNumber}.${i + 2}`, pageDisplayName(context, page)),
      "",
    );
  }
  return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}

function moduleRulesBody(context: ScaffoldContext, moduleEntry: Readonly<Record<string, unknown>>): string | null {
  const modId = String(moduleEntry["id"] ?? "");
  const modName = moduleName(moduleEntry);
  const modPages = context.pages.filter((p) => String(p["source_file_id"] ?? "") === modId);
  const modTokens = new Set<string>(modName.length >= 2 ? [modName] : []);
  for (const page of modPages) {
    for (const tok of pageMatchTokens(page)) modTokens.add(tok);
  }
  const matched = context.rules.filter((rule) => {
    const rid = String(rule["id"] ?? "").trim();
    const stmt = String(rule["statement"] ?? "").trim();
    if (!rid || !stmt) return false;
    const fid = String(rule["file_id"] ?? "");
    const targets = String(rule["targets"] ?? "");
    return fid === modId || (!fid.startsWith("MOD-") && [...modTokens].some((tok) => targets.includes(tok)));
  });
  if (matched.length === 0) return null;
  const refs = matched.map((r) => `rule:${String(r["id"]).trim()}`);
  const { hash } = computeRefsHash(refs, context.fingerprints);
  const lines = [
    "##### 核心业务规则（来自 Design 硬口径）",
    `<!-- ir-refs: refs=${formatRefsAttr(refs)} hash=${hash} -->`,
    "",
  ];
  for (const rule of matched) {
    const stmt = cleanCell(rule["statement"]);
    const targets = cleanCell(rule["targets"]);
    lines.push(targets ? `- ${stmt}（适用对象：${targets}）` : `- ${stmt}`);
  }
  return lines.join("\n");
}

function pageRulesBody(context: ScaffoldContext, page: Readonly<Record<string, unknown>>): string | null {
  const modId = String(page["source_file_id"] ?? "");
  const tokens = pageMatchTokens(page);
  if (tokens.size === 0) return null;
  const matched = context.rules.filter((rule) => {
    const rid = String(rule["id"] ?? "").trim();
    const stmt = String(rule["statement"] ?? "").trim();
    if (!rid || !stmt) return false;
    const fid = String(rule["file_id"] ?? "");
    const targets = String(rule["targets"] ?? "");
    return targets.length > 0 && [...tokens].some((tok) => targets.includes(tok)) && (fid === modId || !fid.startsWith("MOD-"));
  });
  if (matched.length === 0) return null;
  const refs = matched.map((r) => `rule:${String(r["id"]).trim()}`);
  const { hash } = computeRefsHash(refs, context.fingerprints);
  const lines = [
    "##### 业务规则（直连 Design 硬口径）",
    `<!-- ir-refs: refs=${formatRefsAttr(refs)} hash=${hash} -->`,
    "",
  ];
  for (const rule of matched) lines.push(`- ${cleanCell(rule["statement"])}`);
  return lines.join("\n");
}

function pageAcceptanceBody(context: ScaffoldContext, page: Readonly<Record<string, unknown>>): string | null {
  if (context.verificationCases.length === 0) return null;
  const modId = String(page["source_file_id"] ?? "");
  const tokens = pageMatchTokens(page);
  const pageRuleIds = new Set<string>();
  const foreignRuleIds = new Set<string>();
  for (const rule of context.rules) {
    const rid = String(rule["id"] ?? "").trim();
    const fid = String(rule["file_id"] ?? "");
    if (!rid) continue;
    if (fid.startsWith("MOD-") && fid !== modId) {
      foreignRuleIds.add(rid);
      continue;
    }
    const targets = String(rule["targets"] ?? "");
    if (targets && [...tokens].some((tok) => targets.includes(tok))) pageRuleIds.add(rid);
  }
  const matched = context.verificationCases.filter((c) => {
    const rid = c.rule_id.trim();
    if (rid && foreignRuleIds.has(rid)) return false;
    return (rid && pageRuleIds.has(rid)) || (c.target_text && [...tokens].some((tok) => c.target_text.includes(tok)));
  });
  if (matched.length === 0) return null;
  const refs = matched.map((c) => c.ref_id);
  const { hash } = computeRefsHash(refs, context.fingerprints);
  const lines = [
    `<!-- verif-refs: refs=${formatRefsAttr(refs)} hash=${hash} -->`,
    "| 场景 | 输入 | 预期输出 | 精度或判定 |",
    "| --- | --- | --- | --- |",
  ];
  for (const c of matched) {
    lines.push(
      `| ${cleanCell(c.scenario_type || FAILURE_UNDECLARED)} | ${cleanCell(c.input_text || FAILURE_UNDECLARED)} | ${cleanCell(c.expected_text || FAILURE_UNDECLARED)} | ${cleanCell(c.precision_text || FAILURE_UNDECLARED)} |`,
    );
  }
  return lines.join("\n");
}

export function blocksForContext(
  context: ScaffoldContext,
  warnings: ScaffoldWarning[],
): Record<string, string> {
  const blocks: Record<string, string> = { "doc:meta": docMeta(context) };
  for (const mod of context.modules) {
    const modId = String(mod["id"] ?? "");
    const rulesBody = moduleRulesBody(context, mod);
    if (rulesBody !== null) blocks[`doc:rules:${modId}`] = rulesBody;
    const machines = context.machinesByModule.get(modId) ?? [];
    if (machines.length > 0) blocks[`doc:states:${modId}`] = moduleStatesBody(machines);
  }
  for (const page of context.pages) {
    const proj = context.projections.get(String(page["id"] ?? ""));
    if (!proj) continue;
    const key = proj.page_key;
    const machines = context.machinesByModule.get(String(page["source_file_id"] ?? "")) ?? [];
    blocks[`page:${key}:header`] = pageHeaderBody(page, proj, warnings);
    blocks[`page:${key}:fields`] = pageFieldsBody(page);
    const rulesBody = pageRulesBody(context, page);
    if (rulesBody !== null) blocks[`page:${key}:rules`] = rulesBody;
    const statesBody = pageStatesBody(page, machines, warnings, proj);
    if (statesBody !== null) blocks[`page:${key}:states`] = statesBody;
    const acceptanceBody = pageAcceptanceBody(context, page);
    if (acceptanceBody !== null) blocks[`page:${key}:acceptance`] = acceptanceBody;
  }
  return blocks;
}

export function initialDocument(
  context: ScaffoldContext,
  date: string,
  blocks: Readonly<Record<string, string>>,
  warnings: ScaffoldWarning[],
): string {
  const lines = [
    `# ${context.projectName} PRD`,
    "",
    "## 1. 文档信息",
    "",
    "| 版本 | 日期 | 修订人 | 修订说明 | 状态 |",
    "| --- | --- | --- | --- | --- |",
    `| v1.0 | ${date} | ${REQUIRED_MARKER}doc:author⟫ | 创建文档 | 评审稿 |`,
    "",
    "## 2. 总体说明",
    "",
    "### 2.1 产品目标",
    "",
    `${REQUIRED_MARKER}doc:goal⟫`,
    "",
    "### 2.2 本期范围",
    "",
    `${REQUIRED_MARKER}doc:scope⟫`,
    "",
    "### 2.3 非本期范围",
    "",
    `${REQUIRED_MARKER}doc:out-of-scope⟫`,
    "",
    "## 3. 功能需求",
    "",
    renderBlock("doc:meta", blocks["doc:meta"] ?? ""),
    "",
  ];
  for (let i = 0; i < context.modules.length; i += 1) {
    const mod = context.modules[i];
    if (mod) lines.push(moduleSection(context, mod, `3.${i + 1}`, blocks, warnings));
  }
  return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}
