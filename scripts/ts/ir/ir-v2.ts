/**
 * Design Index v2 唯一共享 IR 契约（只读、强类型、可擦除语法）。
 *
 * 与 scripts/python/design-index.py (design-index/v2) 及 ir_v2_extract.py 对齐。
 * 仅含静态类型与只读常量，不承载运行期 I/O 或业务逻辑。
 */

export const DESIGN_INDEX_SCHEMA_VERSION = "design-index/v2" as const;
export type DesignIndexSchemaVersion = typeof DESIGN_INDEX_SCHEMA_VERSION;

export const DESIGN_FILE_TYPES = [
  "map",
  "system",
  "contract",
  "module",
  "guide",
] as const;
export type DesignFileType = (typeof DESIGN_FILE_TYPES)[number];

export const IR_ENTITY_KINDS = [
  "page",
  "block",
  "field",
  "operation",
  "state",
  "state_machine",
  "rule",
  "journey",
] as const;
export type IrEntityKind = (typeof IR_ENTITY_KINDS)[number];

export const IR_SEVERITIES = ["ok", "red", "risk", "error"] as const;
export type IrSeverity = (typeof IR_SEVERITIES)[number];

export const V2_STATE_PATH_ERROR_CODES = [
  "state_deadlock_scc",
  "state_unterminated_cycle",
] as const;
export type StatePathErrorCode = (typeof V2_STATE_PATH_ERROR_CODES)[number];

export type Result<T, C extends string = string> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly code: C; readonly message: string };

export interface IrSourceLocation {
  readonly file_id: string;
  readonly path: string;
  readonly line: number;
}

export interface IrPage {
  readonly id: string;
  readonly name: string;
  readonly key?: string;
  readonly file_id?: string;
  readonly source_file_id?: string;
  readonly source_path?: string;
  readonly path?: string;
  readonly module?: string | null;
  readonly section?: string;
  readonly line?: number;
  readonly attributes: Readonly<Record<string, string>>;
}

export interface IrBlock {
  readonly id: string;
  readonly page_id?: string;
  readonly name: string;
  readonly file_id?: string;
  readonly source_file_id?: string;
  readonly path?: string;
  readonly line?: number;
  readonly attributes: Readonly<Record<string, string>>;
}

export interface IrField {
  readonly id: string;
  readonly page_id?: string;
  readonly block_id?: string;
  readonly name: string;
  readonly file_id?: string;
  readonly source_file_id?: string;
  readonly path?: string;
  readonly line?: number;
  readonly attributes: Readonly<Record<string, string>>;
}

export interface IrOperation {
  readonly id: string;
  readonly page_id?: string;
  readonly block_id?: string;
  readonly name: string;
  readonly file_id?: string;
  readonly source_file_id?: string;
  readonly path?: string;
  readonly line?: number;
  readonly attributes: Readonly<Record<string, string>>;
}

export interface IrState {
  readonly id?: string;
  readonly name: string;
  readonly key?: string;
  readonly lifecycle?: string;
  readonly is_terminal?: boolean;
  readonly file_id?: string;
  readonly source_file_id?: string;
  readonly path?: string;
  readonly line?: number;
  readonly attributes?: Readonly<Record<string, string>>;
}

export interface IrStateTransition {
  readonly action: string;
  readonly from_state: string;
  readonly to_state: string;
  readonly operator?: string;
  readonly failure_recovery?: string;
  readonly line?: number;
}

export interface IrStateMachine {
  readonly object: string;
  readonly module?: string | null;
  readonly lifecycle_type?: string;
  readonly legacy_state_table?: boolean;
  readonly file_id?: string;
  readonly source_file_id?: string;
  readonly path?: string;
  readonly line?: number;
  readonly states: readonly IrState[];
  readonly transitions: readonly IrStateTransition[];
}

export interface IrRule extends IrSourceLocation {
  readonly id: string;
  readonly layer: string;
  readonly statement: string;
  readonly targets: string;
}

export interface IrJourneyRef {
  readonly page: string;
  readonly operation: string | null;
}

export interface IrJourney extends IrSourceLocation {
  readonly trigger: string;
  readonly role_raw: string;
  readonly roles: readonly string[];
  readonly goal: string;
  readonly before_view: string;
  readonly input_action: string;
  readonly outcome_fallback: string;
  readonly refs: readonly IrJourneyRef[];
  readonly module: string | null;
}

export interface IrStatePathFinding {
  readonly code:
    | StatePathErrorCode
    | "state_self_approval_risk"
    | (string & {});
  readonly severity: "red" | "risk";
  readonly message: string;
  readonly object?: string;
  readonly file_id?: string;
  readonly path?: readonly string[];
  readonly line?: number;
}

export interface IrWarning {
  readonly code: string;
  readonly severity: "risk";
  readonly message: string;
  readonly file_id?: string;
  readonly file?: string;
  readonly page?: string;
  readonly rule_id?: string;
  readonly line?: number;
}

export interface IrError {
  readonly code: string;
  readonly message: string;
  readonly file_id: string | null;
  readonly severity?: "red" | "error";
  readonly object?: string;
  readonly path?: string | readonly string[];
  readonly line?: number;
  readonly ref_type?: "role" | "page" | "operation";
  readonly ref?: string;
}

export interface IrSummary {
  readonly files: number;
  readonly pages: number;
  readonly blocks: number;
  readonly fields: number;
  readonly operations: number;
  readonly errors: number;
}

export interface IrExperience {
  readonly [key: string]: unknown;
}

export interface DesignIndexV2 {
  readonly schema_version: DesignIndexSchemaVersion;
  readonly manifest_path: string;
  readonly file_sha256: Readonly<Record<string, string>>;
  readonly semantic_sha256: string;
  readonly file_semantic_sha256: Readonly<Record<string, string>>;
  readonly pages: readonly IrPage[];
  readonly blocks: readonly IrBlock[];
  readonly fields: readonly IrField[];
  readonly operations: readonly IrOperation[];
  readonly states: readonly IrState[];
  readonly state_machines: readonly IrStateMachine[];
  readonly rules: readonly IrRule[];
  readonly journeys: readonly IrJourney[];
  readonly state_path_findings: readonly IrStatePathFinding[];
  readonly warnings: readonly IrWarning[];
  readonly errors: readonly IrError[];
  readonly summary: IrSummary;
  readonly experience?: IrExperience;
}

export interface GlossaryTerm {
  readonly scope: "system" | "contract" | "module";
  readonly module: string | null;
  readonly file_id: string;
  readonly canonical: string;
  readonly definition: string;
  readonly avoid: readonly string[];
  readonly line: number;
}

export interface GlossaryAliasConflict {
  readonly alias: string;
  readonly canonicals: readonly string[];
}

export interface GlossaryDuplicateLocation {
  readonly scope: "system" | "contract" | "module";
  readonly module: string | null;
  readonly file_id: string;
  readonly line: number;
}

export interface GlossaryDuplicate {
  readonly canonical: string;
  readonly locations: readonly GlossaryDuplicateLocation[];
}

export interface GlossaryUnreadable {
  readonly file_id: string | null;
  readonly path: string | null;
  readonly reason: string;
}

export interface ProjectGlossary {
  readonly terms: readonly GlossaryTerm[];
  readonly canonical_terms: ReadonlySet<string>;
  readonly alias_map: Readonly<Record<string, string>>;
  readonly conflicts: readonly GlossaryAliasConflict[];
  readonly duplicates: readonly GlossaryDuplicate[];
  readonly unreadable: readonly GlossaryUnreadable[];
  readonly manifest_error: string | null;
}

export interface SemanticHashFileRecord {
  readonly file_id: string;
  readonly file_type: DesignFileType;
  readonly path: string;
  readonly content: string;
  readonly file_sha256: string;
}

export interface NormalizedGlossaryEntry {
  readonly canonical: string;
  readonly avoid: readonly string[];
}

/** 判别联合穷尽检查助手。 */
export function assertNever(value: never, context = "未处理的判别分支"): never {
  throw new Error(`${context}: ${String(value)}`);
}
