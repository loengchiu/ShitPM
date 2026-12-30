/**
 * `scripts/ts/prd/` 唯一公共出口。
 */

export * from "./lint/types-core.ts";
export * from "./lint/scanner-core.ts";
export * from "./lint/rules-basic-core.ts";
export * from "./lint/rules-hygiene-core.ts";
export * from "./lint/rules-contract-core.ts";
export * from "./lint/runner-core.ts";

export * from "./scaffold/types-core.ts";
export * from "./scaffold/context-core.ts";
export * from "./scaffold/render-core.ts";
export * from "./scaffold/render-sections-core.ts";
export * from "./scaffold/merge-core.ts";
export * from "./scaffold/slots-core.ts";
export * from "./scaffold/plan-core.ts";
export * from "./scaffold/slots-io-core.ts";

export {
  COMMON_FIELD_SUFFIXES,
  NON_CONCRETE_STATE_NAMES,
  PROCESS_OR_DISPLAY_STATE_MARKERS,
  FIELD_SPLIT_RE,
  ACTION_FRAGMENT_RE,
  ROLE_SUSPICIOUS_PATTERN,
  PRD_MODULE_SECTION_HEADINGS,
  MODULE_PUBLIC_RULES_HEADING,
  ROLE_PERMISSION_HEADING,
  PAGE_BASE_RULES_HEADING,
  ACCEPTANCE_HEADING,
  FIELD_SPEC_HEADING,
  PAGE_REQUIRED_KEYS,
  PAGE_HEADING_PATTERN,
  STRUCTURE_CONTAINER_HEADINGS,
  SECTION_ALIASES,
  isWildcardRole,
  normalizeIndexedValue,
  stripFieldSuffix,
  cleanObjectName,
  normalizeFieldTitle,
  splitFieldTokens,
  splitStateTokens,
  fuzzyPageMatch,
  fuzzyStateMatch,
  normalizeType,
  normalizeScalar,
  parseEnumValues,
  normalizeEnumValue,
  looksLikeEnumDeclaration,
  normalizeModuleName,
  moduleMatchKey,
  type PrdModuleRange,
  type PrdFieldRecord,
  type PrdPermPair,
  type DesignPermFact,
  type PrdConsistencyOptions,
  type PrdConsistencyResult,
} from "./consistency/types-core.ts";
export * from "./consistency/sections-core.ts";
export * from "./consistency/structure-core.ts";
export * from "./consistency/extract-fields-core.ts";
export * from "./consistency/extract-entities-core.ts";
export * from "./consistency/compare-fields-core.ts";
export * from "./consistency/compare-perms-core.ts";
export * from "./consistency/design-facts-core.ts";
export * from "./consistency/indexed-structure-core.ts";
export * from "./consistency/pipeline-core.ts";
export * from "./consistency/report-core.ts";

export * from "./scaffold-check/types-core.ts";
export * from "./scaffold-check/markers-core.ts";
export * from "./scaffold-check/prd-core.ts";

export * from "./review/dedupe-core.ts";
export * from "./review/collect-core.ts";
export * from "./review/report-core.ts";
