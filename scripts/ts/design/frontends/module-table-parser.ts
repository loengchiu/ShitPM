/**
 * 模块设计文档的表格字段/操作解析与公共节点投影辅助（自 module-parser.ts 拆分）。
 */

import { asStringRecord } from "../guards.ts";
import {
  FIELD_TABLE_ATTRIBUTE_KEYS,
  FIELD_TABLE_HEADERS,
  OPERATION_TABLE_ATTRIBUTE_KEYS,
  OPERATION_TABLE_HEADERS,
  addDesignError,
  allTablesInRange,
  indexHeadingScopeEnd,
  makeId,
  normalizeLabel,
  sortRecordKeys,
  tableAfterHeading,
  tupleEquals,
  type MutableEntityNode,
  type RawHeading,
} from "./common.ts";

export function scopedParent(
  nodes: readonly MutableEntityNode[],
  entityType: string,
  lineNo: number,
): MutableEntityNode | null {
  let best: MutableEntityNode | null = null;
  for (const node of nodes) {
    if (node.type === entityType && node.line < lineNo && node.scope_end >= lineNo) {
      if (best === null || node.level > best.level || (node.level === best.level && node.line > best.line)) {
        best = node;
      }
    }
  }
  return best;
}

function newTableNode(
  entityType: string,
  name: string,
  lineNo: number,
  parent: MutableEntityNode,
  attributes: Record<string, string>,
): MutableEntityNode {
  const path = [...parent.path, name];
  return {
    type: entityType,
    name,
    line: lineNo,
    level: parent.level + 1,
    scope_end: lineNo,
    parent,
    path,
    id: makeId(entityType, path),
    attributes,
    source_format: "table",
  };
}

export function publicNode(item: Record<string, unknown>): Record<string, unknown> {
  return {
    id: item["id"],
    name: item["name"],
    line: item["line"],
    attributes: sortRecordKeys(asStringRecord(item["attributes"])),
  };
}

export function publicBlock(block: Record<string, unknown>): Record<string, unknown> {
  const pub: Record<string, unknown> = { ...publicNode(block), page_id: block["page_id"] };
  if ("conventional_readonly_fields" in block && Array.isArray(block["conventional_readonly_fields"])) {
    pub["conventional_readonly_fields"] = [...block["conventional_readonly_fields"]];
  }
  return pub;
}

export function parseTableEntityNodes(
  lines: readonly string[],
  headings: readonly RawHeading[],
  entityNodes: readonly MutableEntityNode[],
  errors: Record<string, unknown>[],
): MutableEntityNode[] {
  const tableNodes: MutableEntityNode[] = [];
  const explicitTableRanges: Array<[number, number]> = [];

  for (let headingIndex = 0; headingIndex < headings.length; headingIndex += 1) {
    const heading = headings[headingIndex];
    if (!heading) continue;
    const title = normalizeLabel(heading.title);
    if (title !== "字段表" && title !== "操作表") continue;
    const entityType = title === "字段表" ? "field" : "operation";
    const expectedHeaders = entityType === "field" ? FIELD_TABLE_HEADERS : OPERATION_TABLE_HEADERS;
    const attributeKeys = entityType === "field" ? FIELD_TABLE_ATTRIBUTE_KEYS : OPERATION_TABLE_ATTRIBUTE_KEYS;
    const invalidCode = entityType === "field" ? "invalid_field_table_headers" : "invalid_operation_table_headers";
    const { tableStart, headers, rows } = tableAfterHeading(lines, headings, headingIndex);
    if (tableStart !== null) {
      const lastRow = rows[rows.length - 1];
      explicitTableRanges.push([tableStart, lastRow ? lastRow.line : tableStart + 1]);
    }
    const marker = { line: tableStart ?? heading.line, path: [heading.title] };
    if (!tupleEquals(headers, expectedHeaders)) {
      addDesignError(errors, invalidCode, `${title}表头必须严格为：${expectedHeaders.join(" | ")}；实际为：${headers.length > 0 ? headers.join(" | ") : "未找到有效表格"}`, marker);
      continue;
    }
    const parent = scopedParent(entityNodes, "block", heading.line);
    if (parent === null) {
      addDesignError(errors, "item_without_block", `${title}必须位于页面区块下`, marker);
      continue;
    }
    for (const row of rows) {
      const rowMarker = { line: row.line, path: parent.path };
      if (!row.cells.some(Boolean)) continue;
      if (row.cells.length !== expectedHeaders.length) {
        addDesignError(errors, "invalid_table_row", `${title}第 ${row.line} 行列数应为 ${expectedHeaders.length}，实际为 ${row.cells.length}`, rowMarker);
        continue;
      }
      const name = normalizeLabel(row.cells[0] ?? "");
      if (!name) {
        addDesignError(errors, "missing_entity_name", `${entityType} 名称不能为空`, rowMarker);
        continue;
      }
      const attributes: Record<string, string> = {};
      for (let pos = 0; pos < attributeKeys.length; pos += 1) {
        const k = attributeKeys[pos];
        if (k) attributes[k] = row.cells[pos + 1] ?? "";
      }
      tableNodes.push(newTableNode(entityType, name, row.line, parent, attributes));
    }
  }

  for (let headingIndex = 0; headingIndex < headings.length; headingIndex += 1) {
    const heading = headings[headingIndex];
    if (!heading || heading.entity_type !== "block") continue;
    const blockNode = entityNodes.find((n) => n.type === "block" && n.line === heading.line);
    if (!blockNode) continue;
    const blockStart = heading.line + 1;
    const blockEnd = indexHeadingScopeEnd(headings, headingIndex, lines.length);
    for (const tbl of allTablesInRange(lines, blockStart, blockEnd, explicitTableRanges)) {
      const isField = tupleEquals(tbl.headers, FIELD_TABLE_HEADERS);
      const isOp = tupleEquals(tbl.headers, OPERATION_TABLE_HEADERS);
      if (!isField && !isOp) continue;
      const tableEntityType = isField ? "field" : "operation";
      const attrKeys = isField ? FIELD_TABLE_ATTRIBUTE_KEYS : OPERATION_TABLE_ATTRIBUTE_KEYS;
      const parent = scopedParent(entityNodes, "block", tbl.line);
      if (parent === null || parent.line !== blockNode.line) continue;
      for (const row of tbl.rows) {
        if (!row.cells.some(Boolean)) continue;
        if (row.cells.length !== tbl.headers.length) {
          addDesignError(errors, "invalid_table_row", `区块“${heading.name ?? ""}”第 ${row.line} 行列数应为 ${tbl.headers.length}，实际为 ${row.cells.length}`, { line: row.line, path: parent.path });
          continue;
        }
        const name = normalizeLabel(row.cells[0] ?? "");
        if (!name) {
          addDesignError(errors, "missing_entity_name", `${tableEntityType} 名称不能为空`, { line: row.line, path: parent.path });
          continue;
        }
        const attributes: Record<string, string> = {};
        for (let pos = 0; pos < attrKeys.length; pos += 1) {
          const k = attrKeys[pos];
          if (k) attributes[k] = row.cells[pos + 1] ?? "";
        }
        tableNodes.push(newTableNode(tableEntityType, name, row.line, parent, attributes));
      }
    }
  }

  return tableNodes;
}
