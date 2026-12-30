/**
 * stage-context 核心（迁自 scripts/python/stage-context.py）。
 *
 * 保留 `MINIMAL_READ_SET` 常量与 `"context-loading.manifest.json"` 引用，
 * 供 `test-resource-integrity.py` 静态校验路径完整性。
 */

import { existsSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  discoverPrdFiles,
  isDirPath,
  isFilePath,
  isPlainRecord,
  readJsonFile,
  toPosixPath,
} from "../lib/index.ts";

export const VALID_STAGES = [
  "align",
  "design",
  "design-review",
  "prd",
  "prd-review",
  "prototype",
  "prototype-review",
  "fix",
  "done",
] as const;

export const DESIGN_MAP = "output/design/设计地图.md" as const;
export const DESIGN_MANIFEST = "output/design/设计集清单.json" as const;
export const DESIGN_CHANGE_ROOT = ".workflow/runtime/design-change" as const;
export const PRD_PROVENANCE = ".workflow/provenance/prd.json" as const;
export const PROTO_PROVENANCE = ".workflow/provenance/prototype.json" as const;

export const CANONICAL_FILES: Readonly<Record<"align" | "design" | "prd" | "prototype", string>> = {
  align: "output/align/align.md",
  design: "output/design/设计地图.md",
  prd: "output/prd/prd.md",
  prototype: "output/prototype/index.html",
};

export const MODEL_TIER_STRONG = "强模型" as const;
export const MODEL_TIER_MEDIUM_STRONG = "中强模型" as const;
export const MODEL_TIER_FAST = "快模型" as const;
export const MODEL_TIER_SCRIPT = "0-token 确定性脚本" as const;
export const MODEL_TIER_UNSURE = "无法判断（按强模型处理）" as const;

export const COMPUTE_TIER_DIVISION: Readonly<Record<string, string>> = {
  strong: "强模型：Design 建模、模块公共叙事与整体衔接核对、门面页主构图。",
  medium_strong: "中强模型：PRD 页面叙事与关键页打磨、独立 Review。",
  fast: "快模型：材料抽取、结构填充与机械页初稿；PRD 叙事与门面页关键交互不默认用快模型。",
  script: "0-token 确定性脚本：其余全部解析、编译、切片、槽位、一致性与扫描。",
};

export const REASONING_DEPTH: Readonly<Record<string, string>> = {
  "spm-start": "0-token 脚本扫描输出；仅解释结果时可浅层辅助。",
  "spm-design": "默认深；Align 停靠、建模与整体衔接核对需完整高影响推理。",
  "spm-build": "PRD 页面叙事与门面页关键交互需中强推理；材料抽取、结构填充与机械页初稿可浅。",
  "spm-review": "独立 Review 语义审查需中强推理；结构与一致性扫描交 0-token 脚本。",
  "spm-fix": "Design 语义回写与跨模块传播需深；纯格式、措辞、排版调整可浅。",
};

export const DEFAULT_MODEL_TIER: Readonly<Record<string, string>> = {
  "spm-start": `${MODEL_TIER_SCRIPT}（stage-context.ts 解析与扫描；仅解释输出可用${MODEL_TIER_FAST}）`,
  "spm-design": `${MODEL_TIER_STRONG}（Design 建模、模块公共叙事与整体衔接核对；材料抽取与机械初稿可交${MODEL_TIER_FAST}）`,
  "spm-build": `${MODEL_TIER_MEDIUM_STRONG}（PRD 页面叙事与关键页打磨、门面页主构图与关键交互；${MODEL_TIER_FAST}只做结构填充与机械页初稿，PRD 叙事与门面页关键交互不默认用快模型；解析、编译、切片、槽位、一致性与扫描交${MODEL_TIER_SCRIPT}）`,
  "spm-review": `${MODEL_TIER_MEDIUM_STRONG}（独立 Review 语义审查；结构、一致性与扫描交${MODEL_TIER_SCRIPT}）`,
  "spm-fix": `${MODEL_TIER_STRONG}（Design 语义回写与影响面传播；纯格式、措辞、排版调整可用${MODEL_TIER_MEDIUM_STRONG}；解析、指纹、扫描与一致性交${MODEL_TIER_SCRIPT}）`,
};

// 每个阶段推荐的最小读取集合（仅作为参考，不再构成硬门禁）
// 本集合必须与 scripts/ts/context/context-pack.test.ts 的
// RUNTIME_DIRECT_READ_ALLOWLIST 同步；新增直接读取运行时文件时，
// 先纳入 contracts/context-loading.manifest.json，或登记 allowlist。
export const MINIMAL_READ_SET: Readonly<Record<string, readonly string[]>> = {
  align: [
    "references/align-writing.md",
    "templates/align.md",
  ],
  design: [
    "contracts/context-loading.manifest.json",
    "scripts/ts/context-pack.ts",
    "output/align/align.md",
    "output/design/设计地图.md",
    "output/design/设计集清单.json",
  ],
  prd: [
    "contracts/context-loading.manifest.json",
    "scripts/ts/context-pack.ts",
    "contracts/subagent-context-contract.md",
    "output/design/设计地图.md",
    "output/design/设计集清单.json",
  ],
  prototype: [
    "contracts/context-loading.manifest.json",
    "scripts/ts/context-pack.ts",
    "output/design/设计地图.md",
    "output/design/设计集清单.json",
    "templates/prototype",
    "references/guidelines/Guidelines.md",
    "references/prototype-page-types.md",
  ],
  fix: [
    "contracts/context-loading.manifest.json",
    "scripts/ts/context-pack.ts",
    "output/align/align.md",
    "output/design/设计地图.md",
    "output/design/设计集清单.json",
  ],
  "design-review": [
    "contracts/context-loading.manifest.json",
    "scripts/ts/context-pack.ts",
    "output/design/设计地图.md",
    "output/design/设计集清单.json",
  ],
  "prd-review": [
    "contracts/context-loading.manifest.json",
    "scripts/ts/context-pack.ts",
    "output/design/设计地图.md",
    "output/design/设计集清单.json",
    "output/prd/prd.md",
  ],
  "prototype-review": [
    "contracts/context-loading.manifest.json",
    "scripts/ts/context-pack.ts",
    "output/design/设计地图.md",
    "output/design/设计集清单.json",
    "output/prototype/index.html",
    "references/guidelines/Guidelines.md",
    "contracts/prototype-review-checklist.md",
  ],
};

const VALID_STAGE_SET: ReadonlySet<string> = new Set(VALID_STAGES);

export interface StatusLoadResult {
  readonly kind: "missing" | "corrupted" | "loaded";
  readonly data?: Record<string, unknown>;
  readonly source?: string;
  readonly error?: string;
}

export function loadStatus(projectRoot: string, stdinContent?: string): StatusLoadResult {
  if (stdinContent !== undefined) {
    try {
      const parsed: unknown = JSON.parse(stdinContent);
      if (!isPlainRecord(parsed)) {
        return { kind: "corrupted", source: "stdin", error: "status JSON 根节点必须是对象" };
      }
      return { kind: "loaded", data: parsed };
    } catch (err) {
      return {
        kind: "corrupted",
        source: "stdin",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
  const statusPath = join(projectRoot, ".workflow", "status.json");
  if (!existsSync(statusPath)) {
    return { kind: "missing" };
  }
  const res = readJsonFile(statusPath);
  if (!res.ok) {
    return { kind: "corrupted", source: statusPath, error: res.message };
  }
  if (!isPlainRecord(res.data)) {
    return { kind: "corrupted", source: statusPath, error: "status.json 根节点必须是对象" };
  }
  return { kind: "loaded", data: res.data };
}

export function loadAlignNotes(projectRoot: string): Record<string, unknown> | null {
  const notesPath = join(projectRoot, ".workflow", "runtime", "align", "align-notes.json");
  if (!existsSync(notesPath)) {
    return null;
  }
  const res = readJsonFile(notesPath);
  if (!res.ok || !isPlainRecord(res.data)) {
    return null;
  }
  return res.data;
}

export interface CanonicalDetection {
  readonly align: boolean;
  readonly design: boolean;
  readonly prd: boolean;
  readonly prototype: boolean;
}

export function probeCanonicalFiles(projectRoot: string): CanonicalDetection {
  const align = existsSync(join(projectRoot, CANONICAL_FILES.align));
  const design = existsSync(join(projectRoot, CANONICAL_FILES.design));
  let prd = existsSync(join(projectRoot, CANONICAL_FILES.prd));
  if (!prd) {
    prd = discoverPrdFiles(projectRoot).length > 0;
  }
  const prototype = existsSync(join(projectRoot, CANONICAL_FILES.prototype));
  return { align, design, prd, prototype };
}

function collectActiveJsonFiles(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (isDirPath(full)) {
      collectActiveJsonFiles(full, out);
    } else if (isFilePath(full) && name === "active.json") {
      out.push(full);
    }
  }
}

export function designChangeStatus(projectRoot: string): Record<string, unknown> {
  const changeRoot = join(projectRoot, DESIGN_CHANGE_ROOT);
  if (isDirPath(changeRoot)) {
    const found: string[] = [];
    collectActiveJsonFiles(changeRoot, found);
    const legacyFiles = found
      .map((p) => toPosixPath(relative(projectRoot, p)))
      .sort();
    if (legacyFiles.length > 0) {
      const mode = legacyFiles.some((item) => `/${item}`.includes("/single/")) ? "single" : "multi";
      const detail = legacyFiles.join("、");
      return {
        active: true,
        mode,
        phase: "legacy",
        kind: "legacy_transaction_detected",
        legacy_files: legacyFiles,
        hint: `检测到遗留 Design 事务文件：${detail}。新版 Design 已改为单写者直接编辑，不再使用事务锁；请人工确认 Design 当前状态完整后，清理 .workflow/runtime/design-change/ 目录。`,
      };
    }
    if (readdirSync(changeRoot).length > 0) {
      return {
        active: true,
        mode: "legacy",
        phase: "legacy",
        kind: "legacy_transaction_detected",
        legacy_files: [],
        hint: "检测到遗留 Design 事务目录 .workflow/runtime/design-change/。请人工确认 Design 当前状态完整后清理该目录。",
      };
    }
  }
  return { active: false, mode: null, phase: null, kind: null };
}

export function downstreamImpactStatus(projectRoot: string): Record<string, unknown>[] {
  const result: Record<string, unknown>[] = [];
  const pairs: ReadonlyArray<readonly [string, string]> = [
    ["prd", PRD_PROVENANCE],
    ["prototype", PROTO_PROVENANCE],
  ];
  for (const [artifact, rel] of pairs) {
    const full = join(projectRoot, rel);
    if (!isFilePath(full)) {
      continue;
    }
    const res = readJsonFile(full);
    if (!res.ok || !isPlainRecord(res.data)) {
      result.push({ artifact, corrupted: true });
      continue;
    }
    const targets = Array.isArray(res.data["targets"]) ? res.data["targets"] : [];
    for (const target of targets) {
      if (!isPlainRecord(target)) {
        continue;
      }
      const status = target["status"];
      if (status === "affected" || status === "incomplete") {
        result.push({
          artifact,
          target_id: target["target_id"],
          target_name: target["target_name"],
          status,
          check_status: target["check_status"],
          affected_by: Array.isArray(target["affected_by"]) ? target["affected_by"] : [],
        });
      }
    }
  }
  return result;
}

export function determineActualStage(canonical: CanonicalDetection): string {
  if (!canonical.design) {
    return canonical.align ? "design" : "align";
  }
  if (!canonical.prd && !canonical.prototype) {
    return "design";
  }
  if (canonical.prd && canonical.prototype) {
    return "done";
  }
  return "design";
}

export function recommendModelForAction(action: string): {
  model_tier: string;
  reasoning_depth: string;
} {
  return {
    model_tier: DEFAULT_MODEL_TIER[action] ?? "—",
    reasoning_depth: REASONING_DEPTH[action] ?? "—",
  };
}

export function buildAvailableActions(canonical: CanonicalDetection): Record<string, unknown>[] {
  const actions: Record<string, unknown>[] = [
    {
      action: "spm-start",
      available: true,
      reason: "只读导航：列出当前产物、Design 修改状态、下游受影响模块与全部可用动作。",
      ...recommendModelForAction("spm-start"),
    },
    {
      action: "spm-design",
      available: true,
      reason: "可完成或复用 Align 停靠，并生成或修改多文件 Design 基线（简单模式或完整模式）。",
      ...recommendModelForAction("spm-design"),
    },
    canonical.design
      ? {
          action: "spm-build",
          available: true,
          reason: "Design 集合存在，可进入 PRD、Prototype 或 Mark 模式（Mark 需原型已存在）。",
          ...recommendModelForAction("spm-build"),
        }
      : {
          action: "spm-build",
          available: false,
          reason: "设计地图不存在，Design 未生成。",
          ...recommendModelForAction("spm-build"),
        },
  ];

  const reviewModes: string[] = [];
  if (canonical.design) reviewModes.push("Design");
  if (canonical.prd) reviewModes.push("PRD");
  if (canonical.prototype) reviewModes.push("Prototype");

  if (reviewModes.length > 0) {
    actions.push({
      action: "spm-review",
      available: true,
      reason: `可审产物：${reviewModes.join("/")}；按需独立审查，不构成门禁。`,
      ...recommendModelForAction("spm-review"),
    });
  } else {
    actions.push({
      action: "spm-review",
      available: false,
      reason: "待审产物不存在：Design、PRD 与 Prototype 均未生成。",
      ...recommendModelForAction("spm-review"),
    });
  }

  actions.push({
    action: "spm-fix",
    available: true,
    reason: "高影响修改需回写 Design 并同步实际受影响的现有下游；无确认停顿。",
    ...recommendModelForAction("spm-fix"),
  });

  return actions;
}

export function resolveBundleResources(bundleRootRaw?: string | null): {
  bundle_root: string;
  templates: string;
  references: string;
  contracts: string;
  schemas: string;
  exists: boolean;
  has_templates: boolean;
  has_references: boolean;
  has_contracts: boolean;
  has_schemas: boolean;
} {
  // scripts/ts/context/stage-context-core.ts → context → ts → scripts → bundle_root
  const bundleRoot = bundleRootRaw
    ? resolve(bundleRootRaw)
    : resolve(import.meta.dirname, "..", "..", "..");
  return {
    bundle_root: bundleRoot,
    templates: join(bundleRoot, "templates"),
    references: join(bundleRoot, "references"),
    contracts: join(bundleRoot, "contracts"),
    schemas: join(bundleRoot, "schemas"),
    exists: existsSync(bundleRoot),
    has_templates: existsSync(join(bundleRoot, "templates")),
    has_references: existsSync(join(bundleRoot, "references")),
    has_contracts: existsSync(join(bundleRoot, "contracts")),
    has_schemas: existsSync(join(bundleRoot, "schemas")),
  };
}

export interface CollectContextOptions {
  readonly stdinContent?: string;
  readonly bundleRoot?: string | null;
}

export function collectContext(
  projectRootRaw: string,
  options: CollectContextOptions = {},
): Record<string, unknown> {
  const projectRoot = resolve(projectRootRaw);
  const statusRes = loadStatus(projectRoot, options.stdinContent);
  const canonical = probeCanonicalFiles(projectRoot);
  const designChange = designChangeStatus(projectRoot);
  const downstreamImpact = downstreamImpactStatus(projectRoot);
  const availableActions = buildAvailableActions(canonical);
  const actualStage = determineActualStage(canonical);

  const statusDict = statusRes.kind === "loaded" && statusRes.data ? statusRes.data : {};
  const rawCurrentStage = statusDict["current_stage"];
  const currentStage =
    typeof rawCurrentStage === "string" && VALID_STAGE_SET.has(rawCurrentStage)
      ? rawCurrentStage
      : actualStage;

  const alignNotes = loadAlignNotes(projectRoot);
  const bundleResources = resolveBundleResources(options.bundleRoot);
  const readSet = MINIMAL_READ_SET[currentStage] ?? [];
  const resolvedReadSet: Record<string, { exists: boolean; path: string }> = {};
  for (const rel of readSet) {
    const isBundle =
      rel.startsWith("references/") ||
      rel.startsWith("templates/") ||
      rel.startsWith("contracts/") ||
      rel.startsWith("schemas/");
    const fullPath = isBundle ? join(bundleResources.bundle_root, rel) : join(projectRoot, rel);
    resolvedReadSet[rel] = {
      exists: existsSync(fullPath),
      path: fullPath,
    };
  }

  const statusArtifacts = isPlainRecord(statusDict["artifacts"]) ? statusDict["artifacts"] : {};
  const canonicalDetected: Record<string, string> = {};
  for (const key of ["align", "design", "prd", "prototype"] as const) {
    if (canonical[key]) {
      canonicalDetected[key] = CANONICAL_FILES[key];
    }
  }

  const result: Record<string, unknown> = {
    current_stage: currentStage,
    actual_stage: actualStage,
    artifacts: statusArtifacts,
    artifacts_mirror: {
      status_registered: statusArtifacts,
      canonical_detected: canonicalDetected,
    },
    metadata_paths: isPlainRecord(statusDict["metadata_paths"]) ? statusDict["metadata_paths"] : {},
    align_notes: alignNotes ?? {},
    align_notes_source: alignNotes ? "legacy-readonly" : null,
    prd_files: discoverPrdFiles(projectRoot),
    design_change: designChange,
    downstream_impact: downstreamImpact,
    available_actions: availableActions,
    compute_tier_division: COMPUTE_TIER_DIVISION,
    next_recommended: null,
    minimal_read_set: resolvedReadSet,
    bundle_resources: bundleResources,
    gate: {
      can_proceed: true,
      blocking_issues: [],
      note: "ShitPM 不再使用线性门禁；请参考 available_actions 判断可用动作。",
    },
  };

  if (statusRes.kind === "missing") {
    result["status_source"] = "missing";
    result["status_hint"] = "无 .workflow/status.json；canonical 文件探测已接管产物判断。";
  } else if (statusRes.kind === "corrupted") {
    result["status_source"] = "corrupted";
    result["status_error"] = statusRes.error ?? "";
    result["status_hint"] = "status.json 损坏；canonical 文件探测已接管产物判断。请修复或删除 status.json。";
  } else {
    result["status_source"] = "loaded";
  }

  return result;
}
