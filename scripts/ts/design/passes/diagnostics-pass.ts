/**
 * Design Index CLI 层提取诊断与状态机非阻断结构诊断（迁自 design-index.py）。
 */

import {
  DESIGN_ROOT_REL_POSIX,
  isFilePath,
  isPlainRecord,
  readJsonFile,
  readUtf8Safe,
  resolveWithinRoot,
  splitRoles,
} from "../../lib/index.ts";
import { MANIFEST_RELATIVE_POSIX, headerHas, iterMarkdownTables } from "../frontends/common.ts";
import { moduleFieldEvidence, moduleKey } from "../frontends/contract-parser.ts";

function transitionRoles(raw: string): Set<string> {
  return new Set(splitRoles(raw, { stripParenthetical: false }));
}

export function stateMachineDiagnostics(data: Readonly<Record<string, unknown>>): Record<string, unknown>[] {
  const diagnostics: Record<string, unknown>[] = [];
  const machines = Array.isArray(data["state_machines"]) ? data["state_machines"] : [];

  for (const rawMachine of machines) {
    if (!isPlainRecord(rawMachine) || rawMachine["legacy_state_table"]) {
      continue;
    }
    const obj = String(rawMachine["entity"] ?? "");
    const sourceFileId = rawMachine["source_file_id"];
    const transitions = (Array.isArray(rawMachine["transitions"]) ? rawMachine["transitions"] : []).filter(isPlainRecord);
    const states = (Array.isArray(rawMachine["states"]) ? rawMachine["states"] : []).filter(isPlainRecord);
    const stateNames = new Set(states.map((s) => String(s["name"] ?? "")));
    const terminalNames = new Set(
      states.filter((s) => Boolean(s["is_terminal"]) || Boolean(s["terminal"])).map((s) => String(s["name"] ?? "")),
    );

    const forwardEdges = new Map<string, Set<string>>();
    for (const tr of transitions) {
      const froms = Array.isArray(tr["from_states"]) ? tr["from_states"].map(String) : [];
      const tos = Array.isArray(tr["to_states"]) ? tr["to_states"].map(String) : [];
      for (const f of froms) {
        let set = forwardEdges.get(f);
        if (!set) {
          set = new Set();
          forwardEdges.set(f, set);
        }
        for (const t of tos) {
          set.add(t);
        }
      }
    }

    const groups = new Map<string, { fromKey: string[]; toKey: string[]; items: Record<string, unknown>[] }>();
    for (const tr of transitions) {
      const froms = Array.isArray(tr["from_states"]) ? tr["from_states"].map(String) : [];
      const tos = Array.isArray(tr["to_states"]) ? tr["to_states"].map(String) : [];
      if (froms.length === 0 || tos.length === 0) {
        continue;
      }
      const fromKey = [...froms].sort();
      const toKey = [...tos].sort();
      const gk = `${fromKey.join("\u0000")}\u0001${toKey.join("\u0000")}`;
      let grp = groups.get(gk);
      if (!grp) {
        grp = { fromKey, toKey, items: [] };
        groups.set(gk, grp);
      }
      grp.items.push(tr);
    }

    for (const { fromKey, toKey, items } of groups.values()) {
      for (let i = 0; i < items.length; i += 1) {
        const first = items[i];
        if (!first) {
          continue;
        }
        const r1 = transitionRoles(String(first["operator"] ?? ""));
        for (let j = i + 1; j < items.length; j += 1) {
          const second = items[j];
          if (!second) {
            continue;
          }
          const r2 = transitionRoles(String(second["operator"] ?? ""));
          const overlap = [...r1].filter((r) => r2.has(r)).sort();
          if (overlap.length === 0) {
            continue;
          }
          const hasHuman = overlap.some((r) => r !== "系统");
          diagnostics.push({
            code: "state_dup_transition",
            severity: hasHuman ? "warning" : "info",
            message: `对象“${obj}”存在同前置、同目标的重复迁移：“${fromKey.join("、")}”→“${toKey.join("、")}”，执行角色交集：${overlap.join("、")}`,
            object: obj,
            state: `${fromKey.join("、")}→${toKey.join("、")}`,
            line: second["line"],
            source_file_id: sourceFileId,
            actions: [first["action"], second["action"]],
            roles: overlap,
          });
        }
      }
    }

    for (const tr of transitions) {
      const fromStates = Array.isArray(tr["from_states"]) ? tr["from_states"].map(String) : [];
      if (fromStates.length === 0) {
        continue;
      }
      const fromSet = new Set(fromStates);
      const failureStates = Array.isArray(tr["failure_states"]) ? [...new Set(tr["failure_states"].map(String))] : [];
      for (const fs of failureStates) {
        if (!stateNames.has(fs) || terminalNames.has(fs) || fromSet.has(fs)) {
          continue;
        }
        const reachable = new Set<string>([fs]);
        const stack = [fs];
        while (stack.length > 0) {
          const cur = stack.pop();
          if (cur === undefined) {
            break;
          }
          for (const nxt of forwardEdges.get(cur) ?? []) {
            if (!reachable.has(nxt)) {
              reachable.add(nxt);
              stack.push(nxt);
            }
          }
        }
        const returnsToFrom = fromStates.some((st) => reachable.has(st));
        if (returnsToFrom) {
          continue;
        }
        diagnostics.push({
          code: "reverse_edge_no_forward_path",
          severity: "warning",
          message: `对象“${obj}”的失败或逆向状态“${fs}”无法沿正向流转回到前置状态“${fromStates.join("、")}”，回退后没有正向出路`,
          object: obj,
          state: fs,
          line: tr["line"],
          source_file_id: sourceFileId,
          action: tr["action"],
        });
      }
    }
  }

  diagnostics.sort((a, b) => {
    const sfA = String(a["source_file_id"] ?? "");
    const sfB = String(b["source_file_id"] ?? "");
    if (sfA !== sfB) return sfA < sfB ? -1 : 1;
    const oA = String(a["object"] ?? "");
    const oB = String(b["object"] ?? "");
    if (oA !== oB) return oA < oB ? -1 : 1;
    const lA = Number(a["line"] ?? 0);
    const lB = Number(b["line"] ?? 0);
    if (lA !== lB) return lA - lB;
    const cA = String(a["code"] ?? "");
    const cB = String(b["code"] ?? "");
    return cA < cB ? -1 : cA > cB ? 1 : 0;
  });
  return diagnostics;
}

export function extractionDiagnostics(
  projectRoot: string,
  data: Readonly<Record<string, unknown>>,
): Record<string, unknown>[] {
  const diagnostics: Record<string, unknown>[] = [];
  const manifestCheck = resolveWithinRoot(projectRoot, MANIFEST_RELATIVE_POSIX);
  if (!manifestCheck.ok || !isFilePath(manifestCheck.data.absolute)) {
    return diagnostics;
  }
  const manifestRes = readJsonFile(manifestCheck.data.absolute);
  if (!manifestRes.ok || !isPlainRecord(manifestRes.data) || !Array.isArray(manifestRes.data["files"])) {
    return diagnostics;
  }
  const typed = manifestRes.data["files"].filter(
    (e): e is Record<string, unknown> =>
      isPlainRecord(e) && (e["type"] === "module" || e["type"] === "system" || e["type"] === "contract"),
  );
  const summary = isPlainRecord(data["summary"]) ? data["summary"] : {};
  const entityTotal =
    Number(summary["pages"] ?? 0) +
    Number(summary["blocks"] ?? 0) +
    Number(summary["fields"] ?? 0) +
    Number(summary["operations"] ?? 0);
  if (typed.length > 0 && entityTotal === 0) {
    diagnostics.push({
      code: "no_entities_extracted",
      message: `清单含 ${typed.length} 个非 map 正式文件，但未提取到任何页面/区块/字段/操作实体；请确认这些文件是否符合当前 Design 模板结构`,
    });
  }

  const machines = Array.isArray(data["state_machines"]) ? data["state_machines"] : [];
  const legacyMachines = machines.filter((m): m is Record<string, unknown> => isPlainRecord(m) && Boolean(m["legacy_state_table"]));
  if (legacyMachines.length > 0) {
    diagnostics.push({
      code: "legacy_state_table",
      message: `检测到 ${legacyMachines.length} 个旧六列状态机，已兼容解析；建议升级到 8 列状态清单 + 7 列流转表`,
      entities: legacyMachines.map((m) => String(m["entity"] ?? "")),
    });
  }

  const contractEntries = typed.filter((e) => e["type"] === "contract");
  let contractHasFieldList = false;
  for (const entry of contractEntries) {
    const rel = entry["path"];
    if (typeof rel !== "string") {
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
    const tables = iterMarkdownTables(readRes.data);
    const pairTables = tables.filter((t) => headerHas(t.headers, "上游模块") && headerHas(t.headers, "下游模块"));
    if (pairTables.length > 0 && !pairTables.some((t) => headerHas(t.headers, "传递字段清单"))) {
      diagnostics.push({
        code: "legacy_contract_table",
        message: `契约“${rel}”仍是旧表头，缺少「传递字段清单」列，已跳过跨模块字段校验`,
        contract_file: rel,
      });
    }
    if (tables.some((t) => headerHas(t.headers, "传递字段清单"))) {
      contractHasFieldList = true;
    }
  }

  const moduleEntries = typed.filter((e) => e["type"] === "module");
  if (moduleEntries.length > 0 && contractHasFieldList) {
    for (const entry of moduleEntries) {
      const rel = entry["path"];
      const key = moduleKey(entry);
      if (typeof rel !== "string" || !key) {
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
      const { status } = moduleFieldEvidence(readRes.data, new Set());
      if (status === "compact_unparsed") {
        diagnostics.push({
          code: "contract_field_unverifiable",
          message: `模块“${rel}”的字段证据是非空紧凑描述，但无法解析出字段名；本轮跳过该模块的跨模块传递字段比对`,
          module: key,
          file: rel,
        });
      }
    }
  }

  return [...diagnostics, ...stateMachineDiagnostics(data)];
}
