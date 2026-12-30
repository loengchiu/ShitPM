/**
 * Design Index 编译核心 pass（迁自 scripts/python/design-index.py compile_index）。
 *
 * 闭环体检第 2 批缺陷：
 * 1. 拦截 `duplicate_file_id` 静默覆写（命中重复 ID 时立即记错并跳过覆写 `id_seen`/`file_sha256`/`file_records`）；
 * 2. 修复 `page_attribute` 全局去重（按 `(source_file_id, page_id, name)` 作用域去重，防跨模块同名状态被吞）。
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { DesignFileType, IrJourney, NormalizedGlossaryEntry, Result, SemanticHashFileRecord } from "../../ir/ir-v2.ts";
import {
  DESIGN_ROOT_REL_POSIX,
  decodeUtf8Strict,
  isDesignFileType,
  isFilePath,
  isPlainRecord,
  readJsonFile,
  resolveWithinRoot,
  sha256Bytes,
} from "../../lib/index.ts";
import { MANIFEST_RELATIVE_POSIX, SCHEMA_VERSION, VALID_TYPES } from "../frontends/common.ts";
import { asRecordArray, asStringArray } from "../guards.ts";
import { moduleKey, validateContractFields } from "../frontends/contract-parser.ts";
import { compileExperience } from "../frontends/experience-parser.ts";
import { parseDesignModule, parseNonModuleDesign } from "../frontends/module-parser.ts";
import { collectProjectGlossary } from "../glossary-core.ts";
import { extractJourneys, validateJourneys } from "../ir-v2/journeys-core.ts";
import { extractRules } from "../ir-v2/rules-core.ts";
import { computeSemanticHashes } from "../ir-v2/semantic-hash-core.ts";
import {
  analyzeAllStateMachines,
  extractSeparationExemptions,
  type StatePathMachineInput,
} from "../state-paths-core.ts";
import { collectVerificationRuleIds } from "../verification-core.ts";
import { checkDuplicateRuleDefinitions } from "./rule-checks-pass.ts";
import { checkRoleConsistency } from "./role-consistency-pass.ts";

const VALID_TYPE_SET: ReadonlySet<string> = new Set(VALID_TYPES);

function mergeParsed(
  merged: {
    pages: Record<string, unknown>[];
    blocks: Record<string, unknown>[];
    fields: Record<string, unknown>[];
    operations: Record<string, unknown>[];
    states: Record<string, unknown>[];
    state_machines: Record<string, unknown>[];
    errors: Record<string, unknown>[];
    summary: { files: number; pages: number; blocks: number; fields: number; operations: number; errors: number };
  },
  parsed: Record<string, unknown>,
  fid: string,
  rel: string,
): void {
  for (const key of ["pages", "blocks", "fields", "operations"] as const) {
    const items = asRecordArray(parsed[key]);
    for (const item of items) {
      merged[key].push({ ...item, source_file_id: fid, source_path: rel });
    }
    merged.summary[key] += items.length;
  }

  for (const rawSm of asRecordArray(parsed["state_machines"])) {
    const smId = `SM-${String(merged.state_machines.length + 1).padStart(3, "0")}`;
    const sm: Record<string, unknown> = { ...rawSm, id: smId, source_file_id: fid, source_path: rel };
    merged.state_machines.push(sm);
    const entity = sm["entity"];
    for (const s of asRecordArray(sm["states"])) {
      const sName = s["name"];
      if (
        typeof sName === "string" &&
        sName &&
        !merged.states.some(
          (ex) => ex["name"] === sName && ex["entity"] === entity && ex["source_file_id"] === fid,
        )
      ) {
        merged.states.push({
          name: sName,
          entity,
          meaning: typeof s["meaning"] === "string" ? s["meaning"] : "",
          is_terminal: Boolean(s["is_terminal"]),
          line: s["line"],
          machine_id: smId,
          source_file_id: fid,
          source_path: rel,
          source: "state_machine",
        });
      }
    }
  }

  // 修复 page_attribute 全局去重：仅在同一 (source_file_id, page_id, name) 内去重
  for (const item of asRecordArray(parsed["states"])) {
    const sName = item["name"];
    const pageId = item["page_id"];
    if (typeof sName !== "string" || !sName) {
      continue;
    }
    const existsInPage = merged.states.some(
      (ex) =>
        ex["name"] === sName &&
        ex["source_file_id"] === fid &&
        (ex["source"] === "state_machine" || ex["page_id"] === pageId),
    );
    if (!existsInPage) {
      merged.states.push({
        ...item,
        source_file_id: fid,
        source_path: rel,
        source: "page_attribute",
      });
    }
  }

  for (const err of asRecordArray(parsed["errors"])) {
    merged.errors.push("file_id" in err ? err : { ...err, file_id: fid });
  }
}

function toStatePathMachines(raw: readonly Record<string, unknown>[]): StatePathMachineInput[] {
  return raw.map((sm) => ({
    entity: typeof sm["entity"] === "string" ? sm["entity"] : undefined,
    title: typeof sm["title"] === "string" ? sm["title"] : undefined,
    legacy_state_table: sm["legacy_state_table"] === true,
    source_file_id: typeof sm["source_file_id"] === "string" ? sm["source_file_id"] : undefined,
    file_id: typeof sm["file_id"] === "string" ? sm["file_id"] : undefined,
    line: typeof sm["line"] === "number" ? sm["line"] : undefined,
    states: asRecordArray(sm["states"]).map((st) => ({
      name: String(st["name"] ?? ""),
      lifecycle: typeof st["lifecycle"] === "string" ? st["lifecycle"] : undefined,
      initial: st["initial"] === true,
      terminal: st["terminal"] === true,
      is_terminal: st["is_terminal"] === true,
    })),
    transitions: asRecordArray(sm["transitions"]).map((tr) => ({
      action: typeof tr["action"] === "string" ? tr["action"] : undefined,
      from_states: asStringArray(tr["from_states"]),
      to_states: asStringArray(tr["to_states"]),
      operator: typeof tr["operator"] === "string" ? tr["operator"] : undefined,
      condition: typeof tr["condition"] === "string" ? tr["condition"] : undefined,
      failure: typeof tr["failure"] === "string" ? tr["failure"] : undefined,
      line: typeof tr["line"] === "number" ? tr["line"] : undefined,
    })),
  }));
}

export function compileIndex(
  projectRoot: string,
  requireCurrentFormat = false,
): Result<Record<string, unknown>, "manifest_error" | "io_error"> {
  const root = resolve(projectRoot);
  const manifestCheck = resolveWithinRoot(root, MANIFEST_RELATIVE_POSIX);
  if (!manifestCheck.ok) {
    return { ok: false, code: "manifest_error", message: `设计集清单路径异常: ${manifestCheck.message}` };
  }
  if (!isFilePath(manifestCheck.data.absolute)) {
    return { ok: false, code: "manifest_error", message: `设计集清单不存在: ${manifestCheck.data.absolute}` };
  }
  const manifestRes = readJsonFile(manifestCheck.data.absolute);
  if (!manifestRes.ok) {
    return { ok: false, code: "manifest_error", message: `设计集清单无法解析: ${manifestCheck.data.absolute}: ${manifestRes.message}` };
  }
  if (!isPlainRecord(manifestRes.data)) {
    return { ok: false, code: "manifest_error", message: "设计集清单顶层必须是对象" };
  }
  const filesRaw = manifestRes.data["files"];
  if (!Array.isArray(filesRaw)) {
    return { ok: false, code: "manifest_error", message: "设计集清单缺少 files 数组" };
  }

  const fileSha256: Record<string, string> = {};
  const rules: Record<string, unknown>[] = [];
  const journeys: IrJourney[] = [];
  const warnings: Record<string, unknown>[] = [];
  const pagesAcc: Record<string, unknown>[] = [];
  const blocksAcc: Record<string, unknown>[] = [];
  const fieldsAcc: Record<string, unknown>[] = [];
  const opsAcc: Record<string, unknown>[] = [];
  const statesAcc: Record<string, unknown>[] = [];
  const smAcc: Record<string, unknown>[] = [];
  const errorsAcc: Record<string, unknown>[] = [];
  const merged = {
    pages: pagesAcc,
    blocks: blocksAcc,
    fields: fieldsAcc,
    operations: opsAcc,
    states: statesAcc,
    state_machines: smAcc,
    errors: errorsAcc,
    summary: { files: 0, pages: 0, blocks: 0, fields: 0, operations: 0, errors: 0 },
  };

  const idSeen = new Map<string, string>();
  const ruleSeen = new Map<string, { line: number; fileLabel: string }>();
  const fileRecords: SemanticHashFileRecord[] = [];
  const exemptionsByFile: Record<string, Record<string, string>> = {};
  const validFiles: Record<string, unknown>[] = [];
  const plannedModuleIds = new Set<string>();
  const plannedModuleNames = new Map<string, string>();
  const externalSystemsRaw = Array.isArray(manifestRes.data["external_systems"])
    ? manifestRes.data["external_systems"]
    : [];
  const externalSystems = externalSystemsRaw
    .filter((e): e is Record<string, unknown> => isPlainRecord(e) && typeof e["id"] === "string" && typeof e["name"] === "string")
    .map((e) => ({
      id: String(e["id"]),
      name: String(e["name"]),
      status: typeof e["status"] === "string" ? e["status"] : "pending",
    }));

  for (const rawEntry of filesRaw) {
    if (!isPlainRecord(rawEntry)) {
      continue;
    }
    validFiles.push(rawEntry);
    const fid = rawEntry["id"];
    const ftype = rawEntry["type"];
    const rel = rawEntry["path"];
    if (typeof fid !== "string" || typeof rel !== "string") {
      merged.errors.push({
        code: "invalid_manifest_entry",
        message: `清单条目缺少 id/path: ${JSON.stringify(rawEntry)}`,
        file_id: null,
      });
      continue;
    }
    // 修复 duplicate_file_id 静默覆写：一旦重复立即记错并跳过覆写
    if (idSeen.has(fid)) {
      merged.errors.push({
        code: "duplicate_file_id",
        message: `重复文件 ID: ${fid}（已登记 ${idSeen.get(fid)}，忽略覆盖 ${rel}）`,
        file_id: fid,
      });
      continue;
    }
    idSeen.set(fid, rel);

    if (typeof ftype !== "string" || !isDesignFileType(ftype) || !VALID_TYPE_SET.has(ftype)) {
      merged.errors.push({
        code: "invalid_type",
        message: `${rel}: type 只允许 ${JSON.stringify(VALID_TYPES)}: ${JSON.stringify(ftype)}`,
        file_id: fid,
      });
      continue;
    }

    if (ftype === "module" && rawEntry["status"] === "planned") {
      plannedModuleIds.add(fid);
      const mk = moduleKey(rawEntry);
      if (mk) plannedModuleNames.set(fid, mk);
      warnings.push({
        code: "planned_module_placeholder",
        severity: "risk",
        message: `规划中占位模块 ${fid}（${rel}）尚未落盘，已跳过正文编译与强校验`,
        file_id: fid,
        path: rel,
      });
      continue;
    }

    const fileCheck = resolveWithinRoot(root, `${DESIGN_ROOT_REL_POSIX}/${rel}`);
    if (!fileCheck.ok || !isFilePath(fileCheck.data.absolute)) {
      merged.errors.push({
        code: "design_file_missing",
        message: fileCheck.ok ? `Design 文件不存在: ${rel}` : `Design 文件路径非法: ${rel}（${fileCheck.message}）`,
        file_id: fid,
      });
      continue;
    }

    let rawBytes: Buffer;
    let content: string;
    try {
      rawBytes = readFileSync(fileCheck.data.absolute);
      content = decodeUtf8Strict(rawBytes);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      merged.errors.push({ code: "parse_error", message: `${rel}: ${msg}`, file_id: fid });
      continue;
    }

    const digest = sha256Bytes(rawBytes);
    fileSha256[fid] = digest;
    const validatedType: DesignFileType = ftype;
    fileRecords.push({
      file_id: fid,
      file_type: validatedType,
      path: rel,
      content,
      file_sha256: digest,
    });
    exemptionsByFile[fid] = extractSeparationExemptions(content);

    const parsed =
      validatedType === "module"
        ? parseDesignModule(content, digest, requireCurrentFormat)
        : parseNonModuleDesign(content, digest, validatedType);
    mergeParsed(merged, parsed, fid, rel);

    if (validatedType === "system" || validatedType === "contract" || validatedType === "module") {
      for (const r of extractRules(content, fid, rel, validatedType)) {
        rules.push({ ...r });
      }
    }
    if (validatedType === "module") {
      journeys.push(...extractJourneys(content, fid, rel, moduleKey(rawEntry)));
    }
    const errStart = merged.errors.length;
    checkDuplicateRuleDefinitions(content, merged.errors, ruleSeen, rel);
    for (let i = errStart; i < merged.errors.length; i += 1) {
      const errObj = merged.errors[i];
      if (errObj) {
        errObj["file_id"] = fid;
      }
    }
  }

  const guideEntries = validFiles.filter((e) => e["type"] === "guide" && typeof e["path"] === "string");
  const experience = guideEntries.length > 0 ? compileExperience(root, guideEntries, merged.pages) : undefined;

  validateContractFields(root, { ...merged, warnings }, validFiles, {
    externalSystems,
    plannedModuleIds,
  });

  const pathFindings = analyzeAllStateMachines(
    toStatePathMachines(merged.state_machines),
    exemptionsByFile,
  );
  for (const pf of pathFindings) {
    if (pf.severity === "red") {
      const errItem: Record<string, unknown> = {
        code: pf.code,
        message: pf.message,
        object: pf.object,
        path: pf.path,
        line: pf.line ?? null,
      };
      if (pf.file_id) {
        errItem["file_id"] = pf.file_id;
      }
      merged.errors.push(errItem);
    }
  }

  const moduleFileIds = fileRecords
    .filter((rec) => rec.file_type === "module")
    .map((rec) => rec.file_id);
  const { errors: jErrors, warnings: jWarnings } = validateJourneys({
    journeys,
    pages: merged.pages,
    operations: merged.operations,
    state_machines: merged.state_machines,
    module_file_ids: moduleFileIds,
    externalSystems,
    plannedModuleIds,
    plannedModuleNames,
  });
  for (const je of jErrors) {
    merged.errors.push({ ...je });
  }
  for (const jw of jWarnings) {
    warnings.push({ ...jw });
  }

  for (const rw of checkRoleConsistency({
    pages: merged.pages,
    operations: merged.operations,
    state_machines: merged.state_machines,
  })) {
    warnings.push(rw);
  }

  const verEntries = collectVerificationRuleIds(root);
  if (verEntries.length > 0) {
    const designRuleIds = new Set(
      rules.map((r) => (typeof r["id"] === "string" ? r["id"] : "")).filter(Boolean),
    );
    const seenMissing = new Set<string>();
    for (const item of verEntries) {
      const key = `${item.file}\u0000${item.rule_id}`;
      if (!designRuleIds.has(item.rule_id) && !seenMissing.has(key)) {
        seenMissing.add(key);
        warnings.push({
          code: "verification_rule_id_missing_in_design",
          severity: "risk",
          message: `验证包 ${item.file} 第 ${item.line} 行引用的规则 ID “${item.rule_id}”在当前 Design 规则底账中不存在`,
          rule_id: item.rule_id,
          file: item.file,
          line: item.line,
        });
      }
    }
  }

  const glossaryTermsByFile: Record<string, NormalizedGlossaryEntry[]> = {};
  const glossary = collectProjectGlossary(root);
  for (const term of glossary.terms) {
    const list = (glossaryTermsByFile[term.file_id] ??= []);
    list.push({ canonical: term.canonical, avoid: [...term.avoid].sort() });
  }

  const { semantic_sha256, file_semantic_sha256 } = computeSemanticHashes(
    { ...merged, rules, journeys },
    fileRecords,
    glossaryTermsByFile,
  );

  merged.summary.files = idSeen.size;
  merged.summary.errors = merged.errors.length;

  const result: Record<string, unknown> = {
    schema_version: SCHEMA_VERSION,
    manifest_path: MANIFEST_RELATIVE_POSIX,
    file_sha256: fileSha256,
    semantic_sha256,
    file_semantic_sha256,
    pages: merged.pages,
    blocks: merged.blocks,
    fields: merged.fields,
    operations: merged.operations,
    states: merged.states,
    state_machines: merged.state_machines,
    rules,
    journeys,
    state_path_findings: pathFindings,
    warnings,
    errors: merged.errors,
    summary: merged.summary,
  };
  if (experience !== undefined) {
    result["experience"] = experience;
  }
  return { ok: true, data: result };
}
