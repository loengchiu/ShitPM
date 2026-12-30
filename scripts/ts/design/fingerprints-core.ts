/**
 * 细粒度 Design IR v2 与验证包实体指纹计算核心（迁自 scripts/python/ir_fingerprints.py）。
 *
 * 闭环体检第 2 批缺陷：
 * - 为字段、操作、状态机与权限增加模块作用域键（`<kind>:<file_id>:...`），
 *   并在无跨模块冲突时同时保留兼容短键，杜绝跨模块同名实体静默串脏。
 */

import { readdirSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import {
  isDirPath,
  isFilePath,
  isPlainRecord,
  readUtf8Safe,
  sha256Text,
  toPosixPath,
} from "../lib/index.ts";
import { MANIFEST_RELATIVE_POSIX } from "./frontends/common.ts";
import { canonicalSha256, normalizeSemanticValue } from "./ir-v2/semantic-hash-core.ts";
import { buildPrdPermissions } from "./passes/prd-view-pass.ts";
import { loadOrCompileIndexReadonly } from "./slice/extract-core.ts";
import { matchRuleType, parseVerificationTables } from "./verification-core.ts";

export const VERIF_TYPE_SLUGS: Readonly<Record<string, string>> = {
  计算型: "calc",
  状态型: "state",
  权限型: "perm",
  事件型: "event",
  映射型: "map",
  生命周期型: "lifecycle",
};

export interface VerificationCase {
  readonly ref_id: string;
  readonly rule_id: string;
  readonly rule_type: string;
  readonly type_slug: string;
  readonly file: string;
  readonly line: number;
  readonly columns: Readonly<Record<string, string>>;
  readonly scenario_type: string;
  readonly input_text: string;
  readonly expected_text: string;
  readonly precision_text: string;
  readonly target_text: string;
}

export interface EntityFingerprintsResult {
  readonly index_available: boolean;
  readonly index_error: string | null;
  readonly fingerprints: Record<string, string>;
  readonly verification_cases: VerificationCase[];
  readonly verification_errors: readonly string[];
  readonly index: Record<string, unknown> | null;
}

export function cleanRefToken(value: unknown): string {
  return String(value ?? "")
    .trim()
    .replaceAll("-->", "")
    .replaceAll(">", "_")
    .replaceAll("<", "_")
    .replaceAll(":", "_")
    .replace(/[\s,，]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function hash12(payload: unknown): string {
  return canonicalSha256(normalizeSemanticValue(payload)).slice(0, 12);
}

function isExcludedVerifPath(relParts: readonly string[]): boolean {
  for (let i = 0; i < relParts.length - 1; i += 1) {
    const part = relParts[i] ?? "";
    if (part.startsWith(".") || part.startsWith("_")) {
      return true;
    }
  }
  const name = relParts[relParts.length - 1] ?? "";
  return name.startsWith(".") || name.startsWith("_") || name.toLowerCase() === "readme.md";
}

function rowToCaseFields(ruleType: string, rowMap: Readonly<Record<string, string>>): {
  scenario_type: string;
  input_text: string;
  expected_text: string;
  precision_text: string;
  target_text: string;
} {
  const g = (k: string): string => rowMap[k] ?? "";
  if (ruleType === "计算型") {
    return {
      scenario_type: "计算口径",
      input_text: g("输入"),
      expected_text: g("预期输出"),
      precision_text: g("精度与舍入") || "按公式精确校验",
      target_text: g("规则描述与 Design 落点"),
    };
  }
  if (ruleType === "状态型") {
    const entity = g("状态机实体");
    const startS = g("起始状态");
    const trigger = g("触发动作与角色");
    const targetS = g("目标状态");
    const allowed = g("是否允许（含非法迁移反例）");
    return {
      scenario_type: "状态流转",
      input_text: `${entity}处于「${startS}」，执行「${trigger}」`.replace(/^[：]+|[：]+$/g, ""),
      expected_text: `目标状态：${targetS}；判定：${allowed}`.replace(/^[；]+|[；]+$/g, ""),
      precision_text: "状态迁移与非法流转拦截",
      target_text: `${entity} ${trigger} ${startS} ${targetS}`.trim(),
    };
  }
  if (ruleType === "权限型") {
    const role = g("角色");
    const scope = g("操作或数据范围");
    const expected = g("预期结果");
    const counter = g("越权反例");
    const expFull = counter && !["—", "-", "无"].includes(counter) ? `${expected}（越权反例：${counter}）` : expected;
    return {
      scenario_type: "权限隔离",
      input_text: `角色「${role}」访问或执行「${scope}」`,
      expected_text: expFull,
      precision_text: "角色与数据范围隔离",
      target_text: `${role} ${scope}`.trim(),
    };
  }
  if (ruleType === "事件型") {
    const event = g("触发事件");
    const timing = g("触发时机");
    const action = g("预期通知或动作");
    const idemp = g("重复触发与幂等预期");
    const fail = g("失败恢复预期");
    return {
      scenario_type: "事件触发",
      input_text: timing ? `${event}（时机：${timing}）` : event,
      expected_text: idemp ? `${action}（幂等：${idemp}）` : action,
      precision_text: fail ? `失败恢复：${fail}` : "事件幂等与恢复",
      target_text: `${event} ${action}`.trim(),
    };
  }
  if (ruleType === "映射型") {
    const src = g("源对象或字段");
    const dst = g("目标对象或字段");
    const rule = g("映射规则");
    const uncovered = g("未覆盖源预期");
    const recon = g("对账预期");
    return {
      scenario_type: "映射对账",
      input_text: `源「${src}」映射至目标「${dst}」`,
      expected_text: uncovered ? `${rule}（未覆盖：${uncovered}）` : rule,
      precision_text: recon ? `对账：${recon}` : "映射完整性校验",
      target_text: `${src} ${dst}`.trim(),
    };
  }
  const obj = g("对象");
  const stage = g("生命周期阶段");
  const matrix = g("状态到操作矩阵结论");
  const prop = g("删除与归档传播预期");
  return {
    scenario_type: "生命周期",
    input_text: `对象「${obj}」处于「${stage}」阶段`,
    expected_text: matrix,
    precision_text: prop ? `删除与归档传播：${prop}` : "生命周期操作约束",
    target_text: `${obj} ${stage}`.trim(),
  };
}

function listMdFiles(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      listMdFiles(full, out);
    } else if (st.isFile() && extname(name).toLowerCase() === ".md") {
      out.push(full);
    }
  }
}

export function loadVerificationCases(
  projectRoot: string,
): { cases: VerificationCase[]; errors: string[] } {
  const root = resolve(projectRoot);
  const verifRoot = join(root, "output", "verification");
  if (!isDirPath(verifRoot)) {
    return { cases: [], errors: [] };
  }
  const files: string[] = [];
  listMdFiles(verifRoot, files);
  files.sort();

  const cases: VerificationCase[] = [];
  const errors: string[] = [];
  for (const mdPath of files) {
    const relParts = toPosixPath(relative(verifRoot, mdPath)).split("/");
    if (isExcludedVerifPath(relParts)) {
      continue;
    }
    const readRes = readUtf8Safe(mdPath);
    if (!readRes.ok) {
      errors.push(readRes.message);
      continue;
    }
    const relPosix = toPosixPath(relative(root, mdPath));
    for (const table of parseVerificationTables(readRes.data)) {
      const ruleType = matchRuleType(table.headers);
      if (!ruleType) {
        continue;
      }
      const typeSlug = VERIF_TYPE_SLUGS[ruleType] ?? "other";
      for (const row of table.rows) {
        const rowMap: Record<string, string> = {};
        for (let idx = 0; idx < table.headers.length; idx += 1) {
          const h = table.headers[idx];
          if (h !== undefined) {
            rowMap[h] = row.cells[idx] ?? "";
          }
        }
        const ruleId = cleanRefToken(rowMap["规则 ID"]);
        if (!ruleId) {
          continue;
        }
        cases.push({
          ref_id: `verif:${typeSlug}:${ruleId}`,
          rule_id: ruleId,
          rule_type: ruleType,
          type_slug: typeSlug,
          file: relPosix,
          line: row.line,
          columns: rowMap,
          ...rowToCaseFields(ruleType, rowMap),
        });
      }
    }
  }
  return { cases, errors };
}

function recordLegacyKey(
  legacyValues: Map<string, Set<string>>,
  key: string,
  fp: string,
): void {
  let bucket = legacyValues.get(key);
  if (!bucket) {
    bucket = new Set();
    legacyValues.set(key, bucket);
  }
  bucket.add(fp);
}

export function computeEntityFingerprints(
  projectRoot: string,
  indexInput?: Record<string, unknown> | null,
): EntityFingerprintsResult {
  const root = resolve(projectRoot);
  let resolvedIndex: Record<string, unknown> | null = indexInput ?? null;
  let indexAvailable = resolvedIndex !== null;
  let indexError: string | null = null;

  if (resolvedIndex === null) {
    if (isFilePath(join(root, MANIFEST_RELATIVE_POSIX))) {
      const res = loadOrCompileIndexReadonly(root);
      if (res.ok) {
        resolvedIndex = res.data;
        indexAvailable = true;
      } else {
        indexError = res.message;
      }
    }
  }

  const fingerprints: Record<string, string> = {};
  const legacyCandidates = new Map<string, Set<string>>();

  if (resolvedIndex) {
    const pagesById = new Map<string, Record<string, unknown>>();
    const pages = Array.isArray(resolvedIndex["pages"]) ? resolvedIndex["pages"].filter(isPlainRecord) : [];
    for (const p of pages) {
      if (typeof p["id"] === "string" && p["id"]) {
        pagesById.set(p["id"], p);
      }
    }
    const blocksById = new Map<string, Record<string, unknown>>();
    const blocks = Array.isArray(resolvedIndex["blocks"]) ? resolvedIndex["blocks"].filter(isPlainRecord) : [];
    for (const b of blocks) {
      if (typeof b["id"] === "string" && b["id"]) {
        blocksById.set(b["id"], b);
      }
    }

    const rules = Array.isArray(resolvedIndex["rules"]) ? resolvedIndex["rules"].filter(isPlainRecord) : [];
    for (const rule of rules) {
      const rid = cleanRefToken(rule["id"]);
      if (!rid) {
        continue;
      }
      fingerprints[`rule:${rid}`] = hash12({
        id: rid,
        layer: rule["layer"] ?? "",
        statement: rule["statement"] ?? "",
        targets: rule["targets"] ?? "",
      });
    }

    const fields = Array.isArray(resolvedIndex["fields"]) ? resolvedIndex["fields"].filter(isPlainRecord) : [];
    for (const field of fields) {
      const fname = cleanRefToken(field["name"]);
      if (!fname) {
        continue;
      }
      const page = pagesById.get(String(field["page_id"] ?? ""));
      const block = blocksById.get(String(field["block_id"] ?? ""));
      const rawPage = String(page?.["name"] ?? field["page_id"] ?? "");
      const rawBlock = String(block?.["name"] ?? field["block_id"] ?? "");
      const pname = cleanRefToken(rawPage);
      const bname = cleanRefToken(rawBlock);
      const scope = cleanRefToken(field["source_file_id"] ?? field["file_id"] ?? "");
      const fp = hash12({
        name: field["name"] ?? "",
        page: rawPage,
        block: rawBlock,
        attributes: field["attributes"] ?? {},
      });
      if (pname && bname) {
        if (scope) fingerprints[`field:${scope}:${pname}:${bname}:${fname}`] = fp;
        recordLegacyKey(legacyCandidates, `field:${pname}:${bname}:${fname}`, fp);
      } else if (pname) {
        if (scope) fingerprints[`field:${scope}:${pname}:${fname}`] = fp;
        recordLegacyKey(legacyCandidates, `field:${pname}:${fname}`, fp);
      }
      const fid = cleanRefToken(field["id"]);
      if (fid) {
        if (scope) fingerprints[`field:${scope}:${fid}`] = fp;
        recordLegacyKey(legacyCandidates, `field:${fid}`, fp);
      }
    }

    const operations = Array.isArray(resolvedIndex["operations"]) ? resolvedIndex["operations"].filter(isPlainRecord) : [];
    for (const op of operations) {
      const oname = cleanRefToken(op["name"]);
      if (!oname) {
        continue;
      }
      const page = pagesById.get(String(op["page_id"] ?? ""));
      const block = blocksById.get(String(op["block_id"] ?? ""));
      const rawPage = String(page?.["name"] ?? op["page_id"] ?? "");
      const rawBlock = String(block?.["name"] ?? op["block_id"] ?? "");
      const pname = cleanRefToken(rawPage);
      const bname = cleanRefToken(rawBlock);
      const scope = cleanRefToken(op["source_file_id"] ?? op["file_id"] ?? "");
      const fp = hash12({
        name: op["name"] ?? "",
        page: rawPage,
        block: rawBlock,
        attributes: op["attributes"] ?? {},
      });
      if (pname && bname) {
        if (scope) fingerprints[`op:${scope}:${pname}:${bname}:${oname}`] = fp;
        recordLegacyKey(legacyCandidates, `op:${pname}:${bname}:${oname}`, fp);
      } else if (pname) {
        if (scope) fingerprints[`op:${scope}:${pname}:${oname}`] = fp;
        recordLegacyKey(legacyCandidates, `op:${pname}:${oname}`, fp);
      }
      const oid = cleanRefToken(op["id"]);
      if (oid) {
        if (scope) fingerprints[`op:${scope}:${oid}`] = fp;
        recordLegacyKey(legacyCandidates, `op:${oid}`, fp);
      }
    }

    const sms = Array.isArray(resolvedIndex["state_machines"]) ? resolvedIndex["state_machines"].filter(isPlainRecord) : [];
    for (const sm of sms) {
      const smId = cleanRefToken(sm["id"]);
      const scope = cleanRefToken(sm["source_file_id"] ?? sm["file_id"] ?? "");
      const fp = hash12({
        id: sm["id"] ?? "",
        entity: sm["entity"] ?? "",
        title: sm["title"] ?? "",
        name: sm["name"] ?? "",
        states: sm["states"] ?? [],
        transitions: sm["transitions"] ?? [],
      });
      if (smId) {
        fingerprints[`sm:${smId}`] = fp;
      }
      for (const aliasKey of ["entity", "title", "name"]) {
        const alias = cleanRefToken(sm[aliasKey]);
        if (alias && alias !== smId) {
          if (scope) fingerprints[`sm:${scope}:${alias}`] = fp;
          recordLegacyKey(legacyCandidates, `sm:${alias}`, fp);
        }
      }
    }

    for (const perm of buildPrdPermissions(resolvedIndex)) {
      const pname = cleanRefToken(perm.page);
      const role = cleanRefToken(perm.role);
      const scope = cleanRefToken(perm.source_file_id);
      if (!pname || !role) {
        continue;
      }
      const fp = hash12({
        page: perm.page,
        role: perm.role,
        scope: perm.scope,
        actions: [...perm.actions].sort(),
      });
      if (scope) {
        fingerprints[`perm:${scope}:${pname}:${role}`] = fp;
      }
      recordLegacyKey(legacyCandidates, `perm:${pname}:${role}`, fp);
    }

    // 仅在无跨模块冲突时导出兼容短键；发生冲突时禁止用后模块静默覆盖前模块
    for (const [key, fps] of legacyCandidates) {
      if (fps.size === 1) {
        const only = fps.values().next().value;
        if (only !== undefined) {
          fingerprints[key] = only;
        }
      }
    }
  }

  const { cases: verifCases, errors: verifErrors } = loadVerificationCases(root);
  const grouped = new Map<string, Array<{ rule_type: string; rule_id: string; columns: Readonly<Record<string, string>> }>>();
  for (const c of verifCases) {
    let list = grouped.get(c.ref_id);
    if (!list) {
      list = [];
      grouped.set(c.ref_id, list);
    }
    list.push({ rule_type: c.rule_type, rule_id: c.rule_id, columns: c.columns });
  }
  for (const [refId, rows] of grouped) {
    const ordered = [...rows].sort((a, b) => {
      const ha = canonicalSha256(normalizeSemanticValue(a));
      const hb = canonicalSha256(normalizeSemanticValue(b));
      return ha < hb ? -1 : ha > hb ? 1 : 0;
    });
    fingerprints[refId] = hash12(ordered);
  }

  return {
    index_available: indexAvailable,
    index_error: indexError,
    fingerprints,
    verification_cases: verifCases,
    verification_errors: verifErrors,
    index: resolvedIndex,
  };
}

export function computeRefsHash(
  refs: readonly string[],
  fingerprints: Readonly<Record<string, string>>,
): { hash: string; missing: string[] } {
  const cleaned = [...new Set(refs.map((r) => r.trim()).filter(Boolean))].sort();
  const missing = cleaned.filter((r) => !(r in fingerprints));
  const lines = cleaned.map((r) => `${r}=${fingerprints[r] ?? "MISSING"}`);
  return { hash: sha256Text(lines.join("\n")).slice(0, 12), missing };
}

export function formatRefsAttr(refs: readonly string[]): string {
  return [...new Set(refs.map((r) => r.trim()).filter(Boolean))].sort().join(",");
}
