/**
 * `prototype-scaffold` JS 模块与薄组装层源码渲染核心。
 */

import { createHash } from "node:crypto";
import type { PageProjection } from "../../design/index.ts";
import { isPlainRecord } from "../../lib/index.ts";
import {
  PROJECT_CANVAS,
  PROJECT_PRIMARY_BUTTON_COLOR,
  PROJECT_SHELL_MODE,
  jsLiteral,
  normalizeShell,
  splitScaffoldRoles,
  stateTone,
} from "./types-core.ts";

export function renderSpecModule(spec: Readonly<Record<string, unknown>>, meta: Readonly<Record<string, unknown>>): string {
  return `export const PAGE_META = ${jsLiteral(meta)};\n\nexport const PAGE_SPEC = ${jsLiteral(spec)};\n\nexport default { PAGE_META, PAGE_SPEC };\n`;
}

export function renderMetaModule(meta: Readonly<Record<string, unknown>>): string {
  return `export const PAGE_META = ${jsLiteral(meta)};\n\nexport default { PAGE_META };\n`;
}

export function buildRouteRecords(
  projections: ReadonlyMap<string, PageProjection>,
  moduleName: string,
  modulePages: readonly Record<string, unknown>[],
): Record<string, unknown>[] {
  const routes: Record<string, unknown>[] = [];
  let firstMenu = true;
  for (const page of modulePages) {
    const projection = projections.get(String(page["id"] ?? ""));
    if (!projection) continue;
    const shell = normalizeShell(projection.shell);
    const mode = shell === "cockpit" ? "cockpit" : "operate";
    const attrs = isPlainRecord(page["attributes"]) ? page["attributes"] : {};
    const roles = splitScaffoldRoles(attrs["roles"]);
    routes.push({
      path: projection.route_path,
      title: page["name"],
      page: projection.page_key,
      menu: projection.menu,
      module: moduleName,
      parent: projection.parent,
      roles: roles.length > 0 ? roles : null,
      pinned: Boolean(projection.menu && firstMenu),
      mode,
      shell,
    });
    if (projection.menu) firstMenu = false;
  }
  return routes;
}

function buildActionRecords(machine: Readonly<Record<string, unknown>>): Record<string, unknown>[] {
  const stateKeys = new Map<string, string>();
  for (const s of Array.isArray(machine["states"]) ? machine["states"].filter(isPlainRecord) : []) {
    const name = String(s["name"] ?? "").trim();
    if (!name) continue;
    stateKeys.set(name, String(s["key"] ?? "").trim() || name);
  }
  const actions: Record<string, unknown>[] = [];
  for (const tr of Array.isArray(machine["transitions"]) ? machine["transitions"].filter(isPlainRecord) : []) {
    const trigger = String(tr["trigger"] ?? "").trim();
    if (!trigger) continue;
    const fromArr = Array.isArray(tr["from_states"]) ? tr["from_states"].map((n) => stateKeys.get(String(n)) ?? String(n)) : [];
    const toArr = Array.isArray(tr["to_states"]) ? tr["to_states"].map((n) => stateKeys.get(String(n)) ?? String(n)) : [];
    actions.push({
      key: trigger,
      label: trigger,
      from: fromArr,
      next: toArr,
      roles: splitScaffoldRoles(tr["operator"]),
      condition: String(tr["condition"] ?? ""),
      confirm: /审核|支付|作废|驳回|删除/.test(trigger),
      tone: /作废|驳回|删除/.test(trigger) ? "danger" : "primary",
      successMessage: `${trigger}成功`,
    });
  }
  return actions;
}

/**
 * 构建带模块作用域隔离的状态机记录，并同步返回 `entity -> workflowKey` 映射。
 * 当 `existingGlobal` 已存在同名 `entity` 时，自动以 `<source_file_id>-<entity>` 隔离，
 * 杜绝跨模块同名实体静默覆写。
 */
export function buildWorkflowRecords(
  machines: readonly Record<string, unknown>[],
  moduleName: string,
  existingGlobal: Readonly<Record<string, unknown>>,
): {
  readonly records: Record<string, Record<string, unknown>>;
  readonly entityKeyMap: Map<string, string>;
} {
  const records: Record<string, Record<string, unknown>> = {};
  const entityKeyMap = new Map<string, string>();
  for (const machine of machines) {
    const entity = String(machine["entity"] ?? "").trim();
    if (!entity) continue;
    let key = entity;
    if (key in existingGlobal || key in records) {
      const modId = String(machine["source_file_id"] ?? "MOD");
      key = `${modId}-${entity}`;
    }
    const states: Record<string, unknown> = {};
    for (const s of Array.isArray(machine["states"]) ? machine["states"].filter(isPlainRecord) : []) {
      const name = String(s["name"] ?? "").trim();
      if (!name) continue;
      const stateKey = String(s["key"] ?? "").trim() || name;
      states[stateKey] = {
        key: stateKey,
        name,
        label: name,
        tone: stateTone(name),
        terminal: Boolean(s["terminal"] || s["is_terminal"]),
        editable: s["editable"] ?? "",
        meaning: s["meaning"] ?? "",
      };
    }
    records[key] = {
      key,
      label: entity,
      module: moduleName,
      states,
      actions: buildActionRecords(machine),
    };
    if (!entityKeyMap.has(entity)) entityKeyMap.set(entity, key);
  }
  return { records, entityKeyMap };
}

export function safeJsIdent(value: string): string {
  let clean = value.replace(/[^A-Za-z0-9_$]/g, "_");
  if (!/^[A-Za-z_$]/.test(clean)) clean = `_${clean}`;
  const digest = createHash("sha1").update(value, "utf8").digest("hex").slice(0, 6);
  return `${clean}_${digest}`;
}

export function renderAssemblyRoutes(): string {
  return `import { generatedPages } from "./generated/pages-registry.generated.js";
import { generatedRoutes } from "./generated/routes.generated.js";

const customPages = {};
const customRoutes = [];
const FALLBACK_404_ROUTE = {
  path: "*",
  title: "页面不存在",
  page: null,
  menu: false,
  module: null,
  parent: null,
  roles: null,
  pinned: false,
  mode: "operate",
  shell: null
};

export const pages = { ...generatedPages, ...customPages };
export const routes = [...generatedRoutes, ...customRoutes, FALLBACK_404_ROUTE];

export function findRoute(path) {
  return routes.find((route) => route.path === path) || routes.find((route) => route.path === "*");
}

export function findHomeRoute(role) {
  const isVisible = (route) =>
    route.menu &&
    route.path !== "*" &&
    Boolean(role) &&
    (!route.roles || route.roles.includes(role.key));
  return routes.find((route) => route.pinned && isVisible(route)) ||
    routes.find(isVisible) ||
    null;
}

export default routes;
`;
}

export function renderAssemblyRoles(): string {
  return `import { generatedRoles } from "./generated/roles.generated.js";

export const DEFAULT_ROLES = generatedRoles;
export const ROLES = generatedRoles;

let roles = generatedRoles.slice();

export function configureRoles(nextRoles) {
  if (Array.isArray(nextRoles) && nextRoles.length > 0) {
    roles = nextRoles.map((role) => ({ ...role }));
  }
  return roles;
}

export function getRoles() {
  return roles.slice();
}

export function getRole(key) {
  return roles.find((role) => role.key === key) || null;
}

export function canSeeMenu(role, route) {
  if (!route || !role) return false;
  return !route.roles || (Array.isArray(route.roles) && route.roles.includes(role.key));
}

export function canAccessRoute(role, route) {
  return Boolean(route && route.path && route.path !== "*" && canSeeMenu(role, route));
}
`;
}

export function renderAssemblyWorkflow(): string {
  return `import { generatedWorkflows } from "./generated/workflow.generated.js";
import { notify, confirmDialog } from "./runtime/tone-bridge.js";

export { generatedWorkflows };
export const customWorkflows = {};
export const workflows = { ...generatedWorkflows, ...customWorkflows };

export function getWorkflow(key) {
  return workflows[key] || null;
}

export function getStateMeta(key, stateName) {
  const states = getWorkflow(key)?.states || {};
  return states[stateName] || Object.values(states).find((state) => state.name === stateName) ||
    { label: stateName || "未知", tone: "muted" };
}

export function getAvailableActions(key, fromState, roleKey) {
  const workflow = getWorkflow(key);
  if (!workflow) return [];
  return (workflow.actions || [])
    .filter((action) => (action.from || []).includes(fromState))
    .map((action) => ({
      ...action,
      allowed: !action.roles || action.roles.includes(roleKey)
    }));
}

function resolveCurrentRoleKey(fallbackRoleKey, getRoleKey) {
  if (typeof getRoleKey === "function") return getRoleKey();
  const app = globalThis.__PROTO_APP__;
  if (app && typeof app.getState === "function") {
    const state = app.getState();
    if (state && "role" in state) return state.role ? state.role.key : null;
  }
  return fallbackRoleKey;
}

export async function runAction({ workflowKey, actionKey, record, roleKey, getRoleKey, onExecute }) {
  const workflow = getWorkflow(workflowKey);
  const action = workflow?.actions?.find((item) => item.key === actionKey);
  if (!workflow || !action || !record) return false;
  if (!action.from.includes(record.state)) return false;
  if (action.roles && !action.roles.includes(roleKey)) return false;

  if (action.confirm !== false) {
    const ok = await confirmDialog({
      title: action.label,
      message: action.condition || \`确认执行「\${action.label}」？\`,
      confirmText: action.label,
      tone: action.tone === "danger" ? "danger" : "primary"
    });
    if (!ok) return false;
    if (!action.from.includes(record.state)) return false;
    const latestRoleKey = resolveCurrentRoleKey(roleKey, getRoleKey);
    if (action.roles && !action.roles.includes(latestRoleKey)) return false;
  }

  if (typeof onExecute === "function") await onExecute(action);
  const next = Array.isArray(action.next) ? action.next[0] : action.next;
  if (next) record.state = next;
  if (action.successMessage) notify(action.successMessage, "success");
  return true;
}

export default workflows;
`;
}

export function renderAssemblyConfig(name: string, shortName: string, homePath: string): string {
  return `import { generatedRoles } from "./generated/roles.generated.js";

export const projectConfig = {
  name: ${jsLiteral(name)},
  shortName: ${jsLiteral(shortName)},
  copyright: "研发单位：广西计算中心",
  homePath: ${jsLiteral(homePath)},
  shellMode: ${jsLiteral(PROJECT_SHELL_MODE)},
  primaryButtonColor: ${jsLiteral(PROJECT_PRIMARY_BUTTON_COLOR)},
  // 画布预设：可选 "neutral"（纯白，默认）| "sand"（暖沙）| "slate"（冷灰）| "paper"（纸白）
  canvas: ${jsLiteral(PROJECT_CANVAS)},
  roles: generatedRoles
};

export default projectConfig;
`;
}

export function renderPageShell(pageKey: string, tier: "standard" | "expressive", meta?: Readonly<Record<string, unknown>>): string {
  if (tier === "standard") {
    return `import { mountStandardPage } from "../runtime/tone-page-engine.js";
import { PAGE_META, PAGE_SPEC } from "../generated/pages/${pageKey}.spec.js";

export { PAGE_META, PAGE_SPEC };

export function mount(root, ctx) {
  return mountStandardPage(root, ctx, PAGE_SPEC, PAGE_META);
}

export default { mount, PAGE_META, PAGE_SPEC };
`;
  }
  const pageName = String(meta?.["name"] ?? pageKey);
  return `import { PAGE_META } from "../generated/pages/${pageKey}.meta.js";

export { PAGE_META };

export function mount(root) {
  const Tone = Object.assign({}, window.ToneCore, window.ToneWorkbench);
  const h = Tone.h;
  const reactRoot = Tone.mount(
    root,
    h(
      "section",
      { "data-mark-scope": "业务内容" },
      h(Tone.ToneEmptyState, {
        title: ${jsLiteral(`${pageName}内容待补齐`)},
        description: "请按 Design 在此页完成自由定制版式。"
      })
    )
  );
  return () => reactRoot.unmount();
}

export default { mount, PAGE_META };
`;
}

export const FIXTURE_DATA_SOURCE = "export const businessData = {};\n\nexport default businessData;\n";
