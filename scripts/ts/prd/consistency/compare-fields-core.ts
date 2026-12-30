/**
 * prd-consistency-check 实体集合、字段集合、字段属性与内部字段交付对比核心。
 */

import { isPlainRecord } from "../../lib/index.ts";
import {
  cleanObjectName,
  normalizeEnumValue,
  normalizeFieldTitle,
  normalizeScalar,
  normalizeType,
  parseEnumValues,
  type PrdFieldRecord,
} from "./types-core.ts";

export type FuzzyMatchFn = (
  name: string,
  titleToId: Readonly<Record<string, string>>,
) => string | null;

export interface EntityCompareResult {
  readonly missing: string[];
  readonly hallucinated: string[];
  readonly matched_count: number;
}

export function tryMatch(
  name: string,
  nameToId: Readonly<Record<string, string>>,
  fuzzyFn?: FuzzyMatchFn | null,
): string | null {
  if (name in nameToId) return name;
  if (fuzzyFn) {
    const matchedId = fuzzyFn(name, nameToId);
    if (matchedId) {
      for (const [t, eid] of Object.entries(nameToId)) {
        if (eid === matchedId) return t;
      }
    }
  }
  return null;
}

export function compareEntities(
  designItems: readonly string[],
  prdItems: readonly string[],
  designTitleToId: Readonly<Record<string, string>>,
  fuzzyFn?: FuzzyMatchFn | null,
): EntityCompareResult {
  const designSet = new Set(designItems);
  const prdSet = new Set(prdItems);
  const matchedDesign = new Set<string>();
  const matchedPrd = new Set<string>();

  for (const prdItem of prdSet) {
    const matched = tryMatch(prdItem, designTitleToId, fuzzyFn);
    if (matched) {
      matchedDesign.add(matched);
      matchedPrd.add(prdItem);
    }
  }
  return {
    missing: [...designSet].filter((d) => !matchedDesign.has(d)).sort(),
    hallucinated: [...prdSet].filter((p) => !matchedPrd.has(p)).sort(),
    matched_count: matchedDesign.size,
  };
}

export function compareFieldSets(
  designFields: readonly Record<string, unknown>[],
  prdFields: readonly PrdFieldRecord[],
  designTitleToId: Readonly<Record<string, string>>,
  fuzzyFn?: FuzzyMatchFn | null,
  designContextTitles?: ReadonlySet<string> | null,
): {
  missing: string[];
  hallucinated: string[];
  matched_count: number;
  merged_split_unmatched: Array<Record<string, unknown>>;
} {
  const designItems = designFields
    .filter((f) => typeof f["title"] === "string")
    .map((f) => {
      const title = String(f["title"]);
      return { title, norm: normalizeFieldTitle(title) };
    });
  const prdItems = prdFields.map((f) => ({
    name: f.name,
    norm: normalizeFieldTitle(f.name),
    mergedSplit: Boolean(f.merged_split),
  }));

  const matchedDesign = new Set<string>();
  const matchedPrd = new Set<string>();
  for (const p of prdItems) {
    let matched: string | null = null;
    if (p.name in designTitleToId) {
      matched = p.name;
    } else {
      const hit = designItems.find((d) => d.title === p.name || d.norm === p.norm);
      if (hit) matched = hit.title;
    }
    if (matched === null && fuzzyFn) {
      const matchedId = fuzzyFn(p.name, designTitleToId);
      if (matchedId) {
        for (const [t, eid] of Object.entries(designTitleToId)) {
          if (eid === matchedId) {
            matched = t;
            break;
          }
        }
      }
    }
    if (matched) {
      matchedDesign.add(matched);
      matchedPrd.add(p.name);
    }
  }

  const missing = [...new Set(designItems.map((d) => d.title))]
    .filter((t) => !matchedDesign.has(t))
    .sort();
  const hallucinated: string[] = [];
  const mergedSplitUnmatched: Array<Record<string, unknown>> = [];
  for (const p of prdItems) {
    if (matchedPrd.has(p.name)) continue;
    if (p.mergedSplit) {
      mergedSplitUnmatched.push({ name: p.name, issue: "merged_split_unmatched" });
    } else {
      hallucinated.push(p.name);
    }
  }
  const hallucinatedKept: string[] = [];
  for (const name of hallucinated) {
    const norm = normalizeFieldTitle(name);
    if (designContextTitles && (designContextTitles.has(name) || designContextTitles.has(norm))) {
      mergedSplitUnmatched.push({ name, issue: "object_or_page_reference" });
    } else if (name.endsWith("状态") && "状态" in designTitleToId) {
      mergedSplitUnmatched.push({ name, issue: "state_name_variant" });
    } else {
      hallucinatedKept.push(name);
    }
  }
  return {
    missing,
    hallucinated: [...new Set(hallucinatedKept)].sort(),
    matched_count: matchedDesign.size,
    merged_split_unmatched: mergedSplitUnmatched,
  };
}

function attributePresentInPrd(designValue: unknown, prdValue: unknown): boolean {
  const designNorm = normalizeScalar(designValue);
  if (!designNorm) return true;
  return normalizeScalar(prdValue) === designNorm;
}

export function compareFieldAttributes(
  designFields: readonly Record<string, unknown>[],
  prdFields: readonly PrdFieldRecord[],
  fuzzyFn?: FuzzyMatchFn | null,
  designFieldObjects?: readonly Record<string, unknown>[] | null,
): { readonly mismatches: Array<Record<string, unknown>>; readonly merged_attr_skipped: number } {
  const sourceFields = designFieldObjects ?? designFields;
  const designItems = sourceFields
    .filter((f) => typeof f["title"] === "string")
    .map((f) => {
      const attrs = isPlainRecord(f["attributes"]) ? f["attributes"] : {};
      const title = String(f["title"]);
      return {
        title,
        titleNorm: normalizeFieldTitle(title),
        object: typeof f["object"] === "string" ? f["object"] : "",
        type: String(attrs["数据类型"] ?? ""),
        required: attrs["必填"] === true ? true : attrs["必填"] === false ? false : null,
        length: String(attrs["长度"] ?? ""),
        defaultVal: String(attrs["默认值"] ?? ""),
        enumValues: parseEnumValues(String(attrs["枚举值"] ?? "")),
        format: String(attrs["格式"] ?? ""),
        source: String(attrs["业务来源"] ?? ""),
      };
    });

  const findDesign = (prdName: string, prdObject: string) => {
    const norm = normalizeFieldTitle(prdName);
    const exact = designItems.filter((d) => d.title === prdName || d.titleNorm === norm);
    const fuzzy: typeof designItems = [];
    if (exact.length === 0 && fuzzyFn) {
      for (const d of designItems) {
        if (fuzzyFn(prdName, { [d.title]: d.title }) === d.title) fuzzy.push(d);
      }
    }
    const candidates = exact.length > 0 ? exact : fuzzy;
    if (candidates.length === 0) return { item: null, kind: "no_match" as const };
    if (candidates.length === 1 && candidates[0]) return { item: candidates[0], kind: "unique" as const };
    const objKey = cleanObjectName(prdObject);
    const byObject = candidates.filter(
      (d) => d.object && objKey && (objKey === d.object || objKey.includes(d.object) || d.object.includes(objKey)),
    );
    if (byObject.length === 1 && byObject[0]) return { item: byObject[0], kind: "by_object" as const };
    return { item: null, kind: "ambiguous" as const };
  };

  const mismatches: Array<Record<string, unknown>> = [];
  let mergedAttrSkipped = 0;
  const matchedPairs = new Set<string>();

  for (const prdField of prdFields) {
    if (prdField.merged_split) {
      mergedAttrSkipped += 1;
      continue;
    }
    const { item: design, kind } = findDesign(prdField.name, prdField.object);
    if (!design) {
      if (kind === "ambiguous") {
        mismatches.push({
          name: prdField.name,
          object: prdField.object,
          mismatch_kinds: ["same_name_ambiguous"],
          deterministic: false,
          reason: "同名字段存在多个 Design 候选且无法按对象区分，需人工判断",
        });
      }
      continue;
    }
    const pairKey = `${prdField.name}\u0000${design.title}`;
    if (matchedPairs.has(pairKey)) continue;
    matchedPairs.add(pairKey);

    const mismatchKinds: string[] = [];
    const dType = normalizeType(design.type);
    const pType = normalizeType(prdField.type);
    if (dType && pType && dType !== pType) mismatchKinds.push("type");

    if (design.required !== null && prdField.required !== null && design.required !== prdField.required) {
      mismatchKinds.push("required");
    } else if (design.required !== null && prdField.required === null && prdField.has_required_column) {
      mismatchKinds.push("required_missing");
    }

    if (!attributePresentInPrd(design.length, prdField.length)) mismatchKinds.push("length");
    if (!attributePresentInPrd(design.defaultVal, prdField.default)) mismatchKinds.push("default");
    if (!attributePresentInPrd(design.format, prdField.format)) mismatchKinds.push("format");
    if (!attributePresentInPrd(design.source, prdField.source)) mismatchKinds.push("source");

    const dEnumNorm = design.enumValues.map(normalizeEnumValue);
    const pEnumNorm = prdField.enum_values.map(normalizeEnumValue);
    const sameEnum = dEnumNorm.length === pEnumNorm.length && dEnumNorm.every((v, i) => v === pEnumNorm[i]);
    if (!sameEnum && (dEnumNorm.length > 0 || pEnumNorm.length > 0)) mismatchKinds.push("enum");

    if (mismatchKinds.length > 0) {
      const bothEnumPresent = design.enumValues.length > 0 && prdField.enum_values.length > 0;
      const deterministicKinds = mismatchKinds.filter(
        (k) => k !== "type" && !(k === "enum" && !bothEnumPresent),
      );
      const dEnumSet = new Set(dEnumNorm);
      const pEnumSet = new Set(pEnumNorm);
      mismatches.push({
        name: prdField.name,
        object: prdField.object,
        mismatch_kinds: mismatchKinds,
        deterministic: deterministicKinds.length > 0,
        design_type: design.type,
        prd_type: prdField.type,
        design_required: design.required,
        prd_required: prdField.required,
        design_length: design.length,
        prd_length: prdField.length,
        design_default: design.defaultVal,
        prd_default: prdField.default,
        design_enum_values: design.enumValues,
        prd_enum_values: prdField.enum_values,
        design_format: design.format,
        prd_format: prdField.format,
        design_source: design.source,
        prd_source: prdField.source,
        enum_missing: [...dEnumSet].filter((v) => !pEnumSet.has(v)).sort(),
        enum_hallucinated: [...pEnumSet].filter((v) => !dEnumSet.has(v)).sort(),
      });
    }
  }
  return { mismatches, merged_attr_skipped: mergedAttrSkipped };
}

export function compareInternalFieldDelivery(
  designNonPageFields: readonly Record<string, unknown>[],
  prdFields: readonly PrdFieldRecord[],
  designTitleToId: Readonly<Record<string, string>>,
  fuzzyFn?: FuzzyMatchFn | null,
): Array<Record<string, unknown>> {
  const issues: Array<Record<string, unknown>> = [];
  for (const entry of designNonPageFields) {
    const title = typeof entry["field_title"] === "string" ? entry["field_title"] : "";
    if (!title) continue;
    const matched = prdFields.find(
      (pf) => pf.name === title || tryMatch(pf.name, { [title]: designTitleToId[title] ?? title }, fuzzyFn) === title,
    );
    if (!matched) {
      issues.push({ name: title, issue: "missing" });
      continue;
    }
    if (!/内部|审计|关联|计算|历史|留痕|不在页面|不展示/.test(matched.description)) {
      issues.push({
        name: title,
        issue: "internal_usage_missing",
        prd_description: matched.description,
        design_reason: entry["reason"] ?? "",
      });
    }
  }
  return issues;
}
