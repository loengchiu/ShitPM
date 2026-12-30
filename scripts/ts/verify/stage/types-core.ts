/**
 * `stage-verify` 全阶段统一只读聚合门禁：类型与常量定义。
 */

import type { ExitCode } from "../../lib/index.ts";
import type { PlaywrightLookupOptions } from "../../prototype/index.ts";

export const VALID_STAGES = ["design", "prd", "prototype", "fix", "all"] as const;
export type VerifyStage = (typeof VALID_STAGES)[number];

export const CANONICAL_TARGETS = ["design", "prd", "prototype"] as const;
export type VerifyTarget = (typeof CANONICAL_TARGETS)[number];

export const PROTOTYPE_DRILLDOWN_HINTS: Readonly<Record<string, string>> = {
  "tone-audit": "node $BUNDLE/scripts/tone.mjs audit output/prototype --json",
  "tone-verify": "node $BUNDLE/scripts/tone.mjs verify <base_url> --size desktop --modes light --review-pack --json",
  "spm-audit": "node $BUNDLE/scripts/ts/spm-prototype-audit.ts --project-root output/prototype",
  "prototype-consistency": "node $BUNDLE/scripts/ts/prototype-consistency-check.ts --project-root .",
  "prototype-inspect": "node $BUNDLE/scripts/ts/prototype-inspect.ts --project-root . --base-url <base_url>",
  "scaffold-check": "node $BUNDLE/scripts/ts/scaffold-check.ts --project-root . --target prototype --format json",
  "mark-check": "node $BUNDLE/scripts/ts/prototype-mark-check.ts --project-root .",
};

export const TOOL_ERROR_SIGNATURES: readonly string[] = [
  "未输出合法 json",
  "invalid json",
  "json parse",
  "enoent",
  "spawn ",
  "browser-unavailable",
  "browsertype.launch",
  "executable doesn't exist",
  "playwright",
];

export interface StageItem {
  readonly stage: string;
  readonly severity: string;
  readonly source: string;
  readonly code: string;
  readonly location: string;
  readonly reason: string;
}

export interface StageCheckSummary {
  readonly name: string;
  readonly status: string;
}

export interface StageSkippedDetail {
  readonly name: string;
  readonly reason: string;
}

export interface StageSummaryCounts {
  readonly ok: number;
  readonly red: number;
  readonly risk: number;
  readonly skipped: number;
  readonly tool_errors: number;
}

export interface StagePrdDiagnostics {
  readonly possible_omissions: unknown;
  readonly needs_semantic_judgment: unknown;
}

export interface StageInfo {
  readonly exit_code: ExitCode;
  readonly ok: boolean;
  readonly summary: StageSummaryCounts;
  readonly checks: readonly StageCheckSummary[];
  readonly skipped_details: readonly StageSkippedDetail[];
  readonly is_partial?: boolean;
  readonly execution_scope?: string;
  readonly partial_reasons?: readonly string[];
  readonly slice?: Readonly<Record<string, unknown>>;
  readonly review_pack_dir?: string;
  readonly out_of_scope_baseline?: Readonly<Record<string, unknown>>;
  readonly prd_diagnostics?: StagePrdDiagnostics;
}

export interface StageVerifyResult {
  readonly ok: boolean;
  readonly exit_code: ExitCode;
  readonly stage: VerifyStage;
  readonly targets: readonly VerifyTarget[];
  readonly project_root: string;
  readonly is_partial: boolean;
  readonly execution_scope: string;
  readonly partial_reasons: readonly string[];
  readonly summary: StageSummaryCounts;
  readonly stages: Readonly<Record<string, StageInfo>>;
  readonly failures: readonly StageItem[];
  readonly risks: readonly StageItem[];
  readonly tool_errors: readonly StageItem[];
  readonly raw?: Readonly<Record<string, unknown>>;
}

export interface StageVerifyOptions {
  readonly stage: VerifyStage;
  readonly projectRoot: string;
  readonly targets?: readonly string[] | null;
  readonly requireCurrentFormat?: boolean;
  readonly strictPending?: boolean;
  readonly module?: string | null;
  readonly prdFile?: string | null;
  readonly iteration?: string | null;
  readonly scopeKind?: "baseline" | "delta" | null;
  readonly extraRoutes?: string | null;
  readonly roles?: string | null;
  readonly routes?: string | null;
  readonly concurrency?: number | null;
  readonly timeoutMs?: number | null;
  readonly skipTone?: boolean;
  readonly toneOnly?: boolean;
  readonly toneAuditTimeoutMs?: number | null;
  readonly toneVerifyTimeoutMs?: number | null;
  readonly prototypeOnly?: boolean;
  readonly reviewPackDir?: string | null;
  readonly allViewports?: boolean;
  readonly motion?: boolean;
  readonly allowStaleWarn?: boolean;
  readonly verbose?: boolean;
  readonly format?: "text" | "json";
  readonly toneScriptPath?: string;
  readonly toneCacheDir?: string;
  readonly baseEnv?: Readonly<Record<string, string | undefined>>;
  readonly playwrightLookup?: PlaywrightLookupOptions;
}

export interface AggregatorCallResult {
  readonly exitCode: number;
  readonly payload: unknown;
  readonly sourceName: string;
  readonly stderr?: string;
}

export interface StageAggregators {
  readonly design?: (
    projectRoot: string,
    options: StageVerifyOptions,
  ) => AggregatorCallResult | Promise<AggregatorCallResult>;
  readonly prd?: (
    projectRoot: string,
    options: StageVerifyOptions,
  ) => AggregatorCallResult | Promise<AggregatorCallResult>;
  readonly prototype?: (
    projectRoot: string,
    options: StageVerifyOptions,
  ) => AggregatorCallResult | Promise<AggregatorCallResult>;
}

export function isVerifyStage(value: string): value is VerifyStage {
  return (VALID_STAGES as readonly string[]).includes(value);
}

export function isVerifyTarget(value: string): value is VerifyTarget {
  return (CANONICAL_TARGETS as readonly string[]).includes(value);
}

export function makeStageItem(
  stage: string,
  severity: string,
  source: string,
  code: string,
  location: string,
  reason: string,
): StageItem {
  return {
    stage,
    severity,
    source: source || stage,
    code: code || "unknown",
    location: location || ".",
    reason: reason.trim(),
  };
}
