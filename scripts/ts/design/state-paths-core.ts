/**
 * 纯函数状态机路径穷举与职责分离检查核心（迁自 scripts/python/ir_state_paths.py）。
 *
 * 一次性闭环体检第 2 批缺陷：
 * 1. 复用 `lib/roles.ts` 括号感知切分，修复 `部门主管（审批人/主管）` 被误拆出虚假角色导致的自审漏报；
 * 2. 阻断「职责分离豁免」通过祖先标题泄漏（仅绑定声明所在直属叶子标题，移除 `__any__` 与祖先传播）。
 */

import { computeFenceFlags, splitLines, splitRoles, stripHeadingNumber } from "../lib/index.ts";
import { findCycleInScc, findPathToTarget, tarjanScc } from "./state-paths-graph.ts";

export interface StatePathState {
  readonly name: string;
  readonly lifecycle?: string;
  readonly initial?: boolean;
  readonly terminal?: boolean;
  readonly is_terminal?: boolean;
}

export interface StatePathTransition {
  readonly action?: string;
  readonly from_states?: readonly string[];
  readonly to_states?: readonly string[];
  readonly operator?: string;
  readonly condition?: string;
  readonly failure?: string;
  readonly line?: number;
}

export interface StatePathMachineInput {
  readonly entity?: string;
  readonly title?: string;
  readonly legacy_state_table?: boolean;
  readonly source_file_id?: string;
  readonly file_id?: string;
  readonly line?: number;
  readonly states?: readonly StatePathState[];
  readonly transitions?: readonly StatePathTransition[];
}

export interface StatePathFinding {
  readonly severity: "red" | "risk";
  readonly code: "state_deadlock_scc" | "state_unterminated_cycle" | "state_self_approval_risk";
  readonly object: string;
  readonly path: readonly string[];
  readonly roles: readonly string[];
  readonly message: string;
  readonly line?: number;
  readonly file_id?: string;
}

const SUBMIT_ACTION_KEYWORDS = [
  "提交", "发起", "申请", "报送", "上报", "送审", "提报", "申领", "申报",
] as const;

const APPROVE_ACTION_KEYWORDS = [
  "审批", "审核", "复核", "终审", "批准", "核准", "初审", "复审", "审定",
] as const;

const EXEMPTION_LINE_RE = /^(?:[-*]\s*)?职责分离豁免[：:]\s*(\S.+)$/;
const EXEMPTION_CELL_RE = /\[职责分离豁免[：:]\s*(\S[^\]]*)\]/;
const HEADING_RE = /^(#{1,6})\s+(.+)$/;

function isSubmitAction(action: string): boolean {
  return SUBMIT_ACTION_KEYWORDS.some((kw) => action.includes(kw));
}

function isApproveAction(action: string): boolean {
  return APPROVE_ACTION_KEYWORDS.some((kw) => action.includes(kw));
}

function normalizeExemptionKey(raw: string): string {
  return stripHeadingNumber(raw).replace(/^(?:状态机|生命周期|状态流转)[：:]\s*/, "").trim();
}

/**
 * 从 Markdown 正文中仅按直属章节抽取「职责分离豁免：<非空原因>」声明。
 * 绝不向祖先标题传播，也不写入 `__any__` 通配键，杜绝跨状态机豁免泄漏。
 */
export function extractSeparationExemptions(content: string): Record<string, string> {
  const exemptions: Record<string, string> = {};
  if (!content) {
    return exemptions;
  }
  const lines = splitLines(content);
  const fences = computeFenceFlags(lines);
  let currentHeading = "";
  for (let i = 0; i < lines.length; i += 1) {
    if (fences[i]) {
      continue;
    }
    const trimmed = (lines[i] ?? "").trim();
    const hm = HEADING_RE.exec(trimmed);
    if (hm && hm[2]) {
      currentHeading = hm[2].trim();
      continue;
    }
    const em = EXEMPTION_LINE_RE.exec(trimmed);
    if (em && em[1]) {
      const reason = em[1].trim();
      if (reason && currentHeading) {
        exemptions[currentHeading] = reason;
        const normalized = normalizeExemptionKey(currentHeading);
        if (normalized && normalized !== currentHeading) {
          exemptions[normalized] = reason;
        }
      }
    }
  }
  return exemptions;
}

function findSectionExemption(
  exemptions: Readonly<Record<string, string>> | undefined,
  obj: string,
  title: string,
): string | undefined {
  if (!exemptions) {
    return undefined;
  }
  for (const key of [obj, title, normalizeExemptionKey(title), normalizeExemptionKey(obj)]) {
    if (key && Object.prototype.hasOwnProperty.call(exemptions, key)) {
      return exemptions[key];
    }
  }
  return undefined;
}

/** 对单个状态机执行路径穷举与同角色自审检查。 */
export function analyzeStateMachinePaths(
  sm: StatePathMachineInput,
  options: {
    readonly sectionExemptions?: Readonly<Record<string, string>>;
    readonly fileId?: string;
  } = {},
): StatePathFinding[] {
  if (sm.legacy_state_table === true) {
    return [];
  }
  const states = sm.states ?? [];
  const transitions = sm.transitions ?? [];
  if (states.length === 0 || transitions.length === 0) {
    return [];
  }

  const obj = sm.entity || sm.title || "未命名对象";
  const title = sm.title || obj;
  const line = sm.line;
  const fileId = options.fileId;

  const stateNames: string[] = [];
  const stateSet = new Set<string>();
  const lifecycles = new Set<string>();
  const initialStates: string[] = [];
  const terminalStates = new Set<string>();

  for (const st of states) {
    if (!st.name || stateSet.has(st.name)) {
      continue;
    }
    stateNames.push(st.name);
    stateSet.add(st.name);
    if (st.lifecycle) {
      lifecycles.add(st.lifecycle);
    }
    if (st.initial) {
      initialStates.push(st.name);
    }
    if (st.terminal || st.is_terminal) {
      terminalStates.add(st.name);
    }
  }

  const lifecycle = lifecycles.size === 1 ? ([...lifecycles][0] ?? "") : "";
  const findings: StatePathFinding[] = [];

  if (lifecycle === "单向") {
    const adj = new Map<string, string[]>();
    const revAdj = new Map<string, string[]>();
    for (const name of stateNames) {
      adj.set(name, []);
      revAdj.set(name, []);
    }
    for (const tr of transitions) {
      for (const src of tr.from_states ?? []) {
        if (!stateSet.has(src)) {
          continue;
        }
        const outList = adj.get(src);
        for (const dst of tr.to_states ?? []) {
          if (!stateSet.has(dst)) {
            continue;
          }
          if (outList && !outList.includes(dst)) {
            outList.push(dst);
          }
          const inList = revAdj.get(dst);
          if (inList && !inList.includes(src)) {
            inList.push(src);
          }
        }
      }
    }

    const canReachTerminal = new Set<string>(terminalStates);
    const rq: string[] = [...terminalStates];
    let head = 0;
    while (head < rq.length) {
      const cur = rq[head++];
      if (cur === undefined) {
        break;
      }
      for (const prev of revAdj.get(cur) ?? []) {
        if (!canReachTerminal.has(prev)) {
          canReachTerminal.add(prev);
          rq.push(prev);
        }
      }
    }

    for (const comp of tarjanScc(stateNames, adj)) {
      const compSet = new Set(comp);
      let touchesTerminal = false;
      for (const name of comp) {
        if (terminalStates.has(name)) {
          touchesTerminal = true;
          break;
        }
      }
      if (touchesTerminal) {
        continue;
      }
      const first = comp[0];
      const isCycle =
        comp.length >= 2 || (comp.length === 1 && first !== undefined && (adj.get(first) ?? []).includes(first));
      if (!isCycle) {
        continue;
      }
      let reachesTerm = false;
      for (const name of comp) {
        if (canReachTerminal.has(name)) {
          reachesTerm = true;
          break;
        }
      }
      if (reachesTerm) {
        continue;
      }

      const hasOutsideEdge = comp.some((u) => (adj.get(u) ?? []).some((dst) => !compSet.has(dst)));
      const cyclePath = findCycleInScc(comp, adj);
      const prefix = initialStates.length > 0 ? findPathToTarget(initialStates, compSet, adj) : [];
      const fullPath =
        prefix.length > 0 && prefix[prefix.length - 1] === cyclePath[0]
          ? [...prefix.slice(0, -1), ...cyclePath]
          : cyclePath;
      const pathStr = fullPath.join(" → ");

      if (!hasOutsideEdge && terminalStates.size > 0) {
        findings.push({
          severity: "red",
          code: "state_deadlock_scc",
          object: obj,
          path: fullPath,
          roles: [],
          message: `单向对象“${obj}”存在卡死环（${pathStr}）：进入后没有任何离开该环通往终态的合法出口`,
          ...(line !== undefined ? { line } : {}),
          ...(fileId ? { file_id: fileId } : {}),
        });
      } else {
        findings.push({
          severity: "red",
          code: "state_unterminated_cycle",
          object: obj,
          path: fullPath,
          roles: [],
          message: `单向对象“${obj}”存在无终态出口的回退环（${pathStr}）：环内及后续路径均无法到达终态`,
          ...(line !== undefined ? { line } : {}),
          ...(fileId ? { file_id: fileId } : {}),
        });
      }
    }
  }

  if (lifecycle !== "仅枚举") {
    const allBusinessRoles = new Set<string>();
    const transRolesList: Array<{ tr: StatePathTransition; roles: string[] }> = [];
    for (const tr of transitions) {
      const roles = splitRoles(tr.operator ?? "", {
        stripParenthetical: true,
        excludeNonHuman: true,
      });
      for (const r of roles) {
        allBusinessRoles.add(r);
      }
      transRolesList.push({ tr, roles });
    }

    if (allBusinessRoles.size > 1) {
      const exemptReason = findSectionExemption(options.sectionExemptions, obj, title);
      if (!exemptReason) {
        const reportedPairs = new Set<string>();
        for (const sub of transRolesList) {
          const subAction = sub.tr.action ?? "";
          if (!isSubmitAction(subAction) || sub.roles.length !== 1) {
            continue;
          }
          const subRole = sub.roles[0];
          const subTo = new Set(sub.tr.to_states ?? []);
          if (!subRole || subTo.size === 0) {
            continue;
          }
          for (const app of transRolesList) {
            if (app.tr === sub.tr) {
              continue;
            }
            const appAction = app.tr.action ?? "";
            if (!isApproveAction(appAction) || app.roles.length !== 1 || app.roles[0] !== subRole) {
              continue;
            }
            const bridge = (app.tr.from_states ?? []).filter((s) => subTo.has(s)).sort();
            if (bridge.length === 0) {
              continue;
            }
            const condText = `${app.tr.condition ?? ""} ${app.tr.failure ?? ""}`;
            if (EXEMPTION_CELL_RE.test(condText)) {
              continue;
            }
            const pairKey = `${subAction}\u0000${appAction}\u0000${subRole}`;
            if (reportedPairs.has(pairKey)) {
              continue;
            }
            reportedPairs.add(pairKey);

            const srcHint = sub.tr.from_states?.[0] ?? "初始";
            const midState = bridge[0] ?? "";
            const dstHint = app.tr.to_states?.[0] ?? "目标";
            const findingLine = app.tr.line ?? line;
            findings.push({
              severity: "risk",
              code: "state_self_approval_risk",
              object: obj,
              path: [srcHint, midState, dstHint],
              roles: [subRole],
              message:
                `对象“${obj}”存在同角色自审风险：提交动作“${subAction}”与紧随其后的审批动作“${appAction}”` +
                `均仅由角色“${subRole}”执行（路径：${srcHint} → ${midState} → ${dstHint}）；` +
                "若业务允许请显式声明“职责分离豁免：<原因>”",
              ...(findingLine !== undefined ? { line: findingLine } : {}),
              ...(fileId ? { file_id: fileId } : {}),
            });
          }
        }
      }
    }
  }

  return findings;
}

/** 批量分析多个状态机。 */
export function analyzeAllStateMachines(
  stateMachines: readonly StatePathMachineInput[],
  exemptionsByFile?: Readonly<Record<string, Readonly<Record<string, string>>>>,
): StatePathFinding[] {
  const results: StatePathFinding[] = [];
  for (const sm of stateMachines) {
    const fid = sm.source_file_id || sm.file_id;
    const secEx = fid
      ? exemptionsByFile?.[fid]
      : exemptionsByFile?.[""];
    results.push(...analyzeStateMachinePaths(sm, { sectionExemptions: secEx, fileId: fid }));
  }
  return results;
}
