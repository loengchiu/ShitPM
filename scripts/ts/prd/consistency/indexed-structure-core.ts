/**
 * prd-consistency-check 基于 Design Index 的结构对账与页面正文落点检查核心。
 */

import { isUnsupportedFormat } from "../../design/index.ts";
import {
  PAGE_CODE_PREFIX_RE,
  buildPageCollisionKeys,
  collisionMapKey,
  isPlainRecord,
  normalizePageMatchKey,
  parseHeadings,
  parseTables,
  splitLines,
  stripHeadingNumber,
  type MarkdownHeading,
} from "../../lib/index.ts";
import { extractPrdPages } from "./extract-entities-core.ts";
import { extractPrdFields } from "./extract-fields-core.ts";
import { pageSectionHeadings } from "./sections-core.ts";
import { normalizeIndexedValue, stripFieldSuffix } from "./types-core.ts";

export interface IndexedExpectedEntity {
  readonly type: "page" | "block" | "field" | "operation";
  readonly name: string;
  readonly page_name: string | null;
  readonly block_name: string | null;
  readonly source_file_id: string | null;
  readonly attributes: Readonly<Record<string, unknown>>;
}

export function indexedExpectedEntities(index: Readonly<Record<string, unknown>>): IndexedExpectedEntity[] {
  const pages = Array.isArray(index["pages"]) ? index["pages"].filter(isPlainRecord) : [];
  const blocks = Array.isArray(index["blocks"]) ? index["blocks"].filter(isPlainRecord) : [];
  const pagesById = new Map<string, Record<string, unknown>>();
  const blocksById = new Map<string, Record<string, unknown>>();
  for (const p of pages) {
    if (typeof p["id"] === "string") pagesById.set(p["id"], p);
  }
  for (const b of blocks) {
    if (typeof b["id"] === "string") blocksById.set(b["id"], b);
  }

  const expected: IndexedExpectedEntity[] = [];
  for (const page of pages) {
    const pName = typeof page["name"] === "string" ? page["name"] : "";
    const pSid = typeof page["source_file_id"] === "string" ? page["source_file_id"] : null;
    if (pName) {
      expected.push({
        type: "page",
        name: pName,
        page_name: null,
        block_name: null,
        source_file_id: pSid,
        attributes: isPlainRecord(page["attributes"]) ? page["attributes"] : {},
      });
    }
    for (const block of Array.isArray(page["blocks"]) ? page["blocks"] : []) {
      if (!isPlainRecord(block)) continue;
      const bName = typeof block["name"] === "string" ? block["name"] : "";
      if (bName) {
        expected.push({
          type: "block",
          name: bName,
          page_name: pName || null,
          block_name: null,
          source_file_id: pSid,
          attributes: isPlainRecord(block["attributes"]) ? block["attributes"] : {},
        });
      }
    }
  }
  for (const [entityType, key] of [["field", "fields"], ["operation", "operations"]] as const) {
    const items = Array.isArray(index[key]) ? index[key].filter(isPlainRecord) : [];
    for (const item of items) {
      const name = typeof item["name"] === "string" ? item["name"] : "";
      if (!name) continue;
      const page = pagesById.get(String(item["page_id"] ?? ""));
      const block = blocksById.get(String(item["block_id"] ?? ""));
      const sid =
        (page && typeof page["source_file_id"] === "string" ? page["source_file_id"] : null) ??
        (typeof item["source_file_id"] === "string" ? item["source_file_id"] : null);
      expected.push({
        type: entityType,
        name,
        page_name: page && typeof page["name"] === "string" ? page["name"] : null,
        block_name: block && typeof block["name"] === "string" ? block["name"] : null,
        source_file_id: sid,
        attributes: isPlainRecord(item["attributes"]) ? item["attributes"] : {},
      });
    }
  }
  return expected;
}

export function compareIndexedStructure(
  index: Readonly<Record<string, unknown>> | null,
  content: string,
  scopeKind = "baseline",
): Record<string, unknown> {
  if (!index) {
    return {
      enabled: false,
      expected_count: 0,
      matched_count: 0,
      missing: [],
      absent: [],
      hallucinated: [],
      attribute_mismatch: [],
      not_evaluated: true,
    };
  }
  if (isUnsupportedFormat(index)) {
    return {
      enabled: false,
      expected_count: 0,
      matched_count: 0,
      missing: [],
      absent: [],
      hallucinated: [],
      attribute_mismatch: [],
    };
  }
  const expected = indexedExpectedEntities(index);
  if (expected.length === 0) {
    return {
      enabled: false,
      expected_count: 0,
      matched_count: 0,
      missing: [],
      absent: [],
      hallucinated: [],
      attribute_mismatch: [],
      diagnostics: Array.isArray(index["diagnostics"]) ? index["diagnostics"] : [],
    };
  }
  const pagesExpected = expected.filter((item) => item.type === "page");
  const fieldsExpected = expected.filter((item) => item.type === "field");
  const opsExpected = expected.filter((item) => item.type === "operation");

  const collidingKeys = buildPageCollisionKeys(
    pagesExpected.map((item) => [item.source_file_id ?? "", item.name] as const),
  );
  const expectedPageRawKeys = new Set(pagesExpected.map((i) => normalizePageMatchKey(i.name, false)));
  const expectedPageNonCollidingStripped = new Set(
    pagesExpected
      .filter((i) => !collidingKeys.has(collisionMapKey(i.source_file_id ?? "", normalizePageMatchKey(i.name, true))))
      .map((i) => normalizePageMatchKey(i.name, true)),
  );
  const expectedPageUnprefixedNonColliding = new Set(
    pagesExpected
      .filter(
        (i) =>
          !PAGE_CODE_PREFIX_RE.test(i.name.trim()) &&
          !collidingKeys.has(collisionMapKey(i.source_file_id ?? "", normalizePageMatchKey(i.name, true))),
      )
      .map((i) => normalizePageMatchKey(i.name, true)),
  );
  const expectedFieldNames = new Set(fieldsExpected.map((i) => normalizeIndexedValue(i.name)));
  const conventionalReadonlyNames = new Set<string>();
  const indexBlocks = Array.isArray(index["blocks"]) ? index["blocks"].filter(isPlainRecord) : [];
  for (const block of indexBlocks) {
    const names = Array.isArray(block["conventional_readonly_fields"]) ? block["conventional_readonly_fields"] : [];
    for (const nm of names) {
      if (typeof nm === "string" && nm) {
        conventionalReadonlyNames.add(nm);
        conventionalReadonlyNames.add(normalizeIndexedValue(nm));
      }
    }
  }
  const knownFieldNames = new Set<string>([
    ...fieldsExpected.map((i) => i.name),
    ...expectedFieldNames,
    ...conventionalReadonlyNames,
  ]);
  const headings = parseHeadings(content);
  const tables = parseTables(content, headings);
  const prdPages = extractPrdPages(headings);
  const prdFields = extractPrdFields(headings, tables, content, { knownFields: knownFieldNames });

  const prdPageRawKeys = new Set(prdPages.map((n) => normalizePageMatchKey(n, false)));
  const prdPageUnprefixedKeys = new Set(
    prdPages.filter((n) => !PAGE_CODE_PREFIX_RE.test(n.trim())).map((n) => normalizePageMatchKey(n, true)),
  );
  const prdPageStrippedAllKeys = new Set(prdPages.map((n) => normalizePageMatchKey(n, true)));
  const prdFieldNames = new Set(prdFields.map((f) => normalizeIndexedValue(f.name)).filter(Boolean));

  const pageIsPresent = (rawPageName: string, sid: string): boolean => {
    const rawK = normalizePageMatchKey(rawPageName, false);
    const strippedK = normalizePageMatchKey(rawPageName, true);
    if (!strippedK) return false;
    if (prdPageRawKeys.has(rawK)) return true;
    if (collidingKeys.has(collisionMapKey(sid, strippedK))) return false;
    if (PAGE_CODE_PREFIX_RE.test(rawPageName.trim())) return prdPageUnprefixedKeys.has(strippedK);
    return prdPageStrippedAllKeys.has(strippedK);
  };

  const pageMissing =
    scopeKind === "delta"
      ? []
      : pagesExpected.filter((item) => !pageIsPresent(item.name, item.source_file_id ?? ""));

  const docTextNormalized = normalizeIndexedValue(content);
  const fieldMissing: IndexedExpectedEntity[] = [];
  const fieldAbsent: IndexedExpectedEntity[] = [];
  const conventionalReadonlyNorm = new Set(
    [...conventionalReadonlyNames].map((nm) => normalizeIndexedValue(nm)),
  );
  for (const item of fieldsExpected) {
    const normName = normalizeIndexedValue(item.name);
    if (prdFieldNames.has(normName) || conventionalReadonlyNorm.has(normName)) continue;
    if (scopeKind === "delta" && !item.page_name) continue;
    if (item.page_name && !pageIsPresent(item.page_name, item.source_file_id ?? "")) continue;
    if (normName && docTextNormalized.includes(normName)) fieldMissing.push(item);
    else fieldAbsent.push(item);
  }

  const prdPageIsExpected = (name: string): boolean => {
    const rawK = normalizePageMatchKey(name, false);
    if (expectedPageRawKeys.has(rawK)) return true;
    const strippedK = normalizePageMatchKey(name, true);
    if (PAGE_CODE_PREFIX_RE.test(name.trim())) return expectedPageUnprefixedNonColliding.has(strippedK);
    return expectedPageNonCollidingStripped.has(strippedK);
  };
  const pageHallucinated = [...new Set(prdPages)]
    .sort()
    .filter((n) => !prdPageIsExpected(n))
    .map((name) => ({ type: "page", name }));

  const expectedStems = new Map<string, string>();
  for (const en of expectedFieldNames) {
    const st = stripFieldSuffix(en);
    if (st.length >= 2) expectedStems.set(st, en);
  }
  const fieldHallucinated: Array<{ type: string; name: string }> = [];
  const fieldNameVariants: Array<Record<string, unknown>> = [];
  for (const field of prdFields) {
    if (!field.name) continue;
    const normVal = normalizeIndexedValue(field.name);
    const normNoSlash = normVal.replaceAll("/", "");
    if (
      expectedFieldNames.has(normVal) ||
      expectedFieldNames.has(normNoSlash) ||
      conventionalReadonlyNames.has(normVal) ||
      conventionalReadonlyNames.has(normNoSlash)
    ) {
      continue;
    }
    const prdStem = stripFieldSuffix(normVal);
    let isVariant = false;
    if (prdStem && expectedStems.has(prdStem)) {
      isVariant = true;
    } else {
      for (const [enStem, en] of expectedStems) {
        if (en.includes(normVal) || (prdStem.length >= 2 && enStem.includes(prdStem))) {
          isVariant = true;
          break;
        }
      }
    }
    if (isVariant) {
      fieldNameVariants.push({
        type: "field",
        name: field.name,
        issue: "name_variant",
        note: "与 Design 索引字段名存在变体或包含关系，需语义判断是否为同一字段",
      });
    } else {
      fieldHallucinated.push({ type: "field", name: field.name });
    }
  }

  return {
    enabled: expected.length > 0,
    expected_count: pagesExpected.length + fieldsExpected.length + opsExpected.length,
    matched_count: expected.length - pageMissing.length - fieldMissing.length - fieldAbsent.length,
    missing: [...pageMissing, ...fieldMissing],
    absent: fieldAbsent,
    hallucinated: [...pageHallucinated, ...fieldHallucinated],
    attribute_mismatch: [],
    field_name_variants: fieldNameVariants,
    operations: {
      expected_count: opsExpected.length,
      matched_count: 0,
      note: "Design 操作与 PRD 动作不做一对一名称匹配：动作是否完整承接需语义判断，由生成回读与 Review 负责。",
    },
  };
}

export function findPageBodyLandingIssues(
  content: string,
  headings: readonly MarkdownHeading[],
  expectedPageNames: readonly string[],
  options: {
    readonly collidingKeys?: ReadonlySet<string> | null;
    readonly pageSourceIds?: ReadonlyMap<string, ReadonlySet<string>> | null;
  } = {},
): {
  readonly body_omissions: Array<Record<string, unknown>>;
  readonly page_merges: Array<Record<string, unknown>>;
  readonly not_evaluated: boolean;
  readonly reason?: string;
} {
  const pageHeadings = pageSectionHeadings(headings);
  if (pageHeadings.length === 0) {
    return {
      body_omissions: [],
      page_merges: [],
      not_evaluated: true,
      reason: "未找到模块下的页面节标题，页面正文落点未检查。",
    };
  }
  const bodyLines = splitLines(content);
  const headingTitles = pageHeadings.map((h) => stripHeadingNumber(h.title));
  const headingRawKeys = new Set(headingTitles.filter(Boolean).map((t) => normalizePageMatchKey(t, false)));
  const headingUnprefixedKeys = new Set(
    headingTitles
      .filter((t) => t && !PAGE_CODE_PREFIX_RE.test(t.trim()))
      .map((t) => normalizePageMatchKey(t, true)),
  );
  const headingStrippedAllKeys = new Set(
    headingTitles.filter(Boolean).map((t) => normalizePageMatchKey(t, true)),
  );

  const bodyOmissions: Array<Record<string, unknown>> = [];
  const pageMerges: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  const colliding = options.collidingKeys;
  const pageSids = options.pageSourceIds;

  for (const name of expectedPageNames) {
    const norm = normalizePageMatchKey(name, false);
    const strippedKey = normalizePageMatchKey(name, true);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    if (headingRawKeys.has(norm)) continue;
    const sids = pageSids?.get(name);
    let isColliding = false;
    if (colliding && sids) {
      for (const sid of sids) {
        if (colliding.has(collisionMapKey(sid, strippedKey))) {
          isColliding = true;
          break;
        }
      }
    }
    if (!isColliding && strippedKey) {
      const dHasPrefix = PAGE_CODE_PREFIX_RE.test(name.trim());
      if ((dHasPrefix ? headingUnprefixedKeys : headingStrippedAllKeys).has(strippedKey)) continue;
    }
    const normNeedle = normalizePageMatchKey(name, true);
    const rawNeedle = normalizePageMatchKey(name, false);
    const merged = bodyLines.some((line) => {
      const hay = normalizePageMatchKey(line, false);
      const matchesName =
        (normNeedle.length > 0 && hay.includes(normNeedle)) ||
        (rawNeedle.length > 0 && hay.includes(rawNeedle));
      return matchesName && (line.includes("合并") || line.includes("并入"));
    });
    if (merged) {
      pageMerges.push({
        type: "page",
        name,
        issue: "page_merged",
        note: "页面在模块下与另一页面合并或并入，交 Review 判断合并是否丢失业务结果",
      });
    } else {
      bodyOmissions.push({
        type: "page",
        name,
        issue: "page_body_omission",
        note: "页面未在模块下形成页面节标题，交 Review 判断是否漏页或需补正文",
      });
    }
  }
  return { body_omissions: bodyOmissions, page_merges: pageMerges, not_evaluated: false };
}
