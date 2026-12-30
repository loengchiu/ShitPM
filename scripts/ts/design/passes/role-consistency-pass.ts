/**
 * Design 四表角色交叉一致校验纯函数 pass（4.3.0 T-5）。
 *
 * 校验范围：页面、操作、状态机（旅程角色由既有 journeys-core 负责）；
 * 全部告警固定输出 `severity: "risk"`（绝不报 `red`），并显式映射 `file`/`file_id`
 * 供 `collect-core.ts` 精确定位。针对 4 类真实噪声做分诊降噪：
 * 1. 非人工系统词（`NON_HUMAN_ROLE_TOKENS`）直接过滤；
 * 2. 通配角色词（`WILDCARD_ROLE_TOKENS`）直接过滤且将所在页面视为接受任意角色；
 * 3. 超长（>12 字）或含谓词词的角色项归入 `role_token_looks_like_sentence`；
 * 4. `inherited_from` 同构继承子页的操作角色差异单独归入 `inherited_role_mismatch`。
 */

import { WILDCARD_ROLE_TOKENS, isPlainRecord, splitRoles } from "../../lib/index.ts";

export const ROLE_CONSISTENCY_WARNING_CODES = [
  "inherited_role_mismatch",
  "role_token_looks_like_sentence",
  "operation_role_not_in_page",
  "state_machine_role_orphan",
] as const;

const SENTENCE_PREDICATE_TOKENS: readonly string[] = [
  "可点击",
  "重试",
  "失败后",
  "用于",
  "触发",
  "自动执行",
];

const MAX_ROLE_TOKEN_LEN = 12;

export interface RoleConsistencyInput {
  readonly pages: readonly Readonly<Record<string, unknown>>[];
  readonly operations: readonly Readonly<Record<string, unknown>>[];
  readonly state_machines: readonly Readonly<Record<string, unknown>>[];
}

function getStr(rec: Readonly<Record<string, unknown>>, key: string): string {
  const val = rec[key];
  return typeof val === "string" ? val.trim() : "";
}

function getAttrs(rec: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const attrs = rec["attributes"];
  return isPlainRecord(attrs) ? attrs : {};
}

function looksLikeSentence(role: string): boolean {
  return role.length > MAX_ROLE_TOKEN_LEN || SENTENCE_PREDICATE_TOKENS.some((tok) => role.includes(tok));
}

function parseEffectiveRoles(raw: string): { roles: string[]; hasWildcard: boolean } {
  const tokens = splitRoles(raw, { stripParenthetical: true, excludeNonHuman: true });
  let hasWildcard = false;
  const roles: string[] = [];
  for (const tok of tokens) {
    if (WILDCARD_ROLE_TOKENS.has(tok)) {
      hasWildcard = true;
      continue;
    }
    roles.push(tok);
  }
  return { roles, hasWildcard };
}

function hasInheritedFrom(page: Readonly<Record<string, unknown>>): boolean {
  const direct = getStr(page, "inherited_from");
  if (direct) return true;
  const attrs = getAttrs(page);
  return Boolean(getStr(attrs, "inherited_from"));
}

function buildLocationFields(rec: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const file = getStr(rec, "source_path") || getStr(rec, "file");
  const fileId = getStr(rec, "source_file_id") || getStr(rec, "file_id");
  if (file) out["file"] = file;
  if (fileId) out["file_id"] = fileId;
  if (typeof rec["line"] === "number") out["line"] = rec["line"];
  return out;
}

export function checkRoleConsistency(input: RoleConsistencyInput): Record<string, unknown>[] {
  const warnings: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  const pushWarn = (
    code: (typeof ROLE_CONSISTENCY_WARNING_CODES)[number],
    message: string,
    loc: Record<string, unknown>,
    role: string,
  ): void => {
    const key = `${code}\u0000${String(loc["file"] ?? loc["file_id"] ?? "")}\u0000${String(loc["line"] ?? "")}\u0000${role}\u0000${String(loc["page"] ?? loc["state"] ?? "")}`;
    if (seen.has(key)) return;
    seen.add(key);
    warnings.push({ code, severity: "risk", message, role, ...loc });
  };

  interface PageMeta {
    readonly name: string;
    readonly fileId: string;
    readonly inherited: boolean;
    readonly hasWildcard: boolean;
    readonly roles: Set<string>;
  }
  const pageById = new Map<string, PageMeta>();
  const moduleUnionRoles = new Map<string, Set<string>>();

  const addModuleRole = (fid: string, role: string): void => {
    if (!fid || !role) return;
    let set = moduleUnionRoles.get(fid);
    if (!set) {
      set = new Set<string>();
      moduleUnionRoles.set(fid, set);
    }
    set.add(role);
  };

  for (const p of input.pages) {
    const pid = getStr(p, "id");
    const pname = getStr(p, "name");
    const fid = getStr(p, "source_file_id") || getStr(p, "file_id");
    const loc = { ...buildLocationFields(p), ...(pname ? { page: pname } : {}) };
    const { roles, hasWildcard } = parseEffectiveRoles(getStr(getAttrs(p), "roles"));
    const roleSet = new Set<string>();
    for (const r of roles) {
      if (looksLikeSentence(r)) {
        pushWarn(
          "role_token_looks_like_sentence",
          `页面“${pname || pid}”角色列包含疑似句子或过长描述“${r}”，建议精简为标准角色名`,
          loc,
          r,
        );
        continue;
      }
      roleSet.add(r);
      addModuleRole(fid, r);
    }
    if (pid) {
      pageById.set(pid, {
        name: pname,
        fileId: fid,
        inherited: hasInheritedFrom(p),
        hasWildcard,
        roles: roleSet,
      });
    }
  }

  for (const op of input.operations) {
    const opName = getStr(op, "name");
    const pid = getStr(op, "page_id");
    const pageMeta = pid ? pageById.get(pid) : undefined;
    const fid = getStr(op, "source_file_id") || getStr(op, "file_id") || pageMeta?.fileId || "";
    const pageLabel = pageMeta?.name || pid;
    const loc = { ...buildLocationFields(op), ...(pageLabel ? { page: pageLabel } : {}) };
    const { roles } = parseEffectiveRoles(getStr(getAttrs(op), "roles"));

    for (const r of roles) {
      if (looksLikeSentence(r)) {
        pushWarn(
          "role_token_looks_like_sentence",
          `操作“${opName || "未命名"}”（页面“${pageLabel || "未知"}”）适用角色包含疑似句子或过长描述“${r}”，建议精简为标准角色名`,
          loc,
          r,
        );
        continue;
      }
      addModuleRole(fid, r);
      if (!pageMeta || pageMeta.hasWildcard || pageMeta.roles.size === 0) continue;
      if (!pageMeta.roles.has(r)) {
        if (pageMeta.inherited) {
          pushWarn(
            "inherited_role_mismatch",
            `同构继承子页“${pageLabel}”的操作“${opName}”含未在子页角色列表中的角色“${r}”（疑为继承父页操作表未覆盖）`,
            loc,
            r,
          );
        } else {
          pushWarn(
            "operation_role_not_in_page",
            `页面“${pageLabel}”的操作“${opName}”适用角色“${r}”未出现在所属页面适用角色中`,
            loc,
            r,
          );
        }
      }
    }
  }

  for (const sm of input.state_machines) {
    const fid = getStr(sm, "source_file_id") || getStr(sm, "file_id");
    const entity = getStr(sm, "entity") || getStr(sm, "title");
    const smLoc = buildLocationFields(sm);
    const transitions = Array.isArray(sm["transitions"]) ? sm["transitions"] : [];
    const union = moduleUnionRoles.get(fid);

    for (const tr of transitions) {
      if (!isPlainRecord(tr)) continue;
      const opText = getStr(tr, "operator");
      if (!opText) continue;
      const trLine = typeof tr["line"] === "number" ? tr["line"] : smLoc["line"];
      const loc: Record<string, unknown> = {
        ...smLoc,
        ...(typeof trLine === "number" ? { line: trLine } : {}),
        ...(entity ? { state: entity } : {}),
      };
      const { roles } = parseEffectiveRoles(opText);
      for (const r of roles) {
        if (looksLikeSentence(r)) {
          pushWarn(
            "role_token_looks_like_sentence",
            `状态机“${entity || "未命名"}”执行角色包含疑似句子或过长描述“${r}”，建议精简为标准角色名`,
            loc,
            r,
          );
          continue;
        }
        if (union && union.size > 0 && !union.has(r)) {
          pushWarn(
            "state_machine_role_orphan",
            `状态机“${entity || "未命名"}”流转执行角色“${r}”在同模块页面与操作适用角色并集中均未出现`,
            loc,
            r,
          );
        }
      }
    }
  }

  return warnings;
}
