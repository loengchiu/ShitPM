/**
 * `prototype-scaffold` 标准台账/详情/表单/自由定制页 Spec 与元数据生成核心。
 */

import type { PageProjection } from "../../design/index.ts";
import { isPlainRecord } from "../../lib/index.ts";
import {
  normalizeShell,
  pageTypeValue,
  splitScaffoldRoles,
  standardEngineKind,
  stateTone,
} from "./types-core.ts";

export function uniqueFields(blocks: readonly unknown[]): Record<string, unknown>[] {
  const fields: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const block of blocks) {
    if (!isPlainRecord(block) || !Array.isArray(block["fields"])) continue;
    for (const f of block["fields"]) {
      if (!isPlainRecord(f)) continue;
      const name = String(f["name"] ?? "").trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      fields.push(f);
    }
  }
  return fields;
}

export function uniqueOperations(blocks: readonly unknown[]): Record<string, unknown>[] {
  const ops: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const block of blocks) {
    if (!isPlainRecord(block) || !Array.isArray(block["operations"])) continue;
    for (const o of block["operations"]) {
      if (!isPlainRecord(o)) continue;
      const name = String(o["name"] ?? "").trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      ops.push(o);
    }
  }
  return ops;
}

export function extractStateNames(
  page: Readonly<Record<string, unknown>>,
  machine: Readonly<Record<string, unknown>> | null,
): string[] {
  const attrs = isPlainRecord(page["attributes"]) ? page["attributes"] : {};
  const raw = String(attrs["states"] ?? "");
  const names = raw.split(/[、,，]/).map((s) => s.trim()).filter(Boolean);
  if (names.length > 0) return names;
  if (machine && Array.isArray(machine["states"])) {
    return machine["states"]
      .filter(isPlainRecord)
      .map((s) => String(s["name"] ?? "").trim())
      .filter(Boolean);
  }
  return [];
}

function operationAttrs(op: Readonly<Record<string, unknown>>): Record<string, string> {
  const raw = isPlainRecord(op["attributes"]) ? op["attributes"] : {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) out[k] = String(v ?? "").trim();
  return out;
}

function operationNavigation(name: string, destination: string): "list" | "detail" | "create" | null {
  const n = name.trim();
  const d = destination.trim();
  if (n.includes("返回列表") || (n.startsWith("返回") && n.includes("列表")) || d.endsWith("列表")) return "list";
  if (d.includes("详情") || n.includes("详情")) return "detail";
  if (["登记", "新建", "编辑", "表单"].some((w) => d.includes(w)) || ["新建", "新增", "登记", "编辑"].some((w) => n.includes(w))) {
    return "create";
  }
  if (d.includes("列表") || n.includes("列表")) return "list";
  return null;
}

function operationRecord(op: Readonly<Record<string, unknown>>, primary = false): Record<string, unknown> {
  const name = String(op["name"] ?? "").trim();
  const attrs = operationAttrs(op);
  const confirmation = attrs["confirmation"] ?? "";
  const confirm = confirmation.startsWith("是") || (!confirmation && /审核|支付|作废|驳回|删除/.test(name));
  const tone = /作废|驳回|删除/.test(name) ? "danger" : primary ? "primary" : "secondary";
  const record: Record<string, unknown> = {
    name,
    primary,
    tone,
    confirm,
    successMessage: attrs["success_result"] || `${name}已执行`,
  };
  const nav = operationNavigation(name, attrs["destination"] ?? "");
  if (nav) record["navigate"] = nav;
  return record;
}

const anchorField = (value: string, element: string, scope: string, inTableBody = false) => ({
  value, element, scope, in_table_body: inTableBody,
});
const anchorOperation = (value: string, scope: string, inTableBody = false) => ({
  value, element: "button", scope, in_table_body: inTableBody,
});
const anchorState = (value: string, scope: string, element = "span", inTableBody = false) => ({
  value, element, scope, in_table_body: inTableBody,
});
const defaultVisual = (collapseDetail = false) => ({
  primaryTone: "primary",
  secondaryVariant: "quiet",
  collapseFilters: true,
  collapseDetailSections: collapseDetail,
  statusTones: {},
});

function operationByName(ops: readonly Record<string, unknown>[], name: string): Record<string, unknown> | null {
  return ops.find((item) => String(item["name"] ?? "").trim() === name) ?? null;
}

export function buildPageMeta(
  page: Readonly<Record<string, unknown>>,
  projection: PageProjection,
  moduleName: string,
  fields: readonly Record<string, unknown>[],
  states: readonly string[],
  workflowKey: string | null,
  routePaths: Readonly<Record<string, string>>,
): Record<string, unknown> {
  const engineKind = standardEngineKind(page);
  const attrs = isPlainRecord(page["attributes"]) ? page["attributes"] : {};
  return {
    page_key: projection.page_key,
    name: page["name"],
    module: moduleName,
    page_type: pageTypeValue(page),
    layout_tier: engineKind ? "standard" : "expressive",
    engine_kind: engineKind,
    route_path: projection.route_path,
    parent: projection.parent,
    shell: normalizeShell(projection.shell),
    menu: Boolean(projection.menu),
    roles: splitScaffoldRoles(attrs["roles"]),
    fields: fields.map((f) => String(f["name"] ?? "")),
    states: [...states],
    workflow_key: workflowKey,
    list_path: routePaths["list"] ?? null,
    detail_path: routePaths["detail"] ?? null,
    create_path: routePaths["form"] ?? null,
    needs_semantic_fill: [...projection.needs_semantic_fill],
  };
}

export function buildLedgerSpec(
  fields: readonly Record<string, unknown>[],
  operations: readonly Record<string, unknown>[],
  states: readonly string[],
  baseMeta: Readonly<Record<string, unknown>>,
): { readonly spec: Record<string, unknown>; readonly meta: Record<string, unknown> } {
  const pageName = String(baseMeta["name"] ?? "").trim();
  const filterSource = fields.slice(0, 6);
  const filterFields: Record<string, unknown>[] = [];
  const anchorFields: Record<string, unknown>[] = [];
  for (const field of filterSource) {
    const name = String(field["name"] ?? "").trim();
    if (!name) continue;
    let element = "input";
    if (name.includes("状态") && states.length > 0) {
      filterFields.push({ label: name, key: name, control: "select", options: [...states] });
      element = "select";
    } else if (name.includes("日期")) {
      filterFields.push({ label: name, key: name, control: "date", options: [] });
    } else {
      filterFields.push({ label: name, key: name, control: "text", options: [] });
    }
    anchorFields.push(anchorField(name, element, "筛选条件"));
  }

  const columns: Record<string, unknown>[] = [];
  filterSource.forEach((field, index) => {
    const name = String(field["name"] ?? "").trim();
    if (!name) return;
    const col: Record<string, unknown> = { field: name, label: name, sortable: true };
    if (name.includes("状态")) {
      col["state"] = true;
      col["tone"] = states[0] ? stateTone(states[0]) : "neutral";
    }
    if (index === 0) col["fixed"] = "left";
    if (["金额", "数量", "比例"].some((w) => name.includes(w))) {
      col["align"] = "right";
      col["numeric"] = true;
    }
    columns.push(col);
    anchorFields.push(anchorField(name, "th", pageName));
    anchorFields.push(anchorField(name, "td", pageName, true));
  });

  const rows: Record<string, unknown>[] = [];
  const renderedStates: string[] = [];
  for (let rowIndex = 0; rowIndex < 3; rowIndex += 1) {
    const row: Record<string, unknown> = { id: `row-${rowIndex + 1}` };
    for (const field of filterSource) {
      const name = String(field["name"] ?? "").trim();
      if (!name) continue;
      if (name.includes("状态") && states.length > 0) {
        const st = states[rowIndex % states.length] ?? "";
        row[name] = st;
        if (st && !renderedStates.includes(st)) renderedStates.push(st);
      } else {
        row[name] = "—";
      }
    }
    rows.push(row);
  }

  const opNames = operations.map((o) => String(o["name"] ?? "").trim()).filter(Boolean);
  const preferred = new Set(["查看", "编辑", "提交审核", "审核驳回", "审核通过", "确认支付", "作废", "删除", "归档"]);
  let rowNames = operations
    .filter((item) => {
      const n = String(item["name"] ?? "").trim();
      const src = operationAttrs(item)["entry_source"] ?? "";
      return Boolean(n) && ["行内", "行操作", "表格行"].some((m) => src.includes(m));
    })
    .map((item) => String(item["name"] ?? "").trim());
  if (rowNames.length === 0) rowNames = opNames.filter((n) => preferred.has(n));
  if (rowNames.length === 0) rowNames = opNames.filter((n) => !["查询", "重置", "导出"].includes(n));

  const newName = opNames.find((n) => ["新建", "新增", "登记"].some((w) => n.includes(w))) ?? "";
  const exportName = opNames.find((n) => n.includes("导出")) ?? "";
  const queryOp = operationByName(operations, "查询");
  const resetOp = operationByName(operations, "重置");
  const primaryName = newName || (queryOp ? "查询" : "");

  const filterOps: Record<string, unknown>[] = [];
  const anchorOps: Record<string, unknown>[] = [];
  if (resetOp) { filterOps.push(operationRecord(resetOp)); anchorOps.push(anchorOperation("重置", "筛选条件")); }
  if (queryOp) { filterOps.push(operationRecord(queryOp, primaryName === "查询")); anchorOps.push(anchorOperation("查询", "筛选条件")); }
  const sectionOps = exportName ? [operationRecord(operationByName(operations, exportName) ?? {})] : [];
  if (exportName) anchorOps.push(anchorOperation(exportName, pageName));
  const pageOps = newName ? [operationRecord(operationByName(operations, newName) ?? {}, primaryName === newName)] : [];
  if (newName) anchorOps.push(anchorOperation(newName, "__page__"));
  const rowOps: Record<string, unknown>[] = [];
  for (const name of rowNames) {
    rowOps.push(operationRecord(operationByName(operations, name) ?? { name }));
    anchorOps.push(anchorOperation(name, pageName, true));
  }

  const meta: Record<string, unknown> = {
    ...baseMeta,
    row_operations: rowNames,
    create_operation: newName,
    anchors: {
      scopes: ["筛选条件", pageName],
      fields: anchorFields,
      operations: anchorOps,
      states: renderedStates.map((st) => anchorState(st, pageName, "span", true)),
    },
  };
  return {
    meta,
    spec: {
      page_key: meta["page_key"],
      kind: "standard_ledger",
      layout: filterSource.length >= 5 ? "compact" : "comfortable",
      title: pageName,
      filterScope: "筛选条件",
      tableScope: pageName,
      filters: filterFields,
      columns,
      rows,
      pageActions: [
        ...filterOps.map((item) => ({ ...item, scope: "filter" })),
        ...pageOps.map((item) => ({ ...item, scope: "page" })),
      ],
      sectionActions: sectionOps.map((item) => ({ ...item, scope: "section" })),
      rowActions: rowOps,
    },
  };
}

export function buildDetailSpec(
  page: Readonly<Record<string, unknown>>,
  fields: readonly Record<string, unknown>[],
  operations: readonly Record<string, unknown>[],
  states: readonly string[],
  baseMeta: Readonly<Record<string, unknown>>,
): { readonly spec: Record<string, unknown>; readonly meta: Record<string, unknown> } {
  const pageName = String(baseMeta["name"] ?? "").trim();
  const blocks = Array.isArray(page["blocks"]) ? page["blocks"].filter(isPlainRecord) : [];
  const sections: Array<{ title: string; fields: Record<string, unknown>[] }> = [];
  const anchorFields: Record<string, unknown>[] = [];
  const anchorStates: Record<string, unknown>[] = [];
  for (const block of blocks) {
    const bfields = (Array.isArray(block["fields"]) ? block["fields"] : [])
      .filter(isPlainRecord)
      .filter((f) => String(f["name"] ?? "").trim().length > 0);
    if (bfields.length === 0) continue;
    const title = String(block["name"] ?? "").trim() || pageName;
    const items: Record<string, unknown>[] = [];
    for (const f of bfields) {
      const name = String(f["name"] ?? "").trim();
      const item: Record<string, unknown> = { label: name, value: "—" };
      if (name.includes("状态") && states[0]) {
        item["state"] = states[0];
        item["tone"] = stateTone(states[0]);
        if (!anchorStates.some((s) => s["value"] === states[0] && s["scope"] === title)) {
          anchorStates.push(anchorState(states[0], title));
        }
      }
      items.push(item);
      anchorFields.push(anchorField(name, "span", title));
    }
    sections.push({ title, fields: items });
  }
  if (sections.length === 0) {
    const items: Record<string, unknown>[] = [];
    for (const f of fields) {
      const name = String(f["name"] ?? "").trim();
      if (!name) continue;
      items.push({ label: name, value: "—" });
      anchorFields.push(anchorField(name, "span", pageName));
    }
    sections.push({ title: pageName, fields: items });
  }

  const opNames = operations.map((o) => String(o["name"] ?? "").trim()).filter(Boolean);
  const primaryName = opNames.find((n) => !["返回列表", "取消"].includes(n) && !/作废|驳回|删除/.test(n)) ?? "";
  const opSpecs = operations
    .filter((o) => String(o["name"] ?? "").trim().length > 0)
    .map((o) => operationRecord(o, String(o["name"] ?? "").trim() === primaryName));

  const meta: Record<string, unknown> = {
    ...baseMeta,
    operations: opNames,
    anchors: {
      scopes: sections.map((s) => s.title),
      fields: anchorFields,
      operations: opNames.map((n) => anchorOperation(n, "__page__")),
      states: anchorStates,
    },
  };
  return {
    meta,
    spec: {
      page_key: meta["page_key"],
      kind: "standard_detail",
      layout: sections.length >= 2 ? "split" : "stacked",
      visual: defaultVisual(sections.length >= 4),
      title: pageName,
      sections,
      operations: opSpecs,
    },
  };
}

function formFieldControl(field: Readonly<Record<string, unknown>>, states: readonly string[]): string {
  const name = String(field["name"] ?? "").trim();
  const attrs = isPlainRecord(field["attributes"]) ? field["attributes"] : {};
  if (name.includes("状态") && states.length > 0) return "select";
  if (name.includes("日期") || name.includes("时间")) return "date";
  if (["不可编辑", "只读", "只读展示"].includes(String(attrs["input_edit"] ?? "").trim())) return "readonly";
  return "text";
}

export function buildFormSpec(
  page: Readonly<Record<string, unknown>>,
  fields: readonly Record<string, unknown>[],
  operations: readonly Record<string, unknown>[],
  states: readonly string[],
  baseMeta: Readonly<Record<string, unknown>>,
): { readonly spec: Record<string, unknown>; readonly meta: Record<string, unknown> } {
  const pageName = String(baseMeta["name"] ?? "").trim();
  const blocks = Array.isArray(page["blocks"]) ? page["blocks"].filter(isPlainRecord) : [];
  const sections: Array<{ title: string; fields: Record<string, unknown>[] }> = [];
  const anchorFields: Record<string, unknown>[] = [];
  for (const block of blocks) {
    const bfields = (Array.isArray(block["fields"]) ? block["fields"] : [])
      .filter(isPlainRecord)
      .filter((f) => String(f["name"] ?? "").trim().length > 0);
    if (bfields.length === 0) continue;
    const title = String(block["name"] ?? "").trim() || pageName;
    const controlFields: Record<string, unknown>[] = [];
    for (const f of bfields) {
      const name = String(f["name"] ?? "").trim();
      const control = formFieldControl(f, states);
      const item: Record<string, unknown> = { label: name, name, control };
      let element = "input";
      if (control === "select") { item["options"] = [...states]; element = "select"; }
      else if (control === "readonly") { item["value"] = "—"; element = "div"; }
      else item["options"] = [];
      controlFields.push(item);
      anchorFields.push(anchorField(name, element, title));
    }
    sections.push({ title, fields: controlFields });
  }
  if (sections.length === 0) {
    const controlFields: Record<string, unknown>[] = [];
    for (const f of fields) {
      const name = String(f["name"] ?? "").trim();
      if (!name) continue;
      controlFields.push({ label: name, name, control: "text", options: [] });
      anchorFields.push(anchorField(name, "input", pageName));
    }
    sections.push({ title: pageName, fields: controlFields });
  }

  const opNames = operations.map((o) => String(o["name"] ?? "").trim()).filter(Boolean);
  const savePrimary = opNames.find((n) => n.includes("保存") || n.includes("提交")) ?? "保存草稿";
  const opSpecs = operations
    .filter((o) => String(o["name"] ?? "").trim().length > 0)
    .map((o) => operationRecord(o, String(o["name"] ?? "").trim() === savePrimary));
  if (!opSpecs.some((item) => item["name"] === savePrimary)) opSpecs.push(operationRecord({ name: savePrimary }, true));
  if (!opNames.some((n) => n.includes("取消")) && !opSpecs.some((item) => item["name"] === "取消")) {
    opSpecs.push(operationRecord({ name: "取消" }));
  }

  const meta: Record<string, unknown> = {
    ...baseMeta,
    anchors: {
      scopes: sections.map((s) => s.title),
      fields: anchorFields,
      operations: opSpecs.map((item) => anchorOperation(String(item["name"] ?? ""), "__page__")),
      states: [],
    },
  };
  return {
    meta,
    spec: {
      page_key: meta["page_key"],
      kind: "standard_form",
      layout: sections.length >= 2 ? "grouped" : "single",
      visual: defaultVisual(),
      title: pageName,
      sections,
      operations: opSpecs,
    },
  };
}

export function buildExpressiveMeta(
  page: Readonly<Record<string, unknown>>,
  projection: PageProjection,
  moduleName: string,
  fields: readonly Record<string, unknown>[],
  states: readonly string[],
  workflowKey: string | null,
  routePaths: Readonly<Record<string, string>>,
): Record<string, unknown> {
  const meta = buildPageMeta(page, projection, moduleName, fields, states, workflowKey, routePaths);
  const needs = Array.isArray(meta["needs_semantic_fill"]) ? [...meta["needs_semantic_fill"]] : [];
  if (!needs.includes("semantic_content")) needs.push("semantic_content");
  meta["needs_semantic_fill"] = needs;
  const pageName = String(meta["name"] ?? "").trim();
  const blocks = Array.isArray(page["blocks"]) ? page["blocks"].filter(isPlainRecord) : [];
  const scopes: string[] = [];
  const anchorFields: Record<string, unknown>[] = [];
  const anchorOps: Record<string, unknown>[] = [];
  const seenFields = new Set<string>();
  const seenOps = new Set<string>();
  for (const block of blocks) {
    const title = String(block["name"] ?? "").trim() || pageName;
    if (title && !scopes.includes(title)) scopes.push(title);
    for (const f of Array.isArray(block["fields"]) ? block["fields"].filter(isPlainRecord) : []) {
      const name = String(f["name"] ?? "").trim();
      if (!name || seenFields.has(`${title}\0${name}`)) continue;
      seenFields.add(`${title}\0${name}`);
      const attrs = isPlainRecord(f["attributes"]) ? f["attributes"] : {};
      const interaction = String(attrs["interaction"] ?? "").trim();
      const inputEdit = String(attrs["input_edit"] ?? "").trim();
      let element = "input";
      if (["不可编辑", "只读", "只读展示"].includes(inputEdit)) element = "span";
      else if (interaction.includes("选择") || name.includes("状态")) element = "select";
      anchorFields.push(anchorField(name, element, title));
    }
    for (const o of Array.isArray(block["operations"]) ? block["operations"].filter(isPlainRecord) : []) {
      const name = String(o["name"] ?? "").trim();
      if (!name || seenOps.has(`${title}\0${name}`)) continue;
      seenOps.add(`${title}\0${name}`);
      anchorOps.push(anchorOperation(name, title));
    }
  }
  meta["anchors"] = {
    scopes: scopes.length > 0 ? scopes : [pageName],
    fields: anchorFields,
    operations: anchorOps,
    states: states.map((st) => anchorState(st, pageName)),
  };
  return meta;
}
