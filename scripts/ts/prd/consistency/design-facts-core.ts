/**
 * prd-consistency-check Design 事实加载与模块过滤核心（进程内直调 design/index.ts）。
 */

import { basename, extname, join } from "node:path";
import {
  DESIGN_ROOT_POSIX,
  closureIds,
  compileIndex,
  loadDesignEntitiesForPrd,
} from "../../design/index.ts";
import {
  isFilePath,
  isPlainRecord,
  loadDesignManifest,
  parseHeadings,
  parseTables,
  readUtf8Safe,
} from "../../lib/index.ts";
import { designPermissionsFromIndex } from "./compare-perms-core.ts";
import { extractPrdStateEnumValues, extractPrdStates } from "./extract-entities-core.ts";
import {
  NON_CONCRETE_STATE_NAMES,
  cleanObjectName,
  moduleMatchKey,
  parseEnumValues,
  splitStateTokens,
  type DesignPermFact,
} from "./types-core.ts";

export interface LoadedDesignFacts {
  readonly is_indexed: true;
  readonly source: "design-index-live";
  readonly pages: readonly Record<string, unknown>[];
  readonly blocks: readonly Record<string, unknown>[];
  readonly fields: readonly Record<string, unknown>[];
  readonly operations: readonly Record<string, unknown>[];
  readonly states: readonly { readonly title: string; readonly id: string }[];
  readonly deliverable_states: readonly string[];
  readonly global_state_names: ReadonlySet<string>;
  readonly state_enum_values: ReadonlySet<string>;
  readonly permissions: {
    readonly page: readonly DesignPermFact[];
    readonly operation_only: readonly DesignPermFact[];
  };
  readonly non_page_fields: readonly Record<string, unknown>[];
  readonly expected_page_names: readonly string[];
  readonly raw_index: Record<string, unknown>;
}

export function readDesignSetText(projectRoot: string): string | null {
  const manifestRes = loadDesignManifest(projectRoot);
  if (!manifestRes.ok) return null;
  const parts: string[] = [];
  for (const entry of manifestRes.data.files) {
    const filePath = join(projectRoot, DESIGN_ROOT_POSIX, entry.path);
    if (!isFilePath(filePath)) continue;
    const readRes = readUtf8Safe(filePath);
    if (!readRes.ok) continue;
    parts.push(`\n<!-- 来源文件: ${entry.id} ${entry.path} -->\n`);
    parts.push(readRes.data);
  }
  return parts.join("\n");
}

export function designFieldObjects(
  projectRoot: string,
  designFields: readonly Record<string, unknown>[],
): Record<string, unknown>[] {
  const content = readDesignSetText(projectRoot);
  if (content === null) return [];
  const headings = parseHeadings(content);
  const tables = parseTables(content, headings);
  const lineToObj = new Map<number, string>();
  for (const t of tables) lineToObj.set(t.lineOffset, cleanObjectName(t.sectionTitle));
  return designFields.map((f) => ({
    ...f,
    object: lineToObj.get(typeof f["line"] === "number" ? f["line"] : -1) ?? "",
  }));
}

export function designEnumStateValuesFromIndex(
  index: Readonly<Record<string, unknown>>,
): Set<string> {
  const values = new Set<string>();
  const fields = Array.isArray(index["fields"]) ? index["fields"].filter(isPlainRecord) : [];
  for (const f of fields) {
    const name = typeof f["name"] === "string" ? f["name"] : "";
    if (!name.includes("状态")) continue;
    const attrs = isPlainRecord(f["attributes"]) ? f["attributes"] : {};
    for (const key of ["value_default", "value_constraint", "type"] as const) {
      const raw = attrs[key];
      if (typeof raw !== "string" || !raw) continue;
      for (const val of parseEnumValues(raw)) {
        if (val && !NON_CONCRETE_STATE_NAMES.has(val)) values.add(val);
      }
    }
  }
  return values;
}

export function designEnumStateValues(projectRoot: string): Set<string> {
  const content = readDesignSetText(projectRoot);
  if (content === null) return new Set();
  const headings = parseHeadings(content);
  const tables = parseTables(content, headings);
  return new Set(extractPrdStateEnumValues(tables));
}

export function designContextTitles(projectRoot: string): Set<string> {
  const content = readDesignSetText(projectRoot);
  if (content === null) return new Set();
  const titles = new Set<string>();
  for (const h of parseHeadings(content)) {
    const clean = cleanObjectName(h.title);
    if (clean) titles.add(clean);
  }
  return titles;
}

export function filterPrdEntitiesForModule(
  data: Readonly<Record<string, unknown>>,
  allowedIds: ReadonlySet<string>,
): Record<string, unknown> {
  const keepBySource = (items: unknown): Record<string, unknown>[] =>
    Array.isArray(items)
      ? items.filter((item): item is Record<string, unknown> => isPlainRecord(item) && allowedIds.has(String(item["source_file_id"] ?? "")))
      : [];
  const modules = Array.isArray(data["modules"])
    ? data["modules"].filter((item): item is Record<string, unknown> => isPlainRecord(item) && allowedIds.has(String(item["id"] ?? "")))
    : [];
  const perms = data["permissions"];
  let filteredPerms: unknown;
  if (isPlainRecord(perms)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(perms)) out[k] = keepBySource(v);
    filteredPerms = out;
  } else {
    filteredPerms = keepBySource(perms);
  }
  return {
    ...data,
    modules,
    pages: keepBySource(data["pages"]),
    fields: keepBySource(data["fields"]),
    non_page_fields: keepBySource(data["non_page_fields"]),
    permissions: filteredPerms,
    states: keepBySource(data["states"]),
  };
}

export function filterDesignIndexForModule(
  projectRoot: string,
  index: Readonly<Record<string, unknown>>,
  moduleName: string,
): { readonly index: Record<string, unknown>; readonly error: string | null } {
  const manifestRes = loadDesignManifest(projectRoot);
  if (!manifestRes.ok) {
    return { index: { ...index }, error: manifestRes.message };
  }
  const targetKey = moduleMatchKey(moduleName);
  const moduleIds = new Set<string>();
  for (const entry of manifestRes.data.files) {
    if (entry.type !== "module") continue;
    const entryName = entry.module || basename(entry.path, extname(entry.path));
    if (moduleMatchKey(entryName) === targetKey) moduleIds.add(entry.id);
  }
  if (moduleIds.size === 0) {
    return { index: { ...index }, error: `设计集清单中没有模块: ${moduleName}` };
  }
  const filtered: Record<string, unknown> = { ...index };
  for (const key of ["pages", "blocks", "fields", "operations", "states", "state_machines"] as const) {
    const list = Array.isArray(index[key]) ? index[key] : [];
    filtered[key] = list.filter(
      (item): item is Record<string, unknown> =>
        isPlainRecord(item) && moduleIds.has(String(item["source_file_id"] ?? "")),
    );
  }
  const oldSha = isPlainRecord(index["file_sha256"]) ? index["file_sha256"] : {};
  const newSha: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(oldSha)) {
    if (moduleIds.has(k)) newSha[k] = v;
  }
  filtered["file_sha256"] = newSha;
  const oldSummary = isPlainRecord(index["summary"]) ? index["summary"] : {};
  const arrLen = (v: unknown): number => (Array.isArray(v) ? v.length : 0);
  filtered["summary"] = {
    ...oldSummary,
    pages: arrLen(filtered["pages"]),
    blocks: arrLen(filtered["blocks"]),
    fields: arrLen(filtered["fields"]),
    operations: arrLen(filtered["operations"]),
    files: moduleIds.size,
  };
  return { index: filtered, error: null };
}

export function loadDesignEntitiesFromMd(
  projectRoot: string,
  moduleName?: string | null,
): { readonly data: Record<string, unknown> | null; readonly error: string | null } {
  const manifestRes = loadDesignManifest(projectRoot);
  if (!manifestRes.ok) return { data: null, error: manifestRes.message };
  if (manifestRes.data.files.length === 0) return { data: null, error: "设计集清单列出的正式 Design 文件为空" };
  let allowedIds: Set<string> | null = null;
  if (moduleName) {
    const moduleIds = manifestRes.data.files
      .filter((e) => e.module === moduleName)
      .map((e) => e.id);
    if (moduleIds.length === 0) return { data: null, error: `设计集清单中没有模块: ${moduleName}` };
    const closureRes = closureIds(manifestRes.data.raw, [...moduleIds].sort());
    if (!closureRes.ok) return { data: null, error: closureRes.message };
    allowedIds = new Set(closureRes.data.ordered);
  }
  const entRes = loadDesignEntitiesForPrd(projectRoot);
  if (!entRes.ok) return { data: null, error: `从 Design 文件解析实体失败: ${entRes.message}` };
  const data = allowedIds ? filterPrdEntitiesForModule(entRes.data, allowedIds) : entRes.data;
  return { data, error: null };
}

export function extractLegacyDesignStates(
  projectRoot: string,
  moduleName?: string | null,
): { readonly states: Record<string, unknown>[]; readonly source: string } {
  const { data } = loadDesignEntitiesFromMd(projectRoot, moduleName);
  let states =
    data && Array.isArray(data["states"]) ? data["states"].filter(isPlainRecord) : [];
  if (states.length > 0) return { states, source: "design-index-live" };
  const content = readDesignSetText(projectRoot);
  if (!content) return { states: [], source: "empty" };
  const headings = parseHeadings(content);
  const tables = parseTables(content, headings);
  const names = extractPrdStates(headings, tables);
  states = names.map((name) => ({ title: name, id: name }));
  return { states, source: states.length > 0 ? "legacy-prd-extractor" : "empty" };
}

export function loadIndexedDesignFacts(
  projectRoot: string,
  moduleName?: string | null,
): {
  readonly facts: LoadedDesignFacts | null;
  readonly moduleScopeError: string | null;
  readonly indexError: string | null;
} {
  const fullDataRes = loadDesignEntitiesForPrd(projectRoot);
  if (!fullDataRes.ok) {
    return { facts: null, moduleScopeError: null, indexError: fullDataRes.message };
  }
  const fullIndexRes = compileIndex(projectRoot);
  if (!fullIndexRes.ok) {
    return { facts: null, moduleScopeError: null, indexError: fullIndexRes.message };
  }
  const fullIndex = fullIndexRes.data;
  const idxErrors = Array.isArray(fullIndex["errors"]) ? fullIndex["errors"].filter(isPlainRecord) : [];
  const errorCodes = new Set(idxErrors.map((e) => String(e["code"] ?? "")));
  if (errorCodes.has("invalid_type")) {
    return {
      facts: null,
      moduleScopeError: null,
      indexError: "设计集清单存在非法 type，索引不可用：调用方须先修正清单",
    };
  }
  if (errorCodes.has("page_extraction_empty")) {
    return {
      facts: null,
      moduleScopeError: null,
      indexError:
        "Design 索引页面实体为空（page_extraction_empty）：已提取区块/字段/操作但没有页面，页面层对账会静默空转，调用方须先修正页面标题写法",
    };
  }

  let fullData = fullDataRes.data;
  const rawGlobalStates = Array.isArray(fullData["states"]) ? fullData["states"].filter(isPlainRecord) : [];
  const globalStateNames = new Set(
    rawGlobalStates
      .filter((s) => typeof s["name"] === "string" && s["source"] === "state_machine")
      .map((s) => String(s["name"])),
  );

  let index: Record<string, unknown> = fullIndex;
  if (moduleName) {
    const filtered = filterDesignIndexForModule(projectRoot, fullIndex, moduleName);
    if (filtered.error) {
      return { facts: null, moduleScopeError: filtered.error, indexError: null };
    }
    index = filtered.index;
    const shaMap = isPlainRecord(index["file_sha256"]) ? index["file_sha256"] : {};
    const allowedIds = new Set(Object.keys(shaMap));
    fullData = filterPrdEntitiesForModule(fullData, allowedIds);
  }

  const scopedStates = Array.isArray(fullData["states"]) ? fullData["states"].filter(isPlainRecord) : [];
  const states = scopedStates
    .filter((s) => typeof s["name"] === "string" && s["name"].length > 0)
    .map((s) => ({ title: String(s["name"]), id: String(s["id"] ?? s["name"]) }));
  const deliverableStates: string[] = [];
  const seenStates = new Set<string>();
  for (const st of states) {
    if (NON_CONCRETE_STATE_NAMES.has(st.title)) continue;
    for (const tok of splitStateTokens(st.title)) {
      if (tok && !seenStates.has(tok)) {
        seenStates.add(tok);
        deliverableStates.push(tok);
      }
    }
  }

  const pages = Array.isArray(fullData["pages"]) ? fullData["pages"].filter(isPlainRecord) : [];
  const blocks: Record<string, unknown>[] = [];
  const operations: Record<string, unknown>[] = [];
  for (const page of pages) {
    for (const block of Array.isArray(page["blocks"]) ? page["blocks"] : []) {
      if (!isPlainRecord(block)) continue;
      blocks.push(block);
      for (const op of Array.isArray(block["operations"]) ? block["operations"] : []) {
        if (isPlainRecord(op)) operations.push(op);
      }
    }
  }
  const fields = Array.isArray(fullData["fields"]) ? fullData["fields"].filter(isPlainRecord) : [];
  const nonPageFields = Array.isArray(fullData["non_page_fields"])
    ? fullData["non_page_fields"].filter(isPlainRecord)
    : [];

  return {
    facts: {
      is_indexed: true,
      source: "design-index-live",
      pages,
      blocks,
      fields,
      operations,
      states,
      deliverable_states: deliverableStates,
      global_state_names: globalStateNames,
      state_enum_values: designEnumStateValuesFromIndex(index),
      permissions: designPermissionsFromIndex(index),
      non_page_fields: nonPageFields,
      expected_page_names: pages
        .filter((p) => typeof p["name"] === "string" && p["name"].length > 0)
        .map((p) => String(p["name"])),
      raw_index: index,
    },
    moduleScopeError: null,
    indexError: null,
  };
}
