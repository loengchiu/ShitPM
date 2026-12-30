/**
 * DesignSet 下游输入依据记录（record-inputs / --auto）核心（从 inputs-core.ts 拆分，4.3.0 T-1）。
 */

import type { Result } from "../../ir/ir-v2.ts";
import { VALID_SCOPE_KINDS, isPlainRecord, normalizeRelPrdPath } from "../../lib/index.ts";
import { closureIds } from "./closure-core.ts";
import { VALID_SCOPE_KIND_SET } from "./inputs-validate-core.ts";
import {
  isPlannedModule,
  isValidSha256,
  loadManifestRaw,
  loadProvenanceRaw,
  provenanceAbsPath,
  saveJsonFile,
  type DesignSetArtifact,
  type DesignSetCommandResult,
} from "./types-core.ts";

export interface RecordInputsOptions {
  readonly artifact: DesignSetArtifact;
  readonly targetId: string;
  readonly targetName: string;
  readonly outputPath: string;
  readonly outputLocator: string;
  readonly inputs: string;
  readonly module?: string | null;
  readonly iteration?: string | null;
  readonly scopeKind?: string | null;
}

export interface AutoRecordInputsOptions {
  readonly outputPath: string;
  readonly artifact?: DesignSetArtifact | null;
  readonly targetId?: string | null;
  readonly targetName?: string | null;
  readonly outputLocator?: string | null;
  readonly inputs?: string | null;
  readonly module?: string | null;
  readonly iteration?: string | null;
  readonly scopeKind?: string | null;
}

const normLower = (v: unknown): string => (typeof v === "string" ? v.trim().toLowerCase() : "");
const optStr = (v: unknown): string | null => (typeof v === "string" ? v : null);
const QUOTE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['"', '"'],
  ["'", "'"],
  ["“", "”"],
  ["「", "」"],
];

function parseInputIds(rawInputs: string): string[] {
  const parsedIds: string[] = [];
  for (const raw of rawInputs.split(",")) {
    let item = raw.trim();
    while (item.length >= 2 && QUOTE_PAIRS.some(([l, r]) => item.startsWith(l) && item.endsWith(r))) {
      item = item.slice(1, -1).trim();
    }
    if (item && !parsedIds.includes(item)) parsedIds.push(item);
  }
  return parsedIds;
}

function matchModuleEntry(
  files: readonly Record<string, unknown>[],
  needle: string,
): Result<Record<string, unknown>, "module_not_found" | "module_ambiguous"> {
  const wanted = normLower(needle);
  const matches = files.filter((e) => e["type"] === "module" && (normLower(e["module"]) === wanted || normLower(e["id"]) === wanted));
  if (matches.length === 0) return { ok: false, code: "module_not_found", message: `未能在设计集清单中找到匹配模块: ${needle}` };
  if (matches.length > 1) return { ok: false, code: "module_ambiguous", message: `模块名 “${needle}” 匹配多个清单条目: ${matches.map((m) => String(m["id"] ?? "")).join(", ")}` };
  return matches[0] ? { ok: true, data: matches[0] } : { ok: false, code: "module_not_found", message: `未能在设计集清单中找到匹配模块: ${needle}` };
}

function validateAllowedOutputPath(projectRoot: string, rawOutputPath: string): Result<string, "invalid_output_path"> {
  const normRes = normalizeRelPrdPath(projectRoot, rawOutputPath);
  if (!normRes.ok) return { ok: false, code: "invalid_output_path", message: normRes.message };
  const rel = normRes.data.relativePosix;
  if (!rel.startsWith("output/prd/") && !rel.startsWith("output/prototype/")) {
    return { ok: false, code: "invalid_output_path", message: `--auto 仅允许 output/prd/ 或 output/prototype/ 下的路径，收到: ${rel}` };
  }
  return { ok: true, data: rel };
}

const failAuto = (message: string): Result<RecordInputsOptions, "auto_invalid"> => ({ ok: false, code: "auto_invalid", message });

/** 确定性推导 `record-inputs --auto` 参数，遇歧义或 planned 依赖严格 fail-closed。 */
export function resolveAutoRecordInputs(
  projectRoot: string,
  options: AutoRecordInputsOptions,
): Result<RecordInputsOptions, "auto_invalid"> {
  const pathRes = validateAllowedOutputPath(projectRoot, options.outputPath);
  if (!pathRes.ok) return failAuto(pathRes.message);
  const relPath = pathRes.data;
  const artifact: DesignSetArtifact = relPath.startsWith("output/prd/") ? "prd" : "prototype";
  if (options.artifact && options.artifact !== artifact) {
    return failAuto(`--artifact (${options.artifact}) 与 --output-path (${relPath}) 推导类型 (${artifact}) 冲突`);
  }

  const loaded = loadManifestRaw(projectRoot);
  if (!loaded.ok) return failAuto(loaded.message);
  if (!Array.isArray(loaded.data["files"])) return failAuto("设计集清单缺少 files 数组");
  const files = loaded.data["files"].filter(isPlainRecord);
  const idToEntry = new Map<string, Record<string, unknown>>();
  for (const e of files) {
    if (typeof e["id"] === "string") idToEntry.set(e["id"], e);
  }

  const provRes = loadProvenanceRaw(projectRoot, artifact);
  if (!provRes.ok) return failAuto(provRes.message);
  const rawTargets = Array.isArray(provRes.data.data["targets"]) ? provRes.data.data["targets"].filter(isPlainRecord) : [];
  const samePathTargets = rawTargets.filter((t) => {
    const out = String(t["output_path"] ?? "").trim();
    if (!out) return false;
    const norm = normalizeRelPrdPath(projectRoot, out);
    return (norm.ok ? norm.data.relativePosix : out) === relPath;
  });
  if (samePathTargets.length > 1 && !options.targetId) {
    return failAuto(`provenance 中已存在多个 target 指向 ${relPath} (${samePathTargets.map((t) => String(t["target_id"] ?? "")).join(", ")})，请显式指定 --target-id`);
  }
  const existing = options.targetId
    ? rawTargets.find((t) => t["target_id"] === options.targetId) ?? null
    : samePathTargets[0] ?? null;

  const computeClosure = (roots: readonly string[], excludeGui: boolean): Result<string[], "auto_invalid"> => {
    const cRes = closureIds(loaded.data, roots);
    if (!cRes.ok) return { ok: false, code: "auto_invalid", message: cRes.message };
    const planned = cRes.data.ordered.filter((id) => isPlannedModule(idToEntry.get(id)));
    if (planned.length > 0) return { ok: false, code: "auto_invalid", message: `推导闭包命中规划中占位模块（status=planned），拒绝写入: ${planned.join(", ")}` };
    return { ok: true, data: excludeGui ? cRes.data.ordered.filter((id) => !id.startsWith("GUI-")) : [...cRes.data.ordered] };
  };

  const build = (
    targetId: string, targetName: string, outputLocator: string, inputs: readonly string[],
    module: string | null, iteration: string | null, scopeKind: string | null,
  ): Result<RecordInputsOptions, "auto_invalid"> => ({
    ok: true,
    data: { artifact, targetId, targetName, outputPath: relPath, outputLocator, inputs: inputs.join(","), module, iteration, scopeKind },
  });

  if (artifact === "prototype") {
    const tid = options.targetId ?? optStr(existing?.["target_id"]) ?? "prototype:app";
    const tname = options.targetName ?? optStr(existing?.["target_name"]) ?? "交互原型";
    const loc = options.outputLocator ?? optStr(existing?.["output_locator"]) ?? relPath;
    let modName = options.module ?? optStr(existing?.["module"]);
    let inputsList: string[];
    if (options.inputs) {
      inputsList = parseInputIds(options.inputs);
    } else if (options.module) {
      const mRes = matchModuleEntry(files, options.module);
      if (!mRes.ok) return failAuto(mRes.message);
      modName = String(mRes.data["module"] ?? options.module);
      const cRes = computeClosure([String(mRes.data["id"] ?? "")], false);
      if (!cRes.ok) return cRes;
      inputsList = cRes.data;
    } else {
      const activeIds = files.filter((e) => !isPlannedModule(e) && typeof e["id"] === "string").map((e) => String(e["id"]));
      const cRes = computeClosure(activeIds, false);
      if (!cRes.ok) return cRes;
      inputsList = cRes.data;
    }
    return build(tid, tname, loc, inputsList, modName, options.iteration ?? optStr(existing?.["iteration"]), options.scopeKind ?? optStr(existing?.["scope_kind"]));
  }

  const iterMatch = /^output\/prd\/iterations\/([^/]+)\/([^/]+)-prd\.md$/i.exec(relPath);
  const modMatch = /^output\/prd\/(?:modules\/)?([^/]+)-prd\.md$/i.exec(relPath);
  const inferredIter = iterMatch?.[1] ?? null;
  const inferredMod = iterMatch?.[2] ?? modMatch?.[1] ?? null;
  const inferredScope = iterMatch ? "delta" : modMatch ? "baseline" : null;
  const iteration = options.iteration ?? inferredIter ?? optStr(existing?.["iteration"]);
  const scopeKind = options.scopeKind ?? inferredScope ?? optStr(existing?.["scope_kind"]);

  if (options.module || inferredMod) {
    const rawMod = options.module ?? inferredMod ?? "";
    const mRes = matchModuleEntry(files, rawMod);
    if (!mRes.ok) return failAuto(mRes.message);
    if (isPlannedModule(mRes.data)) return failAuto(`模块 “${rawMod}” 当前为规划中占位（status=planned），拒绝写入`);
    const modLabel = String(mRes.data["module"] ?? rawMod);
    let inputsList: string[];
    if (options.inputs) {
      inputsList = parseInputIds(options.inputs);
    } else {
      const cRes = computeClosure([String(mRes.data["id"] ?? "")], true);
      if (!cRes.ok) return cRes;
      inputsList = cRes.data;
    }
    return build(
      options.targetId ?? (iteration ? `prd:${modLabel}@${iteration}` : `prd:${modLabel}`),
      options.targetName ?? modLabel,
      options.outputLocator ?? `module=${modLabel}`,
      inputsList, modLabel, iteration, scopeKind,
    );
  }

  if (relPath === "output/prd/prd.md") {
    const activeModules = files.filter((e) => e["type"] === "module" && !isPlannedModule(e));
    if (options.inputs) {
      return build(
        options.targetId ?? optStr(existing?.["target_id"]) ?? "prd:app",
        options.targetName ?? optStr(existing?.["target_name"]) ?? "产品需求文档",
        options.outputLocator ?? optStr(existing?.["output_locator"]) ?? relPath,
        parseInputIds(options.inputs), optStr(existing?.["module"]), iteration, scopeKind,
      );
    }
    if (activeModules.length === 1 && activeModules[0]) {
      const only = activeModules[0];
      const modLabel = String(only["module"] ?? only["id"] ?? "");
      const cRes = computeClosure([String(only["id"] ?? "")], true);
      if (!cRes.ok) return cRes;
      return build(
        options.targetId ?? optStr(existing?.["target_id"]) ?? `prd:${modLabel}`,
        options.targetName ?? optStr(existing?.["target_name"]) ?? modLabel,
        options.outputLocator ?? optStr(existing?.["output_locator"]) ?? `module=${modLabel}`,
        cRes.data, modLabel, iteration, scopeKind,
      );
    }
    if (existing && Array.isArray(existing["design_inputs"])) {
      const existingIds = existing["design_inputs"].filter(isPlainRecord).map((inp) => String(inp["id"] ?? "")).filter(Boolean);
      if (existingIds.length > 0) {
        const cRes = computeClosure(existingIds, true);
        if (!cRes.ok) return cRes;
        return build(
          options.targetId ?? String(existing["target_id"] ?? "prd:app"),
          options.targetName ?? String(existing["target_name"] ?? "产品需求文档"),
          options.outputLocator ?? String(existing["output_locator"] ?? relPath),
          existingIds, optStr(existing["module"]), iteration, scopeKind,
        );
      }
    }
    return failAuto(`合并 PRD (${relPath}) 存在 ${activeModules.length} 个 active 模块且无唯一 provenance，请显式指定 --inputs 或 --module`);
  }

  if (options.inputs) {
    return build(
      options.targetId ?? optStr(existing?.["target_id"]) ?? "prd:custom",
      options.targetName ?? optStr(existing?.["target_name"]) ?? relPath,
      options.outputLocator ?? optStr(existing?.["output_locator"]) ?? relPath,
      parseInputIds(options.inputs), null, iteration, scopeKind,
    );
  }
  return failAuto(`无法从 ${relPath} 唯一推导对应模块，请显式指定 --module 或 --inputs`);
}

export function runDesignSetRecordInputs(projectRoot: string, options: RecordInputsOptions): DesignSetCommandResult {
  const loaded = loadManifestRaw(projectRoot);
  if (!loaded.ok) return { exitCode: 1, payload: { ok: false, errors: [loaded.message] } };
  const provRes = loadProvenanceRaw(projectRoot, options.artifact);
  if (!provRes.ok) return { exitCode: 1, payload: { ok: false, errors: [provRes.message] } };
  const prov = provRes.data.data;
  const rawFiles = loaded.data["files"];
  if (!Array.isArray(rawFiles)) return { exitCode: 1, payload: { ok: false, errors: ["设计集清单缺少 files 数组"] } };
  const idToEntry = new Map<string, Record<string, unknown>>();
  for (const e of rawFiles) {
    if (isPlainRecord(e) && typeof e["id"] === "string") idToEntry.set(e["id"], e);
  }

  const parsedIds = parseInputIds(options.inputs);
  if (options.artifact === "prd") {
    const guideInputs = parsedIds.filter((i) => i.startsWith("GUI-"));
    if (guideInputs.length > 0) {
      return { exitCode: 2, payload: { ok: false, errors: [`PRD 不得登记体验指南输入: ${JSON.stringify(guideInputs)}。体验指南只服务原型，不是 PRD 事实源`] } };
    }
  }
  if (options.artifact === "prototype") {
    const guideIds = rawFiles
      .filter((e): e is Record<string, unknown> => isPlainRecord(e) && e["type"] === "guide" && typeof e["id"] === "string")
      .map((e) => String(e["id"]))
      .sort();
    for (const gid of guideIds) {
      if (!parsedIds.includes(gid)) parsedIds.push(gid);
    }
  }

  const missing = parsedIds.filter((i) => !idToEntry.has(i));
  if (missing.length > 0) return { exitCode: 1, payload: { ok: false, errors: [`design_inputs 引用不存在的文件 ID: ${JSON.stringify(missing)}`] } };
  const planned = parsedIds.filter((i) => isPlannedModule(idToEntry.get(i)));
  if (planned.length > 0) return { exitCode: 2, payload: { ok: false, errors: [`规划中占位模块尚未落盘，不能记录下游输入: ${planned.join(", ")}`] } };

  const inputs: Record<string, unknown>[] = [];
  for (const id of parsedIds) {
    const entry = idToEntry.get(id);
    if (!entry) continue;
    const rec: Record<string, unknown> = { id, sha256: String(entry["sha256"] ?? "") };
    if (isValidSha256(entry["semantic_sha256"])) rec["semantic_sha256"] = entry["semantic_sha256"];
    inputs.push(rec);
  }

  const normOutRes = normalizeRelPrdPath(projectRoot, options.outputPath);
  if (!normOutRes.ok) return { exitCode: 2, payload: { ok: false, errors: [normOutRes.message] } };
  const normOutputPath = normOutRes.data.relativePosix;
  if (options.scopeKind !== undefined && options.scopeKind !== null && !VALID_SCOPE_KIND_SET.has(options.scopeKind)) {
    return { exitCode: 2, payload: { ok: false, errors: [`--scope-kind 只允许 ${JSON.stringify(VALID_SCOPE_KINDS)}`] } };
  }

  const targets = prov["targets"];
  if (!Array.isArray(targets)) return { exitCode: 1, payload: { ok: false, errors: ["provenance targets 必须是数组"] } };
  const optMod = options.module ? options.module.trim() : "";
  const existing = targets.find((t): t is Record<string, unknown> => isPlainRecord(t) && t["target_id"] === options.targetId);
  const recTarget: Record<string, unknown> = existing ?? { target_id: options.targetId };
  recTarget["target_name"] = options.targetName;
  recTarget["output_path"] = normOutputPath;
  recTarget["output_locator"] = options.outputLocator;
  recTarget["status"] = "current";
  recTarget["check_status"] = "passed";
  recTarget["affected_by"] = [];
  recTarget["design_inputs"] = inputs;
  if (optMod) recTarget["module"] = optMod;
  if (options.iteration !== undefined && options.iteration !== null) recTarget["iteration"] = options.iteration.trim() || null;
  if (options.scopeKind !== undefined && options.scopeKind !== null) recTarget["scope_kind"] = options.scopeKind;
  if (!existing) targets.push(recTarget);

  saveJsonFile(provenanceAbsPath(projectRoot, options.artifact), prov);
  return { exitCode: 0, payload: { ok: true, artifact: options.artifact, target_id: options.targetId, output_path: normOutputPath, design_inputs: inputs } };
}
