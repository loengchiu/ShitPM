/**
 * 浏览器端 `page.evaluate` 执行探针集合。
 *
 * 本文件由 `tsconfig.browser.json`（`lib: ["esnext", "dom"]`, `types: []`）单独严格校验，
 * 被根 `tsconfig.json` 排除；Node 侧仅经运行期 `import(new URL("./browser-probes.ts", import.meta.url).href)` 装载，
 * 杜绝 DOM 全局污染纯 Node 核心域。
 *
 * 注意：每个函数都会被 `page.evaluate(fn, arg)` 序列化至浏览器上下文独立执行，
 * 因此严禁引用模块顶层变量或其他外部闭包！
 */

export interface ExistingFilesArg {
  readonly routes: boolean;
  readonly generated: boolean;
  readonly generatedRoles: boolean;
  readonly role: boolean;
  readonly config: boolean;
}

export interface RoleArg {
  readonly key: string;
  readonly name: string;
}

export async function extractAppMetadataProbe(files: ExistingFilesArg): Promise<{
  routes: Array<{
    path: string;
    title: string;
    page: string;
    menu: boolean;
    module: string | null;
    roles: string[] | null;
    pinned: boolean;
    mode: string;
    shell: string;
    mobile: boolean;
    inspectPath: string;
    sampleQuery: string;
  }>;
  roles: Array<{ key: string; name: string }>;
  errors: string[];
}> {
  const isRec = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value);
  const normalizeRoutes = (input: unknown) =>
    (Array.isArray(input) ? input : []).map((raw: unknown) => {
      const route: Record<string, unknown> = isRec(raw) ? raw : {};
      return {
        path: typeof route["path"] === "string" ? route["path"] : "",
        title: typeof route["title"] === "string" ? route["title"] : "",
        page: typeof route["page"] === "string" ? route["page"] : "",
        menu: route["menu"] === true,
        module: typeof route["module"] === "string" ? route["module"] : null,
        roles: Array.isArray(route["roles"])
          ? route["roles"].filter((item: unknown): item is string => typeof item === "string")
          : null,
        pinned: route["pinned"] === true,
        mode: typeof route["mode"] === "string" ? route["mode"] : "",
        shell: typeof route["shell"] === "string" ? route["shell"] : "",
        mobile: route["mobile"] === true,
        inspectPath: typeof route["inspectPath"] === "string" ? route["inspectPath"] : "",
        sampleQuery: typeof route["sampleQuery"] === "string" ? route["sampleQuery"] : "",
      };
    });
  const normalizeRoles = (input: unknown) =>
    (Array.isArray(input) ? input : [])
      .map((raw: unknown) => {
        const role: Record<string, unknown> = isRec(raw) ? raw : {};
        return {
          key: typeof role["key"] === "string" ? role["key"] : "",
          name: typeof role["name"] === "string" ? role["name"] : "",
        };
      })
      .filter((role) => role.key || role.name);
  const tryImport = async (rel: string): Promise<Record<string, unknown> | null> => {
    try {
      const mod: unknown = await import(new URL(rel, document.baseURI).href);
      return isRec(mod) ? mod : null;
    } catch {
      return null;
    }
  };

  const errors: string[] = [];
  const sources: ReturnType<typeof normalizeRoutes> = [];
  const routeSpecs: Array<[boolean, string, (mod: Record<string, unknown>) => unknown]> = [
    [files.routes, "./src/routes.js", (mod) => mod["routes"] ?? mod["default"]],
    [
      files.generated,
      "./src/generated/routes.generated.js",
      (mod) => mod["generatedRoutes"] ?? mod["routes"] ?? mod["default"],
    ],
  ];
  for (const [present, rel, pick] of routeSpecs) {
    if (!present) continue;
    const mod = await tryImport(rel);
    if (mod) sources.push(...normalizeRoutes(pick(mod)));
    else errors.push(`${rel.slice(2)} 无法作为 ES 模块读取`);
  }
  if (!files.routes && !files.generated) {
    errors.push("缺少 src/routes.js 与 src/generated/routes.generated.js");
  }
  const routes: ReturnType<typeof normalizeRoutes> = [];
  const seen = new Set<string>();
  for (const route of sources) {
    if (!route.path || seen.has(route.path)) continue;
    seen.add(route.path);
    routes.push(route);
  }

  let roles: Array<{ key: string; name: string }> = [];
  if (files.config) {
    const configMod = await tryImport("./src/project.config.js");
    const cfg = configMod?.["projectConfig"];
    const cfgRec = isRec(cfg) ? cfg : null;
    roles = normalizeRoles(cfgRec?.["roles"]);
  }
  if (roles.length === 0 && files.generatedRoles) {
    const genMod = await tryImport("./src/generated/roles.generated.js");
    if (genMod) {
      roles = normalizeRoles(
        genMod["generatedRoles"] ??
          genMod["roles"] ??
          genMod["ROLES"] ??
          genMod["DEFAULT_ROLES"] ??
          genMod["default"],
      );
    }
  }
  if (roles.length === 0 && files.role) {
    const roleMod = await tryImport("./src/role.js");
    if (roleMod) roles = normalizeRoles(roleMod["ROLES"] ?? roleMod["DEFAULT_ROLES"]);
  }
  return { routes, roles, errors };
}

export function hasAppRootProbe(): boolean {
  return Boolean(document.querySelector("#app [data-page], #app [data-result]"));
}

export function setHashProbe(nextHash: string): void {
  if (window.location.hash !== nextHash) {
    window.location.hash = nextHash;
  }
}

export function getHashProbe(): string {
  return window.location.hash || "";
}

export function auditCurrentPageProbe(): {
  pageName: string;
  resultKind: string | null;
  horizontalOverflow: boolean;
} {
  const pageRoot =
    document.querySelector("#app [data-page]:not([hidden])") ||
    document.querySelector("[data-page]:not([hidden])");
  const resultEl =
    document.querySelector("#app [data-result]") || document.querySelector("[data-result]");
  const doc = document.documentElement;
  return {
    pageName: pageRoot ? pageRoot.getAttribute("data-page") || "" : "",
    resultKind: resultEl ? resultEl.getAttribute("data-result") : null,
    horizontalOverflow: doc.scrollWidth > doc.clientWidth + 2,
  };
}

export function visiblePageTextProbe(): string {
  const root = document.querySelector("#app [data-page]:not([hidden])") || document.body;
  const skipped = "#proto-mark-root, [data-page-inactive], [hidden], script, style";
  const isVisible = (node: Element | null): boolean => {
    if (!node || node.closest(skipped)) return false;
    const element = node.tagName === "OPTION" ? node.closest("select") || node : node;
    const maybeCheck: unknown = Reflect.get(element, "checkVisibility");
    if (typeof maybeCheck === "function") {
      return maybeCheck.call(element, { checkVisibilityCSS: true }) === true;
    }
    const style = window.getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node: Node) =>
      node.nodeValue && node.nodeValue.trim() && isVisible(node.parentElement)
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });
  const parts: string[] = [];
  let node: Node | null;
  while ((node = walker.nextNode()) !== null) {
    if (node.nodeValue) parts.push(node.nodeValue.trim());
  }
  return parts.join("\n");
}

export function collectCandidateOperationsProbe(): string[] {
  const pageRoot =
    document.querySelector("#app [data-page]:not([hidden])") ||
    document.querySelector("[data-page]:not([hidden])");
  if (!pageRoot) return [];
  const ops: string[] = [];
  const seen = new Set<string>();
  const buttons = pageRoot.querySelectorAll("button[data-operation]");
  for (const rawBtn of Array.from(buttons)) {
    if (!(rawBtn instanceof HTMLButtonElement)) continue;
    const button = rawBtn;
    if (button.disabled || button.getAttribute("data-tone") === "danger") continue;
    if ((button.className || "").includes("destructive")) continue;
    if (button.closest("[data-page-inactive], [hidden]")) continue;
    const rect = button.getBoundingClientRect();
    const style = window.getComputedStyle(button);
    if (rect.width <= 0 || rect.height <= 0 || style.display === "none" || style.visibility === "hidden") continue;
    const name = (button.getAttribute("data-operation") || button.textContent || "").trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    ops.push(name);
  }
  return ops;
}

export function getCurrentRoleKeyProbe(): string | null {
  const app: unknown = Reflect.get(window, "__PROTO_APP__");
  if (!app || typeof app !== "object") return null;
  const getState: unknown = Reflect.get(app, "getState");
  if (typeof getState !== "function") return null;
  const state: unknown = getState.call(app);
  if (!state || typeof state !== "object") return null;
  const role: unknown = Reflect.get(state, "role");
  if (!role || typeof role !== "object") return null;
  const key: unknown = Reflect.get(role, "key");
  return typeof key === "string" ? key : null;
}

export function isRoleActiveProbe(expected: RoleArg): boolean {
  const app: unknown = Reflect.get(window, "__PROTO_APP__");
  if (app && typeof app === "object") {
    const getState: unknown = Reflect.get(app, "getState");
    if (typeof getState === "function") {
      const state: unknown = getState.call(app);
      if (state && typeof state === "object") {
        const appRole: unknown = Reflect.get(state, "role");
        if (appRole && typeof appRole === "object") {
          return Reflect.get(appRole, "key") === expected.key;
        }
      }
    }
  }
  const node = document.querySelector('.spm-user-trigger, [data-slot="spm-user-trigger"]');
  return Boolean(node && (node.textContent || "").includes(expected.name));
}

export function hasAppSwitchRoleProbe(): boolean {
  const app: unknown = Reflect.get(window, "__PROTO_APP__");
  if (!app || typeof app !== "object") return false;
  return typeof Reflect.get(app, "switchRole") === "function";
}

export function triggerAppSwitchRoleProbe(roleKey: string): void {
  Reflect.set(window, "__SPM_ROLE_SWITCH_DONE__", false);
  Reflect.set(window, "__SPM_ROLE_SWITCH_ERROR__", null);
  const app: unknown = Reflect.get(window, "__PROTO_APP__");
  const switchFn: unknown =
    app && typeof app === "object" ? Reflect.get(app, "switchRole") : undefined;
  Promise.resolve()
    .then(() => (typeof switchFn === "function" ? switchFn.call(app, roleKey) : undefined))
    .catch((err: unknown) => {
      Reflect.set(
        window,
        "__SPM_ROLE_SWITCH_ERROR__",
        err instanceof Error ? err.message : String(err),
      );
    })
    .finally(() => {
      Reflect.set(window, "__SPM_ROLE_SWITCH_DONE__", true);
    });
}

export function isRoleSwitchDoneProbe(): boolean {
  return Reflect.get(window, "__SPM_ROLE_SWITCH_DONE__") === true;
}

export function isRoleSwitchCompleteProbe(expectedKey: string): boolean {
  if (Reflect.get(window, "__SPM_ROLE_SWITCH_DONE__") !== true) return false;
  if (Reflect.get(window, "__SPM_ROLE_SWITCH_ERROR__")) return false;
  const app: unknown = Reflect.get(window, "__PROTO_APP__");
  if (!app || typeof app !== "object") return false;
  const getState: unknown = Reflect.get(app, "getState");
  if (typeof getState !== "function") return false;
  const state: unknown = getState.call(app);
  if (!state || typeof state !== "object") return false;
  const role: unknown = Reflect.get(state, "role");
  return Boolean(role && typeof role === "object" && Reflect.get(role, "key") === expectedKey);
}

export function getRoleSwitchStatusProbe(): { done: boolean; key: string | null; error: string | null } {
  const app: unknown = Reflect.get(window, "__PROTO_APP__");
  let key: string | null = null;
  if (app && typeof app === "object") {
    const getState: unknown = Reflect.get(app, "getState");
    if (typeof getState === "function") {
      const state: unknown = getState.call(app);
      if (state && typeof state === "object") {
        const role: unknown = Reflect.get(state, "role");
        if (role && typeof role === "object") {
          const rawKey: unknown = Reflect.get(role, "key");
          if (typeof rawKey === "string") key = rawKey;
        }
      }
    }
  }
  const rawErr: unknown = Reflect.get(window, "__SPM_ROLE_SWITCH_ERROR__");
  return {
    done: Reflect.get(window, "__SPM_ROLE_SWITCH_DONE__") === true,
    key,
    error: typeof rawErr === "string" && rawErr ? rawErr : null,
  };
}
