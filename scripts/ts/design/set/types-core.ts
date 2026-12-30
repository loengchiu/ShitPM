/**
 * DesignSet 清单共享常量、路径校验与语义指纹桥接核心（迁自 scripts/python/design-set.py）。
 */

import { join, resolve } from "node:path";
import type { Result } from "../../ir/ir-v2.ts";
import {
  DESIGN_ROOT_REL_POSIX,
  isFilePath,
  isPlainRecord,
  readJsonFile,
  resolveWithinRoot,
  sha256Text,
  writeUtf8,
} from "../../lib/index.ts";
import { MANIFEST_RELATIVE_POSIX, VALID_TYPES } from "../frontends/common.ts";
import { compileIndex } from "../passes/compile-pass.ts";

export const SCHEMA_SET = "shitpm-design-set/v1" as const;
export const SCHEMA_INPUTS = "shitpm-design-inputs/v1" as const;
export const PRD_PROV_REL_POSIX = ".workflow/provenance/prd.json" as const;
export const PROTO_PROV_REL_POSIX = ".workflow/provenance/prototype.json" as const;

export const ID_RE = /^(MAP|SYS|CON|MOD|GUI)-\d{3}$/;
export const DEC_RE = /^DEC-\d{3}$/;
export const EXT_RE = /^EXT-\d{3}$/;
export const MAP_ID_RE = /\b(MAP|SYS|CON|MOD|GUI|DEC|EXT)-\d{3}\b/g;
export const LINK_RE = /\[[^\]]*\]\(([^)]+)\)/g;
export const SHA256_RE = /^[0-9a-f]{64}$/;

export const VALID_TYPE_SET: ReadonlySet<string> = new Set(VALID_TYPES);
export const FILE_STATUSES = ["active", "planned"] as const;
export type FileStatus = (typeof FILE_STATUSES)[number];
export const EXTERNAL_SYSTEM_STATUSES = ["confirmed", "pending"] as const;
export type ExternalSystemStatus = (typeof EXTERNAL_SYSTEM_STATUSES)[number];
export const EXTERNAL_SYSTEM_STATUS_SET: ReadonlySet<string> = new Set(EXTERNAL_SYSTEM_STATUSES);

export interface ExternalSystemEntry {
  readonly id: string;
  readonly name: string;
  readonly authority_scope: string;
  readonly data_owner: string;
  readonly confirmer: string;
  readonly status: ExternalSystemStatus;
  readonly notes?: string;
}

export function isPlannedModule(entry: unknown): boolean {
  return isPlainRecord(entry) && entry["status"] === "planned";
}

export function validateExternalSystems(raw: unknown): {
  entries: ExternalSystemEntry[];
  errors: string[];
  ids: Set<string>;
} {
  const entries: ExternalSystemEntry[] = [];
  const errors: string[] = [];
  const ids = new Set<string>();
  if (raw === undefined) {
    return { entries, errors, ids };
  }
  if (!Array.isArray(raw)) {
    errors.push("external_systems 必须是数组");
    return { entries, errors, ids };
  }
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isPlainRecord(item)) {
      errors.push(`external_systems[${i}] 必须是对象`);
      continue;
    }
    const id = item["id"];
    if (typeof id !== "string" || !EXT_RE.test(id)) {
      errors.push(`external_systems[${i}].id 必须匹配 EXT-NNN: ${JSON.stringify(id)}`);
    } else if (ids.has(id)) {
      errors.push(`重复外部系统 ID: ${id}`);
    } else {
      ids.add(id);
    }
    const name = item["name"];
    if (typeof name !== "string" || !name.trim()) {
      errors.push(`external_systems[${i}].name 必须是非空字符串`);
    }
    const status = item["status"];
    if (typeof status !== "string" || !EXTERNAL_SYSTEM_STATUS_SET.has(status)) {
      errors.push(`external_systems[${i}].status 只允许 ["confirmed","pending"]: ${JSON.stringify(status)}`);
    }
    for (const key of ["authority_scope", "data_owner", "confirmer"] as const) {
      if (typeof item[key] !== "string" || !item[key].trim()) {
        errors.push(`external_systems[${i}].${key} 必须是非空字符串`);
      }
    }
    if (item["notes"] !== undefined && typeof item["notes"] !== "string") {
      errors.push(`external_systems[${i}].notes 必须是字符串`);
    }
    if (
      typeof id === "string" &&
      EXT_RE.test(id) &&
      typeof name === "string" &&
      name.trim().length > 0 &&
      (status === "confirmed" || status === "pending")
    ) {
      entries.push({
        id,
        name,
        authority_scope: typeof item["authority_scope"] === "string" ? item["authority_scope"] : "",
        data_owner: typeof item["data_owner"] === "string" ? item["data_owner"] : "",
        confirmer: typeof item["confirmer"] === "string" ? item["confirmer"] : "",
        status,
        ...(typeof item["notes"] === "string" ? { notes: item["notes"] } : {}),
      });
    }
  }
  return { entries, errors, ids };
}

export const VALID_DECISION_STATUS = ["defined", "pending", "excluded"] as const;
export const VALID_TARGET_STATUS = ["current", "affected", "incomplete"] as const;
export const VALID_CHECK_STATUS = ["passed", "failed", "not_run"] as const;

export const VALID_DECISION_SET: ReadonlySet<string> = new Set(VALID_DECISION_STATUS);
export const VALID_TARGET_SET: ReadonlySet<string> = new Set(VALID_TARGET_STATUS);
export const VALID_CHECK_SET: ReadonlySet<string> = new Set(VALID_CHECK_STATUS);

export type DesignSetArtifact = "prd" | "prototype";

export interface DesignSetCommandResult {
  readonly exitCode: 0 | 1 | 2;
  readonly payload: Readonly<Record<string, unknown>>;
}

export function isValidSha256(value: unknown): value is string {
  return typeof value === "string" && SHA256_RE.test(value);
}

export function manifestAbsPath(projectRoot: string): string {
  return join(resolve(projectRoot), MANIFEST_RELATIVE_POSIX);
}

export function designFileAbsPath(projectRoot: string, rel: string): string {
  return resolve(projectRoot, DESIGN_ROOT_REL_POSIX, rel);
}

export function provenanceAbsPath(projectRoot: string, artifact: DesignSetArtifact): string {
  return join(resolve(projectRoot), artifact === "prd" ? PRD_PROV_REL_POSIX : PROTO_PROV_REL_POSIX);
}

export function saveJsonFile(filePath: string, data: unknown): void {
  writeUtf8(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

const DESIGN_SET_HELP_MAP: Readonly<Record<string, string>> = {
  check: "用法：node scripts/ts/design-set.ts check --project-root <dir>\n校验设计集清单结构、路径、依赖环、外部系统、决策与文件指纹。",
  refresh: "用法：node scripts/ts/design-set.ts refresh --project-root <dir>\n刷新全部 active 文件的 sha256、semantic_sha256 与 set_sha256。",
  closure: "用法：node scripts/ts/design-set.ts closure --project-root <dir> --targets <ID1> [ID2 ...]\n按依赖顺序输出目标文件 ID 的递归闭包（自动隔离 planned 依赖）。",
  sync: "用法：node scripts/ts/design-set.ts sync --project-root <dir> [--write]\n默认只读报告变更文件与受影响模块/页面；加 --write 才写回清单指纹。",
  "check-inputs": "用法：node scripts/ts/design-set.ts check-inputs --project-root <dir> --artifact <prd|prototype> [--target <id>] [--strict-file-hash]\n检查下游 provenance 是否与当前 Design 指纹一致。",
  "record-inputs": "用法：node scripts/ts/design-set.ts record-inputs --project-root <dir> (--auto --output-path <path> [可选覆写] | --artifact <prd|prototype> --target-id <id> --target-name <name> --output-path <path> --output-locator <locator> --inputs <id1,id2,...>) [--module <name>] [--iteration <name>] [--scope-kind baseline|delta]\n记录下游输入依据并置 current/passed（--auto 可自动推导参数，遇歧义或 planned 依赖报 exit=2）。",
  "export-checklist": "用法：node scripts/ts/design-set.ts export-checklist --project-root <dir> [--format md|json] [--out <path>] [--owner <name>]\n导出 pending 决策与外部权威边界中文确认清单（阻断清零请用 stage-verify.ts --stage design --strict-pending）。",
};

export function formatDesignSetHelp(command?: string): string {
  if (command && command in DESIGN_SET_HELP_MAP) {
    return `${DESIGN_SET_HELP_MAP[command]}\n`;
  }
  const lines = [
    "用法：node scripts/ts/design-set.ts <子命令> --project-root <dir> [选项]",
    "子命令：check | refresh | closure | sync | check-inputs | record-inputs | export-checklist",
    "查看子命令帮助：node scripts/ts/design-set.ts <子命令> --help",
    "",
    ...Object.entries(DESIGN_SET_HELP_MAP).map(([cmd, text]) => `  ${cmd}: ${text.split("\n")[1] ?? ""}`),
  ];
  return `${lines.join("\n")}\n`;
}

export function validatePathField(rel: string): string[] {
  const problems: string[] = [];
  if (!rel || rel.startsWith("/") || rel.startsWith("\\")) {
    problems.push(`path 不得是绝对路径: ${JSON.stringify(rel)}`);
  }
  if (/^[A-Za-z]:/.test(rel)) {
    problems.push(`path 不得是绝对路径或盘符路径: ${JSON.stringify(rel)}`);
  }
  if (rel.split("/").includes("..")) {
    problems.push(`path 不得包含 ..: ${JSON.stringify(rel)}`);
  }
  if (rel.includes("\\")) {
    problems.push(`path 必须使用 / 分隔: ${JSON.stringify(rel)}`);
  }
  if (rel.endsWith("/")) {
    problems.push(`path 不得以 / 结尾: ${JSON.stringify(rel)}`);
  }
  return problems;
}

export function isWithinDesignRoot(projectRoot: string, rel: string): boolean {
  const res = resolveWithinRoot(resolve(projectRoot, DESIGN_ROOT_REL_POSIX), rel, { allowRoot: false });
  return res.ok;
}

export function loadManifestRaw(
  projectRoot: string,
): Result<Record<string, unknown>, "manifest_missing" | "manifest_invalid"> {
  const path = manifestAbsPath(projectRoot);
  if (!isFilePath(path)) {
    return { ok: false, code: "manifest_missing", message: `设计集清单不存在: ${MANIFEST_RELATIVE_POSIX}` };
  }
  const res = readJsonFile(path);
  if (!res.ok || !isPlainRecord(res.data)) {
    return { ok: false, code: "manifest_invalid", message: `设计集清单不是有效 JSON: ${MANIFEST_RELATIVE_POSIX}` };
  }
  return { ok: true, data: res.data };
}

export function loadProvenanceRaw(
  projectRoot: string,
  artifact: DesignSetArtifact,
): Result<{ data: Record<string, unknown>; missing: boolean }, "prov_invalid"> {
  const path = provenanceAbsPath(projectRoot, artifact);
  if (!isFilePath(path)) {
    return {
      ok: true,
      data: {
        data: { schema_version: SCHEMA_INPUTS, artifact, targets: [] },
        missing: true,
      },
    };
  }
  const res = readJsonFile(path);
  if (!res.ok || !isPlainRecord(res.data)) {
    return { ok: false, code: "prov_invalid", message: `provenance 不是有效 JSON: ${path}` };
  }
  return { ok: true, data: { data: res.data, missing: false } };
}

export function computeSetSha256(files: readonly unknown[], externalSystems?: readonly unknown[]): string {
  const valid = files.filter(
    (e): e is Record<string, unknown> => isPlainRecord(e) && typeof e["id"] === "string",
  );
  valid.sort((a, b) => {
    const idA = String(a["id"]);
    const idB = String(b["id"]);
    return idA < idB ? -1 : idA > idB ? 1 : 0;
  });
  const parts: string[] = [];
  for (const entry of valid) {
    parts.push(String(entry["id"] ?? ""));
    parts.push(String(entry["path"] ?? ""));
    parts.push(isPlannedModule(entry) ? "planned" : String(entry["sha256"] ?? ""));
  }
  if (Array.isArray(externalSystems) && externalSystems.length > 0) {
    const validExt = externalSystems.filter(
      (e): e is Record<string, unknown> => isPlainRecord(e) && typeof e["id"] === "string",
    );
    validExt.sort((a, b) => {
      const idA = String(a["id"]);
      const idB = String(b["id"]);
      return idA < idB ? -1 : idA > idB ? 1 : 0;
    });
    for (const ext of validExt) {
      parts.push(`${String(ext["id"] ?? "")}:${String(ext["status"] ?? "")}:${String(ext["authority_scope"] ?? "")}`);
    }
  }
  return sha256Text(parts.join(""));
}

export function rewriteSetSha256(data: Record<string, unknown>): void {
  const files = Array.isArray(data["files"]) ? data["files"] : [];
  const externalSystems = Array.isArray(data["external_systems"]) ? data["external_systems"] : undefined;
  data["set_sha256"] = computeSetSha256(files, externalSystems);
}

/** 进程内直调 `compileIndex` 计算当前磁盘文件的 `file_semantic_sha256`（零子进程套娃）。 */
export function computeFileSemanticHashes(projectRoot: string): {
  map: Record<string, string>;
  ok: boolean;
  failedFids: Set<string>;
} {
  const compiledRes = compileIndex(resolve(projectRoot));
  if (!compiledRes.ok) {
    return { map: {}, ok: false, failedFids: new Set() };
  }
  const compiled = compiledRes.data;
  const rawErrors = compiled["errors"];
  if (!Array.isArray(rawErrors)) {
    return { map: {}, ok: false, failedFids: new Set() };
  }
  const fatalCodes = new Set(["parse_error", "unsupported_format", "invalid_type"]);
  const failedFids = new Set<string>();
  for (const err of rawErrors) {
    if (isPlainRecord(err) && typeof err["code"] === "string" && fatalCodes.has(err["code"])) {
      const fid = err["file_id"];
      if (typeof fid !== "string" || !fid.trim()) {
        return { map: {}, ok: false, failedFids: new Set() };
      }
      failedFids.add(fid);
    }
  }
  const rawMap = compiled["file_semantic_sha256"];
  if (!isPlainRecord(rawMap)) {
    return { map: {}, ok: false, failedFids: new Set() };
  }
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawMap)) {
    if (!failedFids.has(k) && isValidSha256(v)) {
      cleaned[k] = v;
    }
  }
  return { map: cleaned, ok: true, failedFids };
}

export function hasDependencyCycle(
  fid: string,
  idToEntry: ReadonlyMap<string, Record<string, unknown>>,
  visiting: Set<string>,
  visited: Set<string>,
): boolean {
  if (visiting.has(fid)) {
    return true;
  }
  if (visited.has(fid)) {
    return false;
  }
  visiting.add(fid);
  const entry = idToEntry.get(fid);
  const deps = entry && Array.isArray(entry["depends_on"]) ? entry["depends_on"] : [];
  for (const dep of deps) {
    if (typeof dep === "string" && idToEntry.has(dep) && hasDependencyCycle(dep, idToEntry, visiting, visited)) {
      return true;
    }
  }
  visiting.delete(fid);
  visited.add(fid);
  return false;
}
