/**
 * `scripts/ts/design/` 唯一公共出口（严禁兄弟域跨层钻入内部子文件）。
 */

export * from "./material-revision.ts";
export * from "./source-index-core.ts";
export * from "./glossary-core.ts";
export * from "./verification-core.ts";
export * from "./state-paths-core.ts";
export * from "./fingerprints-core.ts";
export * from "./ir-v2/rules-core.ts";
export * from "./ir-v2/journeys-core.ts";
export * from "./ir-v2/semantic-hash-core.ts";
export * from "./slice/extract-core.ts";
export * from "./slice/render-core.ts";
export * from "./passes/compile-pass.ts";
export * from "./passes/validate-pass.ts";
export * from "./passes/diagnostics-pass.ts";
export * from "./passes/prd-view-pass.ts";
export * from "./passes/role-consistency-pass.ts";
export * from "./set/types-core.ts";
export * from "./set/manifest-core.ts";
export * from "./set/closure-core.ts";
export * from "./set/sync-core.ts";
export * from "./set/inputs-core.ts";
export * from "./set/checklist-export-core.ts";
export { runExportChecklistCli } from "./set/checklist-export-cli.ts";
export { runRecordInputsCli } from "./set/record-inputs-cli.ts";
export * from "./review/collect-core.ts";
export * from "./review/dedupe-core.ts";
export * from "./review/risk-guard-core.ts";
export * from "./review/report-core.ts";
export {
  DESIGN_ROOT_POSIX,
  INDEX_RELATIVE_POSIX,
  MANIFEST_RELATIVE_POSIX,
  PAGE_OPTIONAL_ATTRIBUTE_ALIASES,
  SCHEMA_VERSION,
  VALID_TYPES,
  entityHeading,
  fuzzyFieldMatch,
  normalizeLabel,
} from "./frontends/common.ts";
export { extractDocumentEntities, parseDesignModule } from "./frontends/module-parser.ts";
export { moduleKey } from "./frontends/contract-parser.ts";

export const RESERVED_PAGE_KEYS: ReadonlySet<string> = new Set([
  "home", "404", "index", "app", "routes", "role", "router", "shell", "workflow",
]);
