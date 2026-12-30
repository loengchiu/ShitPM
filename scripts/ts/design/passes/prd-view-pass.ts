/**
 * Design Index 下游 PRD/页面视图与角色投影 pass（迁自 scripts/python/design-index.py）。
 */

import { resolve } from "node:path";
import type { Result } from "../../ir/ir-v2.ts";
import {
  isFilePath,
  isPlainRecord,
  readJsonFile,
  resolveWithinRoot,
  sha256Text,
  splitRoles,
} from "../../lib/index.ts";
import { DESIGN_ROOT_POSIX, MANIFEST_RELATIVE_POSIX } from "../frontends/common.ts";
import { extractNonPageFields, moduleKey } from "../frontends/contract-parser.ts";
import { compileIndex } from "./compile-pass.ts";

const PRD_FIELD_ATTRIBUTE_LABELS: Readonly<Record<string, string>> = {
  meaning: "业务含义",
  type: "类型",
  source: "来源",
  calculation: "计算口径",
  display_condition: "展示条件",
  display_rule: "展示规则",
  input_edit: "输入与编辑规则",
  value_default: "取值与默认规则",
  interaction: "交互方式",
  validation_feedback: "校验与反馈",
};

const EMPTY_ROLE_MARKERS: ReadonlySet<string> = new Set([
  "", "无", "无状态机", "不适用", "—", "-", "待定", "暂无", "待补充", "按配置",
]);
const NON_HUMAN_ROLES: ReadonlySet<string> = new Set(["系统", "后台系统", "定时任务", "系统自动"]);
const WILDCARD_ROLES: ReadonlySet<string> = new Set([
  "全部适用角色", "所有管理员", "全部角色", "所有角色", "全部",
  "所有人员", "全部人员", "全部用户",
]);
const CONDITIONAL_ROLE_RE = /(具备|具有|拥有|仅限|授权范围内|有.+权限|负责.+的|可.+的|所属.+的|按动态|动态权限)/;

function pageAttr(page: Readonly<Record<string, unknown>>, key: string): string {
  const attrs = page["attributes"];
  if (!isPlainRecord(attrs)) {
    return "";
  }
  const v = attrs[key];
  return typeof v === "string" ? v.trim() : "";
}

function routeSlug(value: string): string {
  const pathPart = value.split(/[?#]/, 1)[0] ?? "";
  const tokens = pathPart.match(/[A-Za-z0-9]+/g) ?? [];
  return tokens.map((t) => t.toLowerCase()).join("-").replace(/^-+|-+$/g, "");
}

export interface PageProjection {
  readonly page_key: string;
  readonly route_path: string;
  readonly page_type: string;
  readonly terminal: string;
  readonly menu_hierarchy: readonly string[];
  readonly parent: string | null;
  readonly menu: boolean;
  readonly shell: "cockpit" | "sidebar";
  readonly entry_return: string;
  readonly core_object: string;
  readonly applicable_system_rules: readonly string[];
  readonly needs_semantic_fill: readonly string[];
}

export function resolvePageProjection(
  page: Readonly<Record<string, unknown>>,
  moduleId: string,
): PageProjection {
  const pageId = pageAttr(page, "page_id");
  const rawRoute = pageAttr(page, "route_path");
  const pageType = pageAttr(page, "page_type");
  const terminal = pageAttr(page, "terminal");
  const hierarchy = pageAttr(page, "menu_hierarchy");
  const needsSemanticFill: string[] = [];

  let pageKey: string;
  if (/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(pageId)) {
    pageKey = pageId.toLowerCase().replaceAll("_", "-");
  } else {
    if (pageId) {
      needsSemanticFill.push("page_id");
    }
    pageKey = routeSlug(rawRoute);
    if (!pageKey) {
      const seed = pageId || String(page["name"] ?? "");
      pageKey = `p-${sha256Text(`${moduleId}:${seed}`).slice(0, 8)}`;
      needsSemanticFill.push("page_key");
    }
  }

  let routePath: string;
  if (!rawRoute) {
    routePath = `/${pageKey}`;
  } else {
    routePath = `/${rawRoute.replace(/^\/+/, "")}`.replace(/\/+/g, "/");
    if (routePath.length > 1) {
      routePath = routePath.replace(/\/+$/, "");
    }
  }

  const parts = hierarchy.split(/\s*(?:→|\/|>)\s*/).map((p) => p.trim()).filter(Boolean);
  const parent = parts[0] ?? null;
  if (!hierarchy && !terminal) {
    needsSemanticFill.push("menu_hierarchy");
  }
  if (!pageType) {
    needsSemanticFill.push("page_type");
  }

  const shellSource = `${terminal} ${hierarchy}`;
  const shell: "cockpit" | "sidebar" =
    shellSource.includes("驾驶舱") || shellSource.includes("大屏") ? "cockpit" : "sidebar";
  const pageName = String(page["name"] ?? "");
  const internalPage = ["详情", "表单", "新建", "编辑"].some((w) => (pageType || pageName).includes(w));
  const rules = pageAttr(page, "applicable_system_rules")
    .split(/[、,，]/)
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    page_key: pageKey,
    route_path: routePath,
    page_type: pageType,
    terminal,
    menu_hierarchy: parts,
    parent,
    menu: !internalPage,
    shell,
    entry_return: pageAttr(page, "entry_return"),
    core_object: pageAttr(page, "core_object"),
    applicable_system_rules: rules,
    needs_semantic_fill: needsSemanticFill,
  };
}

export function prdFieldAttributes(raw: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (isPlainRecord(raw)) {
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === "string" && v.trim()) {
        result[k] = v.trim();
      }
    }
  }
  for (const [key, label] of Object.entries(PRD_FIELD_ATTRIBUTE_LABELS)) {
    const val = result[key];
    if (val && !(label in result)) {
      result[label] = val;
    }
  }
  return result;
}

export function splitPrdRolesRaw(raw: unknown): string[] {
  if (typeof raw !== "string") {
    return [];
  }
  return splitRoles(raw, { stripParenthetical: true })
    .map((r) => r.replace(/[。]+$/, "").trim())
    .filter(Boolean);
}

export function classifyPrdRole(role: string): "empty" | "system" | "wildcard" | "conditional" | "standard" {
  const text = role.trim().replace(/[。]+$/, "").trim();
  if (EMPTY_ROLE_MARKERS.has(text)) {
    return "empty";
  }
  if (NON_HUMAN_ROLES.has(text)) {
    return "system";
  }
  if (WILDCARD_ROLES.has(text)) {
    return "wildcard";
  }
  if (CONDITIONAL_ROLE_RE.test(text) || text.length > 20) {
    return "conditional";
  }
  return "standard";
}

export function splitHumanApplicableRoles(raw: unknown): string[] {
  return splitPrdRolesRaw(raw).filter((r) => {
    const c = classifyPrdRole(r);
    return c === "standard" || c === "wildcard" || c === "conditional";
  });
}

export function splitStandardHumanRoles(raw: unknown): string[] {
  return splitPrdRolesRaw(raw).filter((r) => classifyPrdRole(r) === "standard");
}

export interface PrdPermissionFact {
  readonly role: string;
  readonly scope: string;
  readonly page: string;
  readonly actions: readonly string[];
  readonly source_file_id: string;
}

/** 按 `(source_file_id, page_name, role)` 聚合权限事实（避免跨模块同名页面权限混串）。 */
export function buildPrdPermissions(index: Readonly<Record<string, unknown>>): PrdPermissionFact[] {
  const pages = Array.isArray(index["pages"]) ? index["pages"].filter(isPlainRecord) : [];
  const operations = Array.isArray(index["operations"]) ? index["operations"].filter(isPlainRecord) : [];
  const pagesById = new Map<string, Record<string, unknown>>();
  for (const p of pages) {
    if (typeof p["id"] === "string") {
      pagesById.set(p["id"], p);
    }
  }
  const actionsMap = new Map<string, { role: string; page: string; sourceFileId: string; actions: string[] }>();
  const add = (page: Record<string, unknown>, rawRoles: unknown, action?: string): void => {
    const pageName = String(page["name"] ?? "").trim();
    if (!pageName) {
      return;
    }
    const sourceFileId = String(page["source_file_id"] ?? "");
    for (const role of splitPrdRolesRaw(rawRoles)) {
      const key = `${sourceFileId}\u0000${pageName}\u0000${role}`;
      let rec = actionsMap.get(key);
      if (!rec) {
        rec = { role, page: pageName, sourceFileId, actions: [] };
        actionsMap.set(key, rec);
      }
      if (action && !rec.actions.includes(action)) {
        rec.actions.push(action);
      }
    }
  };
  for (const page of pages) {
    add(page, isPlainRecord(page["attributes"]) ? page["attributes"]["roles"] : undefined);
  }
  for (const op of operations) {
    const page = pagesById.get(String(op["page_id"] ?? ""));
    if (page) {
      add(
        page,
        isPlainRecord(op["attributes"]) ? op["attributes"]["roles"] : undefined,
        String(op["name"] ?? ""),
      );
    }
  }
  return [...actionsMap.values()].map((r) => ({
    role: r.role,
    scope: r.page,
    page: r.page,
    actions: r.actions,
    source_file_id: r.sourceFileId,
  }));
}

export function loadDesignEntitiesForPrd(
  projectRoot: string,
): Result<Record<string, unknown>, "manifest_error" | "compile_error"> {
  const root = resolve(projectRoot);
  const manifestCheck = resolveWithinRoot(root, MANIFEST_RELATIVE_POSIX);
  if (!manifestCheck.ok || !isFilePath(manifestCheck.data.absolute)) {
    return { ok: false, code: "manifest_error", message: `设计集清单不可读: ${MANIFEST_RELATIVE_POSIX}` };
  }
  const manifestRes = readJsonFile(manifestCheck.data.absolute);
  if (!manifestRes.ok || !isPlainRecord(manifestRes.data) || !Array.isArray(manifestRes.data["files"])) {
    return { ok: false, code: "manifest_error", message: `设计集清单缺少 files 数组: ${MANIFEST_RELATIVE_POSIX}` };
  }
  const files = manifestRes.data["files"].filter(isPlainRecord);
  const compiledRes = compileIndex(root);
  if (!compiledRes.ok) {
    return { ok: false, code: "compile_error", message: compiledRes.message };
  }
  const index = compiledRes.data;
  const moduleBySource = new Map<string, string>();
  for (const entry of files) {
    if (entry["type"] === "module") {
      moduleBySource.set(String(entry["id"] ?? ""), moduleKey(entry) ?? "");
    }
  }
  const rawPages = Array.isArray(index["pages"]) ? index["pages"].filter(isPlainRecord) : [];
  const pageById = new Map<string, Record<string, unknown>>();
  const pages = rawPages.map((page) => {
    const id = String(page["id"] ?? "");
    pageById.set(id, page);
    const name = String(page["name"] ?? "").trim();
    const sourceId = String(page["source_file_id"] ?? "");
    return { ...page, name, title: name, module: moduleBySource.get(sourceId) ?? "", source_file_id: sourceId };
  });

  const rawFields = Array.isArray(index["fields"]) ? index["fields"].filter(isPlainRecord) : [];
  const fields = rawFields.map((field) => {
    const name = String(field["name"] ?? "").trim();
    const owner = pageById.get(String(field["page_id"] ?? ""));
    return {
      ...field,
      name,
      title: name,
      page: owner ? String(owner["name"] ?? "") : "",
      source_file_id: String(field["source_file_id"] ?? ""),
      attributes: prdFieldAttributes(field["attributes"]),
    };
  });

  const rawMachines = Array.isArray(index["state_machines"]) ? index["state_machines"].filter(isPlainRecord) : [];
  const machineById = new Map<string, Record<string, unknown>>();
  for (const m of rawMachines) {
    machineById.set(String(m["id"] ?? ""), m);
  }
  const rawStates = Array.isArray(index["states"]) ? index["states"].filter(isPlainRecord) : [];
  const states = rawStates.map((st) => {
    const name = String(st["name"] ?? "").trim();
    const machine = machineById.get(String(st["machine_id"] ?? ""));
    return { ...st, name, title: name, legacy_state_table: Boolean(machine?.["legacy_state_table"]) };
  });

  const modules = files
    .filter((e) => e["type"] === "module")
    .map((e) => {
      const name = moduleKey(e);
      if (!name) {
        return null;
      }
      const rel = String(e["path"] ?? "");
      return { id: String(e["id"] ?? ""), name, path: rel ? `${DESIGN_ROOT_POSIX}/${rel}` : "" };
    })
    .filter((x): x is { id: string; name: string; path: string } => x !== null);

  return {
    ok: true,
    data: {
      modules,
      pages,
      fields,
      non_page_fields: extractNonPageFields(root, files, fields),
      permissions: buildPrdPermissions(index),
      states,
    },
  };
}

export function getPageFactView(
  projectRoot: string,
  moduleName: string,
  pageKeyOrName: string,
): Result<Record<string, unknown>, "manifest_error" | "not_found" | "compile_error"> {
  const root = resolve(projectRoot);
  const manifestCheck = resolveWithinRoot(root, MANIFEST_RELATIVE_POSIX);
  if (!manifestCheck.ok || !isFilePath(manifestCheck.data.absolute)) {
    return { ok: false, code: "manifest_error", message: `设计集清单不可读: ${MANIFEST_RELATIVE_POSIX}` };
  }
  const manifestRes = readJsonFile(manifestCheck.data.absolute);
  if (!manifestRes.ok || !isPlainRecord(manifestRes.data) || !Array.isArray(manifestRes.data["files"])) {
    return { ok: false, code: "manifest_error", message: `设计集清单缺少 files 数组: ${MANIFEST_RELATIVE_POSIX}` };
  }
  const modEntries = manifestRes.data["files"].filter((e): e is Record<string, unknown> => isPlainRecord(e) && e["type"] === "module");
  const modKey = moduleName.replace(/\s+/g, "").toLowerCase();
  const matchedMod = modEntries.find(
    (e) =>
      String(e["id"] ?? "").toLowerCase() === modKey ||
      (moduleKey(e) ?? "").replace(/\s+/g, "").toLowerCase() === modKey,
  );
  if (!matchedMod) {
    return { ok: false, code: "not_found", message: `设计集清单中没有模块: ${moduleName}` };
  }
  const compiledRes = compileIndex(root);
  if (!compiledRes.ok) {
    return { ok: false, code: "compile_error", message: compiledRes.message };
  }
  const index = compiledRes.data;
  const modSource = String(matchedMod["id"] ?? "");
  const modPages = (Array.isArray(index["pages"]) ? index["pages"] : []).filter(
    (p): p is Record<string, unknown> => isPlainRecord(p) && String(p["source_file_id"] ?? "") === modSource,
  );
  const wanted = pageKeyOrName.replace(/\s+/g, "").toLowerCase();
  const wantedNoSuffix = wanted.endsWith("页") ? wanted.slice(0, -1) : wanted;
  const page = modPages.find((cand) => {
    const name = String(cand["name"] ?? "").trim();
    const norm = name.replace(/\s+/g, "").toLowerCase();
    const normNoSuffix = norm.endsWith("页") ? norm.slice(0, -1) : norm;
    const proj = resolvePageProjection(cand, modSource);
    const keys = [
      String(cand["id"] ?? "").toLowerCase(),
      norm,
      normNoSuffix,
      proj.page_key.toLowerCase(),
      proj.route_path.toLowerCase(),
    ];
    return keys.includes(wanted) || keys.includes(wantedNoSuffix);
  });
  if (!page) {
    return { ok: false, code: "not_found", message: `模块“${moduleName}”中没有页面: ${pageKeyOrName}` };
  }
  const pageName = String(page["name"] ?? "");
  const pageId = page["id"];
  const fields = (Array.isArray(index["fields"]) ? index["fields"] : [])
    .filter((f): f is Record<string, unknown> => isPlainRecord(f) && f["page_id"] === pageId)
    .map((f) => ({
      ...f,
      name: String(f["name"] ?? ""),
      title: String(f["name"] ?? ""),
      page: pageName,
      attributes: prdFieldAttributes(f["attributes"]),
    }));
  const operations = (Array.isArray(index["operations"]) ? index["operations"] : []).filter(
    (o): o is Record<string, unknown> => isPlainRecord(o) && o["page_id"] === pageId,
  );
  const permissions = buildPrdPermissions(index).filter(
    (p) => p.source_file_id === modSource && p.page === pageName,
  );
  const stateNames = new Set<string>();
  for (const key of ["states", "state_names"]) {
    const raw = pageAttr(page, key);
    for (const tok of raw.split(/[、,，/／]/)) {
      const n = tok.trim();
      if (n && !["无", "无状态机", "—", "-"].includes(n)) {
        stateNames.add(n);
      }
    }
  }
  const states = (Array.isArray(index["states"]) ? index["states"] : [])
    .filter(
      (s): s is Record<string, unknown> =>
        isPlainRecord(s) && s["source_file_id"] === modSource && stateNames.has(String(s["name"] ?? "")),
    )
    .map((s) => ({ ...s, name: String(s["name"] ?? ""), title: String(s["name"] ?? "") }));

  return {
    ok: true,
    data: {
      module: moduleKey(matchedMod) ?? moduleName,
      page: { ...page, name: pageName, title: pageName },
      fields,
      operations,
      permissions,
      states,
    },
  };
}
