/**
 * Design Index 模块与非模块文档前端解析器（迁自 scripts/python/design-index.py）。
 */

import { isPlainRecord, splitLines } from "../../lib/index.ts";
import { asRecordArray, asStringRecord } from "../guards.ts";
import { finalizeInheritance, findEarlierPage, pageMatchKey } from "../passes/inheritance-pass.ts";
import {
  OPERATION_ONLY_ATTRIBUTES,
  REQUIRED_ATTRIBUTES,
  SCHEMA_VERSION,
  addDesignError,
  extractAttributes,
  indexHeadingScopeEnd,
  isExplicitEmpty,
  makeId,
  normalizeLabel,
  pageCompareKey,
  sortRecordKeys,
  splitHeadingLines,
  tableAfterHeading,
  type MutableEntityNode,
  type RawHeading,
} from "./common.ts";
import { parseTableEntityNodes, publicBlock, publicNode } from "./module-table-parser.ts";
import { extractStateMachines, extractStatesFromPages } from "./state-machine-parser.ts";

const COMBINED_FIELD_RE = /[/／、]/;
const CONVENTIONAL_READONLY_LINE_RE = /^\s*(?:[-*+]\s+)?(?:\*\*)?常规只读字段(?:\*\*)?\s*[：:]\s*(.+?)\s*$/;
const CONVENTIONAL_READONLY_FIELDS_RE = /字段\s*[：:]\s*(.*)$/;

function nearestParent(nodes: readonly MutableEntityNode[], level: number): MutableEntityNode | null {
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i];
    if (node && node.level < level) return node;
  }
  return null;
}

function segmentForHeading(lines: readonly string[], headings: readonly RawHeading[], index: number): string[] {
  const current = headings[index];
  if (!current) return [];
  const start = current.line;
  let end = lines.length + 1;
  for (let i = index + 1; i < headings.length; i += 1) {
    const next = headings[i];
    if (next && next.level <= current.level) { end = Math.min(end, next.line); break; }
  }
  for (let i = index + 1; i < headings.length; i += 1) {
    const next = headings[i];
    if (next && next.level > current.level) { end = Math.min(end, next.line); break; }
  }
  return lines.slice(start, Math.max(start, end - 1));
}

function parseConventionalReadonly(segment: readonly string[]): string[] | null {
  for (const raw of segment) {
    const match = CONVENTIONAL_READONLY_LINE_RE.exec(raw);
    if (!match || !match[1]) continue;
    let text = match[1];
    const fieldsMatch = CONVENTIONAL_READONLY_FIELDS_RE.exec(text);
    if (fieldsMatch && fieldsMatch[1] !== undefined) text = fieldsMatch[1];
    text = (text.split(/[；;]\s*特例\s*[：:]/)[0] ?? "").split(/特例\s*[：:]/)[0] ?? "";
    const names: string[] = [];
    for (const rawToken of text.split(/[、，,；;/]/)) {
      const token = rawToken.replace(/[（(][^）)]*[）)]/g, "").trim().replace(/^[）)]+|[）)]+$/g, "").replace(/^[。.… ]+|[。.… ]+$/g, "");
      if (token && !/^[….]+$/.test(token) && !names.includes(token)) names.push(token);
    }
    return names;
  }
  return null;
}

function ancestorId(node: MutableEntityNode | null, entityType: string): string | null {
  let current = node;
  while (current !== null) {
    if (current.type === entityType) return current.id;
    current = current.parent;
  }
  return null;
}

function ancestorName(node: MutableEntityNode | null, entityType: string): string | null {
  let current = node;
  while (current !== null) {
    if (current.type === entityType) return current.name;
    current = current.parent;
  }
  return null;
}

export function parseDesignModule(
  content: string,
  designSha256: string,
  requireCurrentFormat = false,
): Record<string, unknown> {
  const lines = splitLines(content);
  const headings = splitHeadingLines(content);
  const entityNodes: MutableEntityNode[] = [];
  const errors: Record<string, unknown>[] = [];

  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index];
    if (!heading || !heading.entity_type || !heading.name) continue;
    const parent = nearestParent(entityNodes, heading.level);
    const segment = segmentForHeading(lines, headings, index);
    const path = parent ? [...parent.path, heading.name] : [heading.name];
    const node: MutableEntityNode = {
      type: heading.entity_type,
      name: heading.name,
      line: heading.line,
      level: heading.level,
      scope_end: indexHeadingScopeEnd(headings, index, lines.length),
      parent,
      path,
      id: makeId(heading.entity_type, path),
      attributes: extractAttributes(segment, heading.entity_type),
      source_format: "heading",
    };
    if (heading.entity_type === "block") {
      const conv = parseConventionalReadonly(segment);
      if (conv !== null) node.conventional_readonly_fields = conv;
    }
    entityNodes.push(node);
  }

  entityNodes.push(...parseTableEntityNodes(lines, headings, entityNodes, errors));

  if (entityNodes.length === 0) {
    addDesignError(errors, "unsupported_format", "Design 文件未发现固定的页面/区块/字段/操作标题结构；不能编译为 Design v1 索引");
  }
  if (requireCurrentFormat) {
    for (const node of entityNodes) {
      if (node.type === "field" && node.source_format !== "table") addDesignError(errors, "outdated_field_format", "当前格式要求字段写入区块字段表，不再使用逐字段标题", node);
      if (node.type === "operation" && node.source_format !== "table") addDesignError(errors, "outdated_operation_format", "当前格式要求操作写入页面操作表，不再使用逐操作标题", node);
    }
  }

  const pages: Record<string, unknown>[] = [];
  const blocks: Record<string, unknown>[] = [];
  const fields: Record<string, unknown>[] = [];
  const operations: Record<string, unknown>[] = [];
  const seenByScope = new Map<string, MutableEntityNode>();

  for (const node of entityNodes) {
    const parent = node.parent;
    if (node.type === "page") {
      if (parent !== null) addDesignError(errors, "page_nested", "页面不能嵌套在其他实体下", node);
      const inheritName = (node.attributes["spec_inherit"] ?? "").trim();
      let inheritedFrom: string | null = null;
      if (inheritName) {
        const target = findEarlierPage(pages, inheritName, node.id);
        if (target === null) {
          addDesignError(errors, "inheritance_target_missing", `同构页“${node.name}”声明的规格继承页面“${inheritName}”不在同模块中先出现`, node);
        } else {
          if (pageMatchKey(String(target["name"] ?? "")) === pageMatchKey(node.name)) addDesignError(errors, "inheritance_conflict", `页面“${node.name}”不能继承自身`, node);
          if (target["inherited_from"]) addDesignError(errors, "inheritance_conflict", `页面“${node.name}”继承的“${String(target["name"])}”本身也是同构页，不支持多跳继承`, node);
          const merged: Record<string, string> = { ...asStringRecord(target["attributes"]) };
          for (const [k, v] of Object.entries(node.attributes)) {
            if (k !== "spec_inherit") merged[k] = v;
          }
          merged["spec_inherit"] = inheritName;
          node.attributes = merged;
          inheritedFrom = String(target["name"] ?? "");
        }
      }
      const emptyBlocks: Record<string, unknown>[] = [];
      const item: Record<string, unknown> = { id: node.id, name: node.name, line: node.line, attributes: node.attributes, blocks: emptyBlocks };
      if (inheritedFrom) item["inherited_from"] = inheritedFrom;
      pages.push(item);
    } else if (node.type === "block") {
      if (!parent || parent.type !== "page") addDesignError(errors, "block_without_page", "区块必须直接位于页面下", node);
      const pageItem = parent && parent.type === "page" ? pages.find((p) => p["id"] === parent.id) : undefined;
      if (pageItem && pageItem["inherited_from"]) {
        const target = pages.find((p) => p !== pageItem && p["name"] === pageItem["inherited_from"]);
        const tBlocks = asRecordArray(target?.["blocks"]);
        const tBlock = tBlocks.find((b) => b["name"] === node.name);
        if (tBlock && isPlainRecord(tBlock["attributes"])) {
          for (const [k, v] of Object.entries(asStringRecord(tBlock["attributes"]))) {
            if (!(k in node.attributes)) node.attributes[k] = v;
          }
        }
      }
      const emptyFields: Record<string, unknown>[] = [];
      const emptyOps: Record<string, unknown>[] = [];
      const item: Record<string, unknown> = { id: node.id, name: node.name, line: node.line, attributes: node.attributes, page_id: parent && parent.type === "page" ? parent.id : null, fields: emptyFields, operations: emptyOps };
      if (node.conventional_readonly_fields !== undefined) item["conventional_readonly_fields"] = node.conventional_readonly_fields;
      blocks.push(item);
      if (pageItem && Array.isArray(pageItem["blocks"])) pageItem["blocks"].push(item);
    } else if (node.type === "field" || node.type === "operation") {
      if (!parent || parent.type !== "block") addDesignError(errors, "item_without_block", `${node.type} 必须位于区块下`, node);
      const item: Record<string, unknown> = { id: node.id, name: node.name, line: node.line, attributes: node.attributes, page_id: ancestorId(parent, "page"), block_id: parent && parent.type === "block" ? parent.id : null };
      if (node.type === "field") {
        fields.push(item);
        if (COMBINED_FIELD_RE.test(node.name)) addDesignError(errors, "combined_field_name", `字段“${node.name}”疑似合并了多个字段，必须拆成一行一个字段`, node);
        if (Object.keys(node.attributes).some((k) => OPERATION_ONLY_ATTRIBUTES.has(k))) addDesignError(errors, "operation_as_field", "字段包含操作专属属性，疑似将操作错误写成字段", node);
      } else {
        operations.push(item);
      }
      if (parent && parent.type === "block") {
        const list = blocks.find((b) => b["id"] === parent.id)?.[node.type === "field" ? "fields" : "operations"];
        if (Array.isArray(list)) list.push(item);
      }
    } else {
      continue;
    }

    const dupKey = `${node.type}\u0000${parent ? parent.id : "root"}\u0000${node.name}`;
    const prev = seenByScope.get(dupKey);
    if (prev) {
      addDesignError(errors, "duplicate_entity", `同一范围重复定义${node.type}“${node.name}”`, node);
      if (JSON.stringify(sortRecordKeys(prev.attributes)) !== JSON.stringify(sortRecordKeys(node.attributes))) {
        addDesignError(errors, "semantic_conflict", `同名${node.type}在同一范围的属性不一致`, node);
      }
    } else {
      seenByScope.set(dupKey, node);
    }

    const ownerPage = node.type === "field" || node.type === "operation" ? pages.find((p) => p["id"] === ancestorId(parent, "page")) : undefined;
    if (!ownerPage || !ownerPage["inherited_from"]) {
      const missing = (REQUIRED_ATTRIBUTES[node.type] ?? []).filter((k) => isExplicitEmpty(node.attributes[k]));
      if (missing.length > 0) addDesignError(errors, "missing_attribute", `${node.type} 缺少必填属性: ${missing.join(", ")}`, node);
    }
  }

  if (pages.length === 0 && (blocks.length > 0 || fields.length > 0 || operations.length > 0)) {
    addDesignError(errors, "page_extraction_empty", `已提取 ${blocks.length} 个区块、${fields.length} 个字段、${operations.length} 个操作，但没有提取到任何页面；页面实体缺失会让页面层对账静默空转，索引不可用`);
  }

  finalizeInheritance(pages, blocks, fields, operations, errors);

  for (const page of pages) {
    if (!Array.isArray(page["blocks"]) || page["blocks"].length === 0) addDesignError(errors, "page_without_block", `页面“${String(page["name"])}”没有正式区块`, { line: Number(page["line"]), path: [page["name"]] });
  }
  for (const block of blocks) {
    const fLen = Array.isArray(block["fields"]) ? block["fields"].length : 0;
    const oLen = Array.isArray(block["operations"]) ? block["operations"].length : 0;
    const hasConv = Array.isArray(block["conventional_readonly_fields"]) && block["conventional_readonly_fields"].length > 0;
    if (fLen === 0 && oLen === 0 && !hasConv) {
      const owner = pages.find((p) => p["id"] === block["page_id"]);
      addDesignError(errors, "block_without_items", `区块“${String(block["name"])}”没有字段或操作`, { line: Number(block["line"]), path: [owner ? owner["name"] : "", block["name"]] });
    }
  }

  let summaryPresent = false;
  const summaryNames: string[] = [];
  for (let headingIndex = 0; headingIndex < headings.length; headingIndex += 1) {
    const heading = headings[headingIndex];
    if (!heading || !normalizeLabel(heading.title).startsWith("页面清单")) continue;
    summaryPresent = true;
    const { tableStart, headers, rows } = tableAfterHeading(lines, headings, headingIndex);
    const pageCol = headers.indexOf("页面");
    if (pageCol < 0) {
      addDesignError(errors, "invalid_page_summary_table", "页面清单必须包含“页面”列", { line: tableStart ?? heading.line, path: [heading.title] });
      continue;
    }
    for (const row of rows) {
      const cell = row.cells[pageCol];
      if (cell !== undefined) {
        const name = pageCompareKey(normalizeLabel(cell));
        if (name) summaryNames.push(name);
      }
    }
  }
  if (summaryPresent) {
    const detailNames = pages.map((p) => pageCompareKey(String(p["name"] ?? "")));
    for (const name of new Set(summaryNames)) {
      if (!detailNames.includes(name)) addDesignError(errors, "page_summary_missing_detail", `页面清单中的“${name}”没有正式页面定义`);
    }
    for (const page of pages) {
      if (!summaryNames.includes(pageCompareKey(String(page["name"] ?? "")))) {
        addDesignError(errors, "page_detail_missing_summary", `正式页面“${String(page["name"])}”未出现在页面清单中`, { line: Number(page["line"]), path: [page["name"]] });
      }
    }
  }

  const pagesPublic = pages.map((page) => {
    const pub = publicNode(page);
    if (page["inherited_from"]) pub["inherited_from"] = page["inherited_from"];
    const rawBlocks = asRecordArray(page["blocks"]);
    pub["blocks"] = rawBlocks.map((block) => {
      const bPub = publicBlock(block);
      const bFields = asRecordArray(block["fields"]);
      const bOps = asRecordArray(block["operations"]);
      bPub["fields"] = bFields.map((f) => ({ ...publicNode(f), page_id: f["page_id"], block_id: f["block_id"] }));
      bPub["operations"] = bOps.map((o) => ({ ...publicNode(o), page_id: o["page_id"], block_id: o["block_id"] }));
      return bPub;
    });
    return pub;
  });

  const { stateMachines, errors: smErrors } = extractStateMachines(content);
  errors.push(...smErrors);

  return {
    schema_version: SCHEMA_VERSION,
    artifact_path: "output/design/设计集清单.json",
    design_sha256: designSha256,
    pages: pagesPublic,
    blocks: blocks.map(publicBlock),
    fields: fields.map((f) => ({ ...publicNode(f), page_id: f["page_id"], block_id: f["block_id"] })),
    operations: operations.map((o) => ({ ...publicNode(o), page_id: o["page_id"], block_id: o["block_id"] })),
    states: extractStatesFromPages(pages),
    state_machines: stateMachines,
    errors,
    summary: { pages: pages.length, blocks: blocks.length, fields: fields.length, operations: operations.length, errors: errors.length },
  };
}

export function parseNonModuleDesign(content: string, digest: string, ftype: string): Record<string, unknown> {
  const headings = splitHeadingLines(content);
  const res = ftype === "system" || ftype === "contract" ? extractStateMachines(content) : { stateMachines: [], errors: [] };
  return {
    schema_version: SCHEMA_VERSION, file_sha256: digest, pages: [], blocks: [], fields: [], operations: [], states: [],
    state_machines: res.stateMachines, errors: res.errors,
    headings: headings.map((h) => ({ level: h.level, title: h.title, line: h.line })),
  };
}

export function extractDocumentEntities(content: string): Record<string, unknown>[] {
  const lines = splitLines(content);
  const headings = splitHeadingLines(content);
  const nodes: MutableEntityNode[] = [];
  const out: Record<string, unknown>[] = [];
  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index];
    if (!heading || !heading.entity_type || !heading.name) continue;
    const parent = nearestParent(nodes, heading.level);
    const node: MutableEntityNode = {
      type: heading.entity_type, name: heading.name, line: heading.line, level: heading.level, scope_end: lines.length,
      parent, path: [], id: "", attributes: extractAttributes(segmentForHeading(lines, headings, index), heading.entity_type), source_format: "heading",
    };
    nodes.push(node);
    out.push({ type: node.type, name: node.name, line: node.line, level: node.level, attributes: node.attributes, parent, page_name: ancestorName(parent, "page"), block_name: ancestorName(parent, "block") });
  }
  return out;
}
