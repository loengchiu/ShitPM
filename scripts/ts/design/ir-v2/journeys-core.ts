/**
 * Design IR v2 通用 6 列用户旅程表抽取与模块隔离引用校验核心（迁自 ir_v2_extract.py）。
 *
 * 闭环体检第 2 批缺陷：
 * 1. 按模块 `file_id` 隔离页面、操作与模块级角色池（防止 6 列旅程跨模块混池假绿）；
 * 2. 复用 `lib/roles.ts` 括号感知切分角色。
 */

import type { IrError, IrJourney, IrJourneyRef, IrWarning } from "../../ir/ir-v2.ts";
import { isPlainRecord } from "../../lib/index.ts";
import { parseTables, splitRoles } from "../../lib/index.ts";

export const JOURNEY_HEADERS = [
  "触发时点",
  "角色",
  "要达成的目的",
  "动手前先看什么",
  "关键输入与动作",
  "达成去向/中断退路",
] as const;

const JOURNEY_REF_RE = /《([^《》·]+)(?:·([^《》·]+))?》/g;
const TAGGED_JOURNEY_REF_RE = /^(外部|规划)\s*[:：]\s*(.+)$/;

export interface JourneyExternalSystemRef {
  readonly id: string;
  readonly name: string;
  readonly status: string;
}

export interface JourneyValidationInput {
  readonly journeys?: readonly IrJourney[];
  readonly pages?: readonly Readonly<Record<string, unknown>>[];
  readonly operations?: readonly Readonly<Record<string, unknown>>[];
  readonly state_machines?: readonly Readonly<Record<string, unknown>>[];
  /** 来自设计集清单 `type === "module"` 的全部模块文件 ID（防止仅含状态机的模块泄漏角色至全局池）。 */
  readonly module_file_ids?: readonly string[];
  readonly externalSystems?: readonly JourneyExternalSystemRef[];
  readonly plannedModuleIds?: ReadonlySet<string>;
  readonly plannedModuleNames?: ReadonlyMap<string, string>;
}

/** 仅抽取精确 6 列中文表头的通用用户旅程表。 */
export function extractJourneys(
  content: string,
  fileId: string,
  filePath: string,
  moduleName: string | null = null,
): IrJourney[] {
  const journeys: IrJourney[] = [];
  for (const table of parseTables(content)) {
    if (table.headers.length !== JOURNEY_HEADERS.length) {
      continue;
    }
    const headersMatch = JOURNEY_HEADERS.every((h, idx) => (table.headers[idx] ?? "").trim() === h);
    if (!headersMatch) {
      continue;
    }
    for (let idx = 0; idx < table.rows.length; idx += 1) {
      const rawRow = table.rows[idx] ?? [];
      const trigger = (rawRow[0] ?? "").trim();
      const roleRaw = (rawRow[1] ?? "").trim();
      const goal = (rawRow[2] ?? "").trim();
      const beforeView = (rawRow[3] ?? "").trim();
      const inputAction = (rawRow[4] ?? "").trim();
      const outcomeFallback = (rawRow[5] ?? "").trim();
      if (!trigger && !roleRaw && !goal && !beforeView && !inputAction && !outcomeFallback) {
        continue;
      }
      const refs: IrJourneyRef[] = [];
      const seenRefs = new Set<string>();
      for (const colText of [beforeView, inputAction, outcomeFallback]) {
        const re = new RegExp(JOURNEY_REF_RE.source, "g");
        let match: RegExpExecArray | null;
        while ((match = re.exec(colText)) !== null) {
          const pageRef = (match[1] ?? "").trim();
          const opRef = match[2] ? match[2].trim() : null;
          const key = `${pageRef}\u0000${opRef ?? ""}`;
          if (pageRef && !seenRefs.has(key)) {
            seenRefs.add(key);
            refs.push({ page: pageRef, operation: opRef });
          }
        }
      }
      journeys.push({
        trigger,
        role_raw: roleRaw,
        roles: splitRoles(roleRaw, { stripParenthetical: true }),
        goal,
        before_view: beforeView,
        input_action: inputAction,
        outcome_fallback: outcomeFallback,
        refs,
        file_id: fileId,
        path: filePath,
        module: moduleName,
        line: table.lineOffset + 2 + idx,
      });
    }
  }
  return journeys;
}

function getString(rec: Readonly<Record<string, unknown>>, key: string): string {
  const val = rec[key];
  return typeof val === "string" ? val : "";
}

function getRecord(rec: Readonly<Record<string, unknown>>, key: string): Readonly<Record<string, unknown>> {
  const val = rec[key];
  return isPlainRecord(val) ? val : {};
}

function addToSetMap(map: Map<string, Set<string>>, scope: string, value: string): void {
  if (!value) {
    return;
  }
  let set = map.get(scope);
  if (!set) {
    set = new Set<string>();
    map.set(scope, set);
  }
  set.add(value);
}

/**
 * 执行按模块隔离的 `journey_broken_ref` (red -> errors) 与 `journey_orphan_page` (risk -> warnings)。
 *
 * 每个模块旅程的页面、操作与模块级角色只匹配本模块 `file_id` 的声明池（仅 `system`/`contract`
 * 等非模块级状态机声明的角色可作为全局公共角色基线）。
 */
export function validateJourneys(merged: JourneyValidationInput): {
  errors: IrError[];
  warnings: IrWarning[];
} {
  const journeys = merged.journeys ?? [];
  if (journeys.length === 0) {
    return { errors: [], warnings: [] };
  }

  const pageById = new Map<string, Readonly<Record<string, unknown>>>();
  const pagesByFile = new Map<string, Set<string>>();
  const rolesByFile = new Map<string, Set<string>>();
  const opsByFile = new Map<string, Set<string>>();
  const moduleFileIds = new Set<string>(
    (merged.module_file_ids ?? []).filter((id) => typeof id === "string" && id.length > 0),
  );
  for (const j of journeys) {
    if (j.file_id) {
      moduleFileIds.add(j.file_id);
    }
  }

  for (const p of merged.pages ?? []) {
    const pname = getString(p, "name").trim();
    const pid = getString(p, "id");
    const fid = getString(p, "source_file_id") || getString(p, "file_id");
    if (fid) {
      moduleFileIds.add(fid);
    }
    if (pid) {
      pageById.set(pid, p);
    }
    if (pname) {
      addToSetMap(pagesByFile, fid, pname);
    }
    const attrs = getRecord(p, "attributes");
    for (const r of splitRoles(getString(attrs, "roles"), { stripParenthetical: true })) {
      addToSetMap(rolesByFile, fid, r);
    }
  }

  for (const op of merged.operations ?? []) {
    const oname = getString(op, "name").trim();
    const page = pageById.get(getString(op, "page_id"));
    const pname = page ? getString(page, "name").trim() : "";
    const fid =
      getString(op, "source_file_id") ||
      getString(op, "file_id") ||
      (page ? getString(page, "source_file_id") || getString(page, "file_id") : "");
    if (fid) {
      moduleFileIds.add(fid);
    }
    if (pname && oname) {
      addToSetMap(opsByFile, fid, `${pname}\u0000${oname}`);
    }
    const attrs = getRecord(op, "attributes");
    for (const r of splitRoles(getString(attrs, "roles"), { stripParenthetical: true })) {
      addToSetMap(rolesByFile, fid, r);
    }
  }

  const sharedRoles = new Set<string>();
  for (const sm of merged.state_machines ?? []) {
    const fid = getString(sm, "source_file_id") || getString(sm, "file_id");
    const transitions = sm["transitions"];
    if (!Array.isArray(transitions)) {
      continue;
    }
    for (const tr of transitions) {
      if (!isPlainRecord(tr)) {
        continue;
      }
      const opText = getString(tr, "operator");
      for (const r of splitRoles(opText, { stripParenthetical: true })) {
        if (fid && moduleFileIds.has(fid)) {
          addToSetMap(rolesByFile, fid, r);
        } else {
          sharedRoles.add(r);
        }
      }
    }
  }

  const errors: IrError[] = [];
  const warnings: IrWarning[] = [];
  const referencedPagesByFile = new Map<string, Set<string>>();
  const journeyFileIds = new Set<string>();
  const extByKey = new Map<string, JourneyExternalSystemRef>();
  for (const ext of merged.externalSystems ?? []) {
    extByKey.set(ext.id, ext);
    if (ext.name.trim()) {
      extByKey.set(ext.name.trim(), ext);
    }
  }
  const plannedIds = merged.plannedModuleIds ?? new Set<string>();
  const plannedNames = new Set<string>(merged.plannedModuleNames ? merged.plannedModuleNames.values() : []);

  for (const j of journeys) {
    const fid = j.file_id;
    if (fid) {
      journeyFileIds.add(fid);
    }
    const localPages = pagesByFile.get(fid) ?? new Set<string>();
    const localOps = opsByFile.get(fid) ?? new Set<string>();
    const localRoles = rolesByFile.get(fid) ?? new Set<string>();

    for (const role of j.roles) {
      if (!localRoles.has(role) && !sharedRoles.has(role)) {
        errors.push({
          code: "journey_broken_ref",
          severity: "red",
          message: `旅程表第 ${j.line} 行引用了未在当前模块页面/操作/状态机中声明的角色“${role}”`,
          file_id: fid || null,
          line: j.line,
          ref_type: "role",
          ref: role,
        });
      }
    }
    for (const ref of j.refs) {
      const pageRef = ref.page;
      const opRef = ref.operation;
      const tagged = TAGGED_JOURNEY_REF_RE.exec(pageRef);
      if (tagged && tagged[1] && tagged[2]) {
        const kind = tagged[1];
        const target = tagged[2].trim();
        if (kind === "外部" && extByKey.has(target)) {
          warnings.push({
            code: "journey_external_or_planned_ref",
            severity: "risk",
            message: `旅程表第 ${j.line} 行引用已登记外部系统《${pageRef}》，按跨边界引用降级追踪`,
            ...(fid ? { file_id: fid } : {}),
            line: j.line,
          });
          continue;
        }
        if (kind === "规划" && (plannedIds.has(target) || plannedNames.has(target))) {
          warnings.push({
            code: "journey_external_or_planned_ref",
            severity: "risk",
            message: `旅程表第 ${j.line} 行引用已登记规划模块《${pageRef}》，待该模块转正后恢复强校验`,
            ...(fid ? { file_id: fid } : {}),
            line: j.line,
          });
          continue;
        }
      }
      if (pageRef) {
        addToSetMap(referencedPagesByFile, fid, pageRef);
      }
      if (!localPages.has(pageRef)) {
        errors.push({
          code: "journey_broken_ref",
          severity: "red",
          message: `旅程表第 ${j.line} 行引用了当前模块不存在的页面《${pageRef}》`,
          file_id: fid || null,
          line: j.line,
          ref_type: "page",
          ref: pageRef,
        });
      } else if (opRef && !localOps.has(`${pageRef}\u0000${opRef}`)) {
        errors.push({
          code: "journey_broken_ref",
          severity: "red",
          message: `旅程表第 ${j.line} 行引用了页面《${pageRef}》下不存在的操作《${pageRef}·${opRef}》`,
          file_id: fid || null,
          line: j.line,
          ref_type: "operation",
          ref: `${pageRef}·${opRef}`,
        });
      }
    }
  }

  for (const p of merged.pages ?? []) {
    const fid = getString(p, "source_file_id") || getString(p, "file_id");
    if (!journeyFileIds.has(fid)) {
      continue;
    }
    const pname = getString(p, "name").trim();
    const refsForFile = referencedPagesByFile.get(fid);
    if (pname && (!refsForFile || !refsForFile.has(pname))) {
      const line = typeof p["line"] === "number" ? p["line"] : undefined;
      warnings.push({
        code: "journey_orphan_page",
        severity: "risk",
        message: `页面“${pname}”未被本模块 6 列用户旅程表任何行引用（请确认是否遗漏旅程落点或属于独立配置页）`,
        file_id: fid,
        page: pname,
        ...(line !== undefined ? { line } : {}),
      });
    }
  }

  return { errors, warnings };
}
