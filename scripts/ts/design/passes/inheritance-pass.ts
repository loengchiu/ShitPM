/**
 * Design Index 同构页继承展开 pass（迁自 scripts/python/design-index.py）。
 */

import { isPlainRecord } from "../../lib/index.ts";
import { asRecordArray, asStringArray, asStringRecord, getRecord } from "../guards.ts";
import {
  REQUIRED_ATTRIBUTES,
  addDesignError,
  isExplicitEmpty,
  makeId,
  normalizeLabel,
  pageCompareKey,
} from "../frontends/common.ts";

export function pageMatchKey(value: string): string {
  return pageCompareKey(normalizeLabel(value || ""));
}

export function findEarlierPage(
  pages: readonly Record<string, unknown>[],
  name: string,
  currentId: string,
): Record<string, unknown> | null {
  const wanted = pageMatchKey(name);
  if (!wanted) {
    return null;
  }
  for (let i = pages.length - 1; i >= 0; i -= 1) {
    const candidate = pages[i];
    if (!candidate || candidate["id"] === currentId) {
      continue;
    }
    if (pageMatchKey(String(candidate["name"] ?? "")) === wanted) {
      return candidate;
    }
  }
  return null;
}

function nonemptyAttributes(attrs: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(getRecord(attrs))) {
    const s = String(v ?? "").trim();
    if (s) {
      out[k] = s;
    }
  }
  return out;
}

function attrsEqual(a: unknown, b: unknown): boolean {
  const na = nonemptyAttributes(a);
  const nb = nonemptyAttributes(b);
  const ka = Object.keys(na).sort();
  const kb = Object.keys(nb).sort();
  if (ka.length !== kb.length) {
    return false;
  }
  return ka.every((k, idx) => k === kb[idx] && na[k] === nb[k]);
}

function cloneItemForBlock(
  item: Readonly<Record<string, unknown>>,
  entityType: string,
  page: Readonly<Record<string, unknown>>,
  blockName: string,
): Record<string, unknown> {
  const pageName = String(page["name"] ?? "");
  const name = String(item["name"] ?? "");
  const attrs = asStringRecord(item["attributes"]);
  return {
    id: makeId(entityType, [pageName, blockName, name]),
    name,
    line: item["line"],
    attributes: attrs,
    page_id: page["id"],
    block_id: makeId("block", [pageName, blockName]),
  };
}

function cloneBlockForPage(
  block: Readonly<Record<string, unknown>>,
  page: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const pageName = String(page["name"] ?? "");
  const blockName = String(block["name"] ?? "");
  const attrs = asStringRecord(block["attributes"]);
  const fieldsList: Record<string, unknown>[] = [];
  const opsList: Record<string, unknown>[] = [];
  const clone: Record<string, unknown> = {
    id: makeId("block", [pageName, blockName]),
    name: blockName,
    line: block["line"],
    attributes: attrs,
    page_id: page["id"],
    fields: fieldsList,
    operations: opsList,
  };
  if ("conventional_readonly_fields" in block && Array.isArray(block["conventional_readonly_fields"])) {
    clone["conventional_readonly_fields"] = asStringArray(block["conventional_readonly_fields"]);
  }
  for (const item of asRecordArray(block["fields"])) {
    fieldsList.push(cloneItemForBlock(item, "field", page, blockName));
  }
  for (const item of asRecordArray(block["operations"])) {
    opsList.push(cloneItemForBlock(item, "operation", page, blockName));
  }
  return clone;
}

function mergeInheritedBlock(
  clone: Record<string, unknown>,
  override: Readonly<Record<string, unknown>>,
  page: Readonly<Record<string, unknown>>,
  errors: Record<string, unknown>[],
): void {
  const baseAttrs = asStringRecord(clone["attributes"]);
  if (isPlainRecord(override["attributes"])) {
    clone["attributes"] = {
      ...baseAttrs,
      ...asStringRecord(override["attributes"]),
    };
  }
  if ("conventional_readonly_fields" in override && Array.isArray(override["conventional_readonly_fields"])) {
    const existing = asStringArray(clone["conventional_readonly_fields"]);
    for (const name of asStringArray(override["conventional_readonly_fields"])) {
      if (!existing.includes(name)) {
        existing.push(name);
      }
    }
    clone["conventional_readonly_fields"] = existing;
  }

  for (const [key, entityType] of [["fields", "field"], ["operations", "operation"]] as const) {
    const cloneList = asRecordArray(clone[key]);
    clone[key] = cloneList;
    const byName = new Map<string, Record<string, unknown>>();
    for (const item of cloneList) {
      byName.set(String(item["name"] ?? ""), item);
    }
    for (const item of asRecordArray(override[key])) {
      const name = String(item["name"] ?? "");
      const existing = byName.get(name);
      if (existing) {
        if (attrsEqual(existing["attributes"], item["attributes"])) {
          addDesignError(
            errors,
            "inheritance_conflict",
            `同构页“${String(page["name"])}”的${entityType}“${name}”重复写了与主规格完全相同的定义；应省略或只写差异`,
            { line: typeof item["line"] === "number" ? item["line"] : undefined, path: [page["name"], clone["name"], name] },
          );
        }
        existing["attributes"] = {
          ...asStringRecord(existing["attributes"]),
          ...asStringRecord(item["attributes"]),
        };
      } else {
        const added = cloneItemForBlock(item, entityType, page, String(clone["name"] ?? ""));
        cloneList.push(added);
        byName.set(name, added);
      }
    }
  }

  const ovFields = Array.isArray(override["fields"]) ? override["fields"] : [];
  const ovOps = Array.isArray(override["operations"]) ? override["operations"] : [];
  if (ovFields.length === 0 && ovOps.length === 0 && !("conventional_readonly_fields" in override)) {
    if (attrsEqual(override["attributes"], baseAttrs)) {
      addDesignError(
        errors,
        "inheritance_conflict",
        `同构页“${String(page["name"])}”的区块“${String(clone["name"])}”重复写了与主规格完全相同的定义；应省略或只写差异`,
        { line: typeof override["line"] === "number" ? override["line"] : undefined, path: [page["name"], clone["name"]] },
      );
    }
  }
}

export function finalizeInheritance(
  pages: Record<string, unknown>[],
  blocks: Record<string, unknown>[],
  fields: Record<string, unknown>[],
  operations: Record<string, unknown>[],
  errors: Record<string, unknown>[],
): void {
  for (const page of pages) {
    const inheritedFrom = page["inherited_from"];
    if (typeof inheritedFrom !== "string" || !inheritedFrom) {
      continue;
    }
    const target = pages.find((c) => c !== page && c["name"] === inheritedFrom);
    if (!target) {
      continue;
    }
    const childBlocks = asRecordArray(page["blocks"]);
    const childByName = new Map<string, Record<string, unknown>>();
    for (const blk of childBlocks) {
      childByName.set(String(blk["name"] ?? ""), blk);
    }
    const consumed: Record<string, unknown>[] = [];
    const added: Record<string, unknown>[] = [];
    for (const mainBlock of asRecordArray(target["blocks"])) {
      const clone = cloneBlockForPage(mainBlock, page);
      const override = childByName.get(String(mainBlock["name"] ?? ""));
      if (override) {
        consumed.push(override);
        mergeInheritedBlock(clone, override, page, errors);
      }
      added.push(clone);
    }

    const consumedBlockIds = new Set(consumed.map((b) => b["id"]));
    const consumedItemIds = new Set<unknown>();
    for (const blk of consumed) {
      for (const key of ["fields", "operations"] as const) {
        for (const item of asRecordArray(blk[key])) {
          consumedItemIds.add(item["id"]);
        }
      }
    }

    const newPageBlocks = [
      ...added,
      ...childBlocks.filter((b) => !consumedBlockIds.has(b["id"])),
    ];
    page["blocks"] = newPageBlocks;

    const keptBlocks = blocks.filter((b) => !consumedBlockIds.has(b["id"]));
    blocks.length = 0;
    blocks.push(...keptBlocks, ...added);

    const keptFields = fields.filter((f) => !consumedItemIds.has(f["id"]));
    const addedFields = added.flatMap((b) => asRecordArray(b["fields"]));
    fields.length = 0;
    fields.push(...keptFields, ...addedFields);

    const keptOps = operations.filter((o) => !consumedItemIds.has(o["id"]));
    const addedOps = added.flatMap((b) => asRecordArray(b["operations"]));
    operations.length = 0;
    operations.push(...keptOps, ...addedOps);

    for (const block of newPageBlocks) {
      for (const [key, entityType] of [["fields", "field"], ["operations", "operation"]] as const) {
        const required = REQUIRED_ATTRIBUTES[entityType] ?? [];
        for (const item of asRecordArray(block[key])) {
          const attrs = getRecord(item["attributes"]);
          const missing = required.filter((k) => isExplicitEmpty(attrs[k]));
          if (missing.length > 0) {
            addDesignError(
              errors,
              "missing_attribute",
              `${entityType} 缺少必填属性: ${missing.join(", ")}`,
              { line: typeof item["line"] === "number" ? item["line"] : undefined, path: [page["name"], block["name"], item["name"]] },
            );
          }
        }
      }
    }
  }
}
