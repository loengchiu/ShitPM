/**
 * `scripts/ts/prototype/` 唯一公共出口。
 */

export * from "./audit-core.ts";
export * from "./verify-all/cli-args.ts";
export * from "./verify-all-core.ts";
export * from "./scaffold/types-core.ts";
export * from "./scaffold/plan-core.ts";
export * from "./scaffold/emit-core.ts";
export { buildWorkflowRecords } from "./scaffold/templates-core.ts";
export * from "./mark/types-core.ts";
export * from "./mark/extract-core.ts";
export * from "./mark/merge-core.ts";
export * from "./mark/partition-core.ts";
export * from "./mark/render-core.ts";
export * from "./mark/ir-v2-core.ts";
export * from "./mark/build-core.ts";
export * from "./consistency/types-core.ts";
export * from "./consistency/report-core.ts";
export * from "./mark-check/types-core.ts";
export * from "./mark-check/report-core.ts";
export * from "./inspect/server-core.ts";
export * from "./inspect/cli-args.ts";
export * from "./inspect/slice-worker-core.ts";
export * from "./inspect/runner-core.ts";
export * from "./inspect/playwright-loader-core.ts";
export * from "./inspect/probe-types.ts";
