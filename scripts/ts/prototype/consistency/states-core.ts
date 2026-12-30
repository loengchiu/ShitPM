/**
 * `prototype-consistency-check` 状态机对象映射、英文键/动作名核对与动作合法性校验核心。
 */

import { isPlainRecord, toPosixPath } from "../../lib/index.ts";
import { GENERIC_ACTION_LABELS, makeConflictItem, type ConsistencyConflictItem } from "./types-core.ts";

export interface ExpectedDesignSets {
  readonly page: Set<string>;
  readonly state: Set<string>;
  readonly operation: Set<string>;
}

export function extractExpectedSets(index: Readonly<Record<string, unknown>>): ExpectedDesignSets {
  const page = new Set<string>();
  const state = new Set<string>();
  const operation = new Set<string>();
  for (const item of Array.isArray(index["pages"]) ? index["pages"].filter(isPlainRecord) : []) {
    const n = String(item["name"] ?? "").trim();
    if (n) page.add(n);
  }
  for (const item of Array.isArray(index["states"]) ? index["states"].filter(isPlainRecord) : []) {
    const n = String(item["name"] ?? "").trim();
    if (n) state.add(n);
  }
  for (const item of Array.isArray(index["operations"]) ? index["operations"].filter(isPlainRecord) : []) {
    const n = String(item["name"] ?? "").trim();
    if (n) operation.add(n);
  }
  for (const machine of Array.isArray(index["state_machines"]) ? index["state_machines"].filter(isPlainRecord) : []) {
    for (const s of Array.isArray(machine["states"]) ? machine["states"].filter(isPlainRecord) : []) {
      const n = String(s["name"] ?? "").trim();
      if (n) state.add(n);
    }
    for (const tr of Array.isArray(machine["transitions"]) ? machine["transitions"].filter(isPlainRecord) : []) {
      const trigger = String(tr["trigger"] ?? "").trim();
      if (trigger && !["—", "-", "无"].includes(trigger)) operation.add(trigger);
    }
  }
  return { page, state, operation };
}

export function manifestModuleMap(manifest: Readonly<Record<string, unknown>>): Map<string, string> {
  const mapping = new Map<string, string>();
  const files = Array.isArray(manifest["files"]) ? manifest["files"].filter(isPlainRecord) : [];
  for (const entry of files) {
    const fid = entry["id"];
    const mod = entry["module"];
    if (typeof fid === "string" && typeof mod === "string" && mod.trim()) mapping.set(fid, mod.trim());
  }
  return mapping;
}

function machineModule(machine: Readonly<Record<string, unknown>>, moduleMap: ReadonlyMap<string, string>): string | null {
  const mapped = moduleMap.get(String(machine["source_file_id"] ?? ""));
  if (mapped) return mapped;
  const parts = toPosixPath(String(machine["source_path"] ?? "")).split("/");
  const idx = parts.indexOf("模块设计");
  if (idx !== -1 && idx + 1 < parts.length) return parts[idx + 1] ?? null;
  return null;
}

export function buildStateMachineObjects(
  index: Readonly<Record<string, unknown>>,
  moduleMap: ReadonlyMap<string, string>,
): { readonly objects: Map<string, Record<string, unknown>[]>; readonly hasCurrent: boolean } {
  const objects = new Map<string, Record<string, unknown>[]>();
  let hasCurrent = false;
  const machines = Array.isArray(index["state_machines"]) ? index["state_machines"].filter(isPlainRecord) : [];
  for (const machine of machines) {
    const entity = String(machine["entity"] ?? "").trim();
    if (!entity) continue;
    const mod = machineModule(machine, moduleMap);
    const record: Record<string, unknown> = { ...machine, module: mod };
    let bucket = objects.get(entity);
    if (!bucket) { bucket = []; objects.set(entity, bucket); }
    const existing = bucket.find((item) => item["module"] === mod);
    if (!existing) {
      bucket.push(record);
    } else {
      const exStates = Array.isArray(existing["states"]) ? existing["states"] : [];
      const newStates = Array.isArray(record["states"]) ? record["states"] : [];
      const exTrans = Array.isArray(existing["transitions"]) ? existing["transitions"] : [];
      const newTrans = Array.isArray(record["transitions"]) ? record["transitions"] : [];
      existing["states"] = [...exStates, ...newStates];
      existing["transitions"] = [...exTrans, ...newTrans];
      existing["legacy_state_table"] = Boolean(existing["legacy_state_table"]) && Boolean(record["legacy_state_table"]);
    }
    if (!machine["legacy_state_table"]) hasCurrent = true;
  }
  return { objects, hasCurrent };
}

export function matchWorkflowObject(
  flowKey: string,
  flowDef: Readonly<Record<string, unknown>>,
  objects: ReadonlyMap<string, readonly Record<string, unknown>[]>,
  hasCurrent: boolean,
  workflowRel: string,
): { readonly matched: Record<string, unknown>[]; readonly conflicts: ConsistencyConflictItem[] } {
  const conflicts: ConsistencyConflictItem[] = [];
  const labelText = typeof flowDef["label"] === "string" ? flowDef["label"].trim() : "";
  const moduleText = typeof flowDef["module"] === "string" ? flowDef["module"].trim() : "";
  if (!labelText) {
    if (hasCurrent) {
      conflicts.push(
        makeConflictItem("workflow_object_unmapped", `workflow.js 流程“${flowKey}”缺少 label，无法映射 Design 所属对象`, {
          entity_type: "state_machine", name: flowKey, source: workflowRel, extra: { flow: flowKey, label: null },
        }),
      );
    }
    return { matched: [], conflicts };
  }
  let candidates = [...(objects.get(labelText) ?? [])];
  if (moduleText) candidates = candidates.filter((item) => item["module"] === moduleText);
  if (candidates.length === 0) {
    if (!hasCurrent) return { matched: [], conflicts };
    conflicts.push(
      makeConflictItem("workflow_object_unmapped", `workflow.js 流程“${flowKey}”的 label“${labelText}”找不到对应 Design 对象`, {
        entity_type: "state_machine", name: labelText, source: workflowRel, extra: { flow: flowKey, label: labelText, module: moduleText || null },
      }),
    );
    return { matched: [], conflicts };
  }
  const modules = new Set(candidates.map((item) => item["module"]));
  if (candidates.length > 1 && (!moduleText || modules.size > 1)) {
    conflicts.push(
      makeConflictItem("workflow_object_ambiguous", `workflow.js 流程“${flowKey}”的 label“${labelText}”匹配多个 Design 对象，需用 module 消歧`, {
        entity_type: "state_machine",
        name: labelText,
        source: workflowRel,
        extra: { flow: flowKey, label: labelText, candidates: candidates.map((item) => String(item["module"] ?? "")).sort() },
      }),
    );
    return { matched: [], conflicts };
  }
  return { matched: candidates, conflicts };
}

export function checkVerbatimStateKeys(
  flowKey: string,
  flowDef: Readonly<Record<string, unknown>>,
  machine: Readonly<Record<string, unknown>>,
  workflowRel: string,
): ConsistencyConflictItem[] {
  const conflicts: ConsistencyConflictItem[] = [];
  const statesMap = isPlainRecord(flowDef["states"]) ? flowDef["states"] : {};
  const expectedKeys = new Set<string>();
  for (const s of Array.isArray(machine["states"]) ? machine["states"].filter(isPlainRecord) : []) {
    const k = String(s["key"] ?? "").trim();
    if (k) expectedKeys.add(k);
  }
  const actualKeys = new Set(Object.keys(statesMap));
  for (const k of [...expectedKeys].sort()) {
    if (!actualKeys.has(k)) {
      conflicts.push(
        makeConflictItem("state_key_mismatch", `workflow.js 流程“${flowKey}”缺少 Design 英文键“${k}”`, {
          entity_type: "state", name: k, source: workflowRel, extra: { flow: flowKey, state_key: k, expected_key: k },
        }),
      );
    }
  }
  for (const k of [...actualKeys].sort()) {
    if (!expectedKeys.has(k)) {
      conflicts.push(
        makeConflictItem("state_key_mismatch", `workflow.js 流程“${flowKey}”的状态键“${k}”不是 Design 英文键`, {
          entity_type: "state", name: k, source: workflowRel, extra: { flow: flowKey, state_key: k, expected_key: null },
        }),
      );
    }
  }
  return conflicts;
}

export function checkVerbatimActionLabels(
  flowKey: string,
  flowDef: Readonly<Record<string, unknown>>,
  machine: Readonly<Record<string, unknown>>,
  workflowRel: string,
): ConsistencyConflictItem[] {
  const conflicts: ConsistencyConflictItem[] = [];
  const expectedLabels = new Set<string>();
  for (const tr of Array.isArray(machine["transitions"]) ? machine["transitions"].filter(isPlainRecord) : []) {
    const trig = String(tr["trigger"] ?? "").trim();
    if (trig) expectedLabels.add(trig);
  }
  const actions = Array.isArray(flowDef["actions"]) ? flowDef["actions"] : [];
  for (const rawAction of actions) {
    if (!isPlainRecord(rawAction) || !("next" in rawAction)) continue;
    const labelText = typeof rawAction["label"] === "string" ? rawAction["label"].trim() : "";
    const opText = typeof rawAction["operation"] === "string" ? rawAction["operation"].trim() : "";
    if (GENERIC_ACTION_LABELS.has(labelText) || GENERIC_ACTION_LABELS.has(opText)) continue;
    if (expectedLabels.has(labelText)) continue;
    conflicts.push(
      makeConflictItem("action_label_mismatch", `workflow.js 动作“${labelText || String(rawAction["key"] ?? "")}”与 Design 流转动作名不一致`, {
        entity_type: "operation",
        name: labelText || String(rawAction["key"] ?? ""),
        source: workflowRel,
        extra: { flow: flowKey, action_key: rawAction["key"] ?? null, label: labelText, expected_label: [...expectedLabels].sort() },
      }),
    );
  }
  return conflicts;
}

function actionFromStates(action: Readonly<Record<string, unknown>>): Set<string> {
  const out = new Set<string>();
  if (!Array.isArray(action["from"])) return out;
  for (const item of action["from"]) if (typeof item === "string" && item.trim()) out.add(item.trim());
  return out;
}

function actionHasNext(action: Readonly<Record<string, unknown>>): boolean {
  const nextVal = action["next"];
  if (typeof nextVal === "string") return Boolean(nextVal.trim());
  if (Array.isArray(nextVal)) return nextVal.some((item) => typeof item === "string" && item.trim().length > 0);
  return false;
}

function actionRolesValid(action: Readonly<Record<string, unknown>>): boolean {
  const roles = action["roles"];
  return Array.isArray(roles) && roles.length > 0 && roles.every((item) => typeof item === "string" && item.trim().length > 0);
}

export function checkFlowActionInvalid(
  flowKey: string,
  actions: readonly unknown[],
  workflowRel: string,
): ConsistencyConflictItem[] {
  const conflicts: ConsistencyConflictItem[] = [];
  const seenKeys = new Map<string, number>();
  const seenLabels: Array<readonly [string, Set<string>]> = [];
  for (let i = 0; i < actions.length; i += 1) {
    const action = actions[i];
    if (!isPlainRecord(action)) continue;
    const reasons: string[] = [];
    const rawKey = action["key"];
    const keyText = typeof rawKey === "string" ? rawKey.trim() : "";
    if (keyText) {
      const prevIdx = seenKeys.get(keyText);
      if (prevIdx !== undefined) reasons.push(`key“${keyText}”与第 ${prevIdx + 1} 个动作重复`);
      else seenKeys.set(keyText, i);
    }
    const labelText = typeof action["label"] === "string" ? action["label"].trim() : "";
    const fromStates = actionFromStates(action);
    if (labelText) {
      for (const [seenLabel, seenFrom] of seenLabels) {
        if (seenLabel !== labelText) continue;
        const overlaps = [...fromStates].some((s) => seenFrom.has(s));
        if (fromStates.size === 0 || seenFrom.size === 0 || overlaps) {
          reasons.push(`label“${labelText}”与前置状态相同或缺失的动作重复`);
          break;
        }
      }
      seenLabels.push([labelText, fromStates]);
    }
    if (actionHasNext(action) && !actionRolesValid(action)) {
      reasons.push("带 next 的动作 roles 必须是非空数组，且每项为非空角色名");
    }
    if (reasons.length === 0) continue;
    conflicts.push(
      makeConflictItem("flow_action_invalid", `workflow.js 流程“${flowKey}”动作“${labelText || keyText || String(i + 1)}”结构非法`, {
        entity_type: "operation",
        name: labelText || keyText || String(i + 1),
        source: workflowRel,
        extra: {
          flow: flowKey,
          action_key: typeof rawKey === "string" ? rawKey : null,
          label: labelText,
          action_index: i,
          reasons,
        },
      }),
    );
  }
  return conflicts;
}
