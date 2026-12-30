/**
 * Design Index 跨模块契约传递字段与非页面落点字段解析器（迁自 design-index.py）。
 */

import { basename, extname } from "node:path";
import { DESIGN_ROOT_REL_POSIX, isFilePath, readUtf8Safe, resolveWithinRoot, splitLines } from "../../lib/index.ts";
import {
  fuzzyFieldMatch,
  headerHas,
  indexHeadingScopeEnd,
  iterMarkdownTables,
  normalizeLabel,
  splitHeadingLines,
  tableCell,
  type RawHeading,
} from "./common.ts";

const FIELD_SECTION_TITLES: ReadonlySet<string> = new Set([
  "字段", "字段表", "字段清单", "字段规格", "字段说明", "字段定义", "字段与列", "字段和列",
]);
const FIELD_NAME_HEADERS = ["字段名", "字段名称", "字段", "名称"] as const;
const GENERIC_FIELD_CANDIDATES: ReadonlySet<string> = new Set(["字段", "字段名", "字段名称", "名称", "说明", "字段清单"]);

export function moduleKey(entry: Readonly<Record<string, unknown>>): string | null {
  const mod = entry["module"];
  if (typeof mod === "string" && mod.trim()) {
    return mod.trim();
  }
  const rel = entry["path"];
  if (typeof rel === "string" && rel.trim()) {
    return basename(rel, extname(rel));
  }
  return null;
}

function resolveContractModule(
  name: string,
  moduleEntries: readonly Readonly<Record<string, unknown>>[],
): string | null {
  for (const entry of moduleEntries) {
    if (typeof entry["module"] === "string" && entry["module"].trim() === name) {
      return moduleKey(entry);
    }
  }
  for (const entry of moduleEntries) {
    const rel = entry["path"];
    if (typeof rel === "string" && basename(rel, extname(rel)) === name) {
      return moduleKey(entry);
    }
  }
  return null;
}

function isFieldSectionTitle(title: string): boolean {
  const normalized = normalizeLabel(title);
  return FIELD_SECTION_TITLES.has(normalized) || normalized.endsWith("字段表") || normalized.endsWith("字段清单");
}

function looksLikeFieldName(value: string): boolean {
  const name = normalizeLabel(value).trim();
  if (!name || GENERIC_FIELD_CANDIDATES.has(name) || name.length > 40) {
    return false;
  }
  return !/^[-—:：|]+$/.test(name);
}

export function moduleFieldEvidence(
  content: string,
  structuredFields: ReadonlySet<string>,
): { status: "structured" | "compact_parsed" | "compact_unparsed" | "missing"; fields: Set<string> } {
  const lines = splitLines(content);
  const headings = splitHeadingLines(content);
  const fields = new Set<string>(structuredFields);
  let parsedCompact = false;
  let unparsedEvidence = false;
  let sawFieldSection = false;

  for (let i = 0; i < headings.length; i += 1) {
    const h = headings[i];
    if (!h || !isFieldSectionTitle(h.title)) {
      continue;
    }
    sawFieldSection = true;
    const start = h.line + 1;
    const end = indexHeadingScopeEnd(headings, i, lines.length);
    const sliceText = lines.slice(start - 1, end).join("\n");
    for (const table of iterMarkdownTables(sliceText)) {
      const nonemptyRows = table.rows.filter((r) => r.some((c) => c.trim()));
      if (nonemptyRows.length === 0) {
        continue;
      }
      const col = table.headers.findIndex((hdr) => FIELD_NAME_HEADERS.some((k) => hdr.includes(k)));
      const column = col >= 0 ? col : table.headers.length > 0 ? 0 : -1;
      if (column < 0 || column >= table.headers.length) {
        unparsedEvidence = true;
        continue;
      }
      for (const cells of nonemptyRows) {
        const rawCell = cells[column];
        if (rawCell === undefined) {
          unparsedEvidence = true;
          continue;
        }
        const name = normalizeLabel(rawCell);
        if (looksLikeFieldName(name)) {
          fields.add(name);
          parsedCompact = true;
        } else if (cells.some((c) => c.trim())) {
          unparsedEvidence = true;
        }
      }
    }

    for (let ln = start; ln <= end; ln += 1) {
      const line = (lines[ln - 1] ?? "").trim();
      if (!line || line.startsWith("|") || line.startsWith("<!--") || line.startsWith("#")) {
        continue;
      }
      const bullet = /^[-*+]\s+(.+)$/.exec(line);
      if (bullet && bullet[1]) {
        const item = bullet[1].trim();
        const kv = /^(?:\*\*)?([^：:|]{1,40}?)(?:\*\*)?\s*[:：]\s*(.+)$/.exec(item);
        if (kv && kv[1] && kv[2]) {
          const name = normalizeLabel(kv[1]);
          const value = kv[2].trim();
          if (looksLikeFieldName(name) && value) {
            fields.add(name);
            parsedCompact = true;
          } else if (GENERIC_FIELD_CANDIDATES.has(name)) {
            if (value.split(/[、,，/／]/).some(looksLikeFieldName)) {
              unparsedEvidence = true;
            }
          }
          continue;
        }
        if (item.split(/[、,，/／]/).some(looksLikeFieldName)) {
          unparsedEvidence = true;
        }
        continue;
      }
      if (line.split(/[、,，/／]/).some(looksLikeFieldName)) {
        unparsedEvidence = true;
      }
    }
  }

  if (structuredFields.size > 0) {
    return { status: "structured", fields };
  }
  if (parsedCompact) {
    return { status: "compact_parsed", fields };
  }
  if (sawFieldSection && unparsedEvidence) {
    return { status: "compact_unparsed", fields: new Set() };
  }
  return { status: "missing", fields: new Set() };
}

export interface ContractExternalSystem {
  readonly id: string;
  readonly name: string;
  readonly status: string;
}

export interface ContractValidationContext {
  readonly externalSystems?: readonly ContractExternalSystem[];
  readonly plannedModuleIds?: ReadonlySet<string>;
}

export function validateContractFields(
  projectRoot: string,
  merged: { fields: readonly Record<string, unknown>[]; errors: Record<string, unknown>[]; warnings: Record<string, unknown>[] },
  files: readonly Record<string, unknown>[],
  context: ContractValidationContext = {},
): void {
  const isPlannedEntry = (e: Readonly<Record<string, unknown>>): boolean =>
    e["status"] === "planned" || (typeof e["id"] === "string" && Boolean(context.plannedModuleIds?.has(e["id"])));
  const allModuleEntries = files.filter((e) => e["type"] === "module" && typeof e["path"] === "string");
  const activeModuleEntries = allModuleEntries.filter((e) => !isPlannedEntry(e));
  const plannedModuleEntries = allModuleEntries.filter((e) => isPlannedEntry(e));
  const externalSystems = context.externalSystems ?? [];
  if (allModuleEntries.length === 0 && externalSystems.length === 0) {
    return;
  }
  const moduleFields = new Map<string, Set<string>>();
  const moduleEvidence = new Map<string, { status: string; fields: Set<string> }>();
  const modulePaths = new Map<string, string>();
  const pathToKey = new Map<string, string>();

  for (const entry of activeModuleEntries) {
    const key = moduleKey(entry);
    if (key) {
      moduleFields.set(key, new Set());
      pathToKey.set(String(entry["path"]), key);
    }
  }
  for (const field of merged.fields) {
    const key = pathToKey.get(String(field["source_path"] ?? ""));
    const name = field["name"];
    if (key && typeof name === "string" && name.trim()) {
      moduleFields.get(key)?.add(name.trim());
    }
  }
  for (const entry of activeModuleEntries) {
    const key = moduleKey(entry);
    const rel = entry["path"];
    if (!key || typeof rel !== "string") {
      continue;
    }
    modulePaths.set(key, rel);
    const check = resolveWithinRoot(projectRoot, `${DESIGN_ROOT_REL_POSIX}/${rel}`);
    const content = check.ok && isFilePath(check.data.absolute)
      ? ((res) => (res.ok ? res.data : ""))(readUtf8Safe(check.data.absolute))
      : "";
    moduleEvidence.set(key, moduleFieldEvidence(content, moduleFields.get(key) ?? new Set()));
  }

  const resolveEndpoint = (
    name: string,
  ):
    | { kind: "active"; key: string }
    | { kind: "external"; ext: ContractExternalSystem }
    | { kind: "planned"; key: string }
    | { kind: "unknown" } => {
    if (!name) return { kind: "unknown" };
    const active = resolveContractModule(name, activeModuleEntries);
    if (active !== null) return { kind: "active", key: active };
    const ext = externalSystems.find((e) => e.id === name || e.name.trim() === name);
    if (ext) return { kind: "external", ext };
    const planned = resolveContractModule(name, plannedModuleEntries);
    if (planned !== null) return { kind: "planned", key: planned };
    return { kind: "unknown" };
  };

  const missingReported = new Set<string>();
  const requireModuleFields = (modKey: string): boolean => {
    const ev = moduleEvidence.get(modKey);
    if (ev && ev.status !== "missing") {
      return true;
    }
    if (!missingReported.has(modKey)) {
      missingReported.add(modKey);
      merged.errors.push({
        code: "module_fields_unparsed",
        message: `模块“${modulePaths.get(modKey) ?? modKey}”没有任何可解析的字段表、字段清单或字段段落；跨模块契约无法核对传递字段`,
        module: modKey,
        file: modulePaths.get(modKey),
      });
    }
    return false;
  };

  for (const entry of files) {
    if (entry["type"] !== "contract" || typeof entry["path"] !== "string") {
      continue;
    }
    const rel = entry["path"];
    const check = resolveWithinRoot(projectRoot, `${DESIGN_ROOT_REL_POSIX}/${rel}`);
    if (!check.ok || !isFilePath(check.data.absolute)) {
      continue;
    }
    const readRes = readUtf8Safe(check.data.absolute);
    if (!readRes.ok) {
      continue;
    }
    for (const table of iterMarkdownTables(readRes.data)) {
      if (!headerHas(table.headers, "上游模块") || !headerHas(table.headers, "下游模块") || !headerHas(table.headers, "传递字段清单")) {
        continue;
      }
      for (const row of table.rows) {
        const upstream = tableCell(table.headers, row, "上游模块");
        const downstream = tableCell(table.headers, row, "下游模块");
        const rawFields = tableCell(table.headers, row, "传递字段清单");
        const fieldNames = rawFields
          .split(/[、,，]/)
          .map((t) => t.trim())
          .filter((t) => t && !["—", "-", "无"].includes(t));
        if (fieldNames.length === 0) {
          continue;
        }
        const epUp = resolveEndpoint(upstream);
        const epDown = resolveEndpoint(downstream);
        if (epUp.kind === "unknown") {
          merged.errors.push({ code: "contract_module_unknown", message: `契约“${rel}”的上游模块“${upstream}”不在设计集清单的模块中`, contract_file: rel, module: upstream, side: "上游" });
        }
        if (epDown.kind === "unknown") {
          merged.errors.push({ code: "contract_module_unknown", message: `契约“${rel}”的下游模块“${downstream}”不在设计集清单的模块中`, contract_file: rel, module: downstream, side: "下游" });
        }
        const recordNonActive = (ep: typeof epUp, side: string, label: string): void => {
          if (ep.kind === "external" && ep.ext.status === "pending") {
            merged.warnings.push({
              code: "contract_external_system_unconfirmed",
              severity: "risk",
              message: `契约“${rel}”的${side}外部系统“${label}”尚未确认（status=pending），暂跳过字段存在性校验`,
              contract_file: rel,
              external_system_id: ep.ext.id,
              side,
            });
          } else if (ep.kind === "planned") {
            merged.warnings.push({
              code: "contract_planned_module_ref",
              severity: "risk",
              message: `契约“${rel}”的${side}规划模块“${label}”尚未落盘（status=planned），暂跳过字段存在性校验`,
              contract_file: rel,
              module: ep.key,
              side,
            });
          }
        };
        recordNonActive(epUp, "上游", upstream);
        recordNonActive(epDown, "下游", downstream);
        if (epUp.kind !== "active" || epDown.kind !== "active") {
          continue;
        }
        const resolvedUp = epUp.key;
        const resolvedDown = epDown.key;
        if (!requireModuleFields(resolvedUp) || !requireModuleFields(resolvedDown)) {
          continue;
        }
        const upEv = moduleEvidence.get(resolvedUp);
        const downEv = moduleEvidence.get(resolvedDown);
        for (const fieldName of fieldNames) {
          const missUp = Boolean(upEv && (upEv.status === "structured" || upEv.status === "compact_parsed") && !upEv.fields.has(fieldName));
          const missDown = Boolean(downEv && (downEv.status === "structured" || downEv.status === "compact_parsed") && !downEv.fields.has(fieldName));
          if (!missUp && !missDown) {
            continue;
          }
          const side = missUp && missDown ? "两侧" : missUp ? "上游" : "下游";
          merged.errors.push({
            code: "contract_field_missing",
            message: `契约“${rel}”的传递字段“${fieldName}”在${side}模块字段中不存在`,
            contract_file: rel,
            field: fieldName,
            missing_side: side,
          });
        }
      }
    }
  }
}

function tableSectionTitle(tableLine: number, headings: readonly RawHeading[]): string {
  let title = "";
  for (const h of headings) {
    if (h.line >= tableLine) {
      break;
    }
    title = h.title;
  }
  return title;
}

export function extractNonPageFields(
  projectRoot: string,
  files: readonly Record<string, unknown>[],
  fields: readonly Record<string, unknown>[],
): Record<string, unknown>[] {
  const titleToId: Record<string, string> = {};
  for (const f of fields) {
    const name = typeof f["name"] === "string" ? f["name"].trim() : "";
    if (name && typeof f["id"] === "string") {
      titleToId[name] = f["id"];
    }
  }
  const facts: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const entry of files) {
    const ftype = entry["type"];
    const rel = entry["path"];
    if ((ftype !== "module" && ftype !== "system" && ftype !== "contract") || typeof rel !== "string") {
      continue;
    }
    const check = resolveWithinRoot(projectRoot, `${DESIGN_ROOT_REL_POSIX}/${rel}`);
    if (!check.ok || !isFilePath(check.data.absolute)) {
      continue;
    }
    const readRes = readUtf8Safe(check.data.absolute);
    if (!readRes.ok) {
      continue;
    }
    const headings = splitHeadingLines(readRes.data);
    for (const table of iterMarkdownTables(readRes.data)) {
      const section = tableSectionTitle(table.line, headings);
      if (!section.includes("非页面落点字段")) {
        continue;
      }
      const fieldIdxRaw = table.headers.findIndex((h) => h.includes("字段"));
      const fieldIdx = fieldIdxRaw >= 0 ? fieldIdxRaw : 0;
      const reasonIdx = table.headers.findIndex((h) => h.includes("原因") || h.includes("说明"));
      for (const row of table.rows) {
        const rawField = row[fieldIdx];
        if (rawField === undefined) {
          continue;
        }
        const reason = reasonIdx >= 0 ? (row[reasonIdx] ?? "").trim() : "";
        const tokens = rawField
          .replaceAll("\n", "、")
          .split(/[、，,；;/｜|]+/)
          .map((t) => t.trim())
          .filter((t) => t && !["—", "-", "无", "无业务字段"].includes(t));
        for (const tok of tokens) {
          const fid = String(entry["id"] ?? "");
          const key = `${tok}\u0000${section}\u0000${fid}`;
          if (seen.has(key)) {
            continue;
          }
          seen.add(key);
          facts.push({
            name: tok,
            field_title: tok,
            section,
            reason,
            source_file_id: fid,
            design_field_id: fuzzyFieldMatch(tok, titleToId) ?? "",
          });
        }
      }
    }
  }
  return facts;
}
