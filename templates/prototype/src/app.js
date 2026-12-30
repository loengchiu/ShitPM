import { projectConfig } from "./project.config.js";
import { pages, routes, findRoute, findHomeRoute } from "./routes.js";
import { configureRoles, getRole, getRoles, canAccessRoute } from "./role.js";
import {
  startRouter,
  getLocation,
  navigate as routerNavigate,
  setLeaveChecker as setRouterLeaveChecker,
  confirmLeave
} from "./router.js";
import { registerConfirmHandler, confirmDialog, notify } from "./runtime/tone-bridge.js";
import { workflows } from "./workflow.js";

const Tone = window.ToneCore;
const h = Tone.h;

const STORAGE_ROLE = "prototype-role";

const RESULT_VIEWS = {
  "403": {
    page: "无权访问",
    title: "当前角色不能访问这个页面",
    description: "请切换有权限的角色，或从导航进入其他页面。"
  },
  "404": {
    page: "页面不存在",
    title: "没有找到这个页面",
    description: "地址可能已经变化，请从导航重新进入。"
  },
  "500": {
    page: "缺少页面",
    title: "没有找到页面模块",
    description: "请在 routes.js 中检查 page 名称，并在 pages 映射中登记页面模块。"
  }
};

let appRoot = null;
let shellRoot = null;
let pageHost = null;
let resultHost = null;
let resultRoot = null;
let currentInstance = null;

const state = {
  roles: [],
  role: null,
  tabs: [],
  activeKey: "",
  location: { path: "/", search: "" }
};

const instances = new Map();

function tabForRoute(route, search = "") {
  return {
    key: route.path,
    path: route.path,
    title: route.title,
    search,
    pinned: Boolean(route.pinned)
  };
}

function ensureHomeTab() {
  const home = findHomeRoute(state.role);
  if (!home) return;
  const existing = state.tabs.find((tab) => tab.key === home.path);
  if (existing) {
    existing.pinned = true;
    existing.title = home.title;
    return;
  }
  state.tabs.unshift(tabForRoute(home));
}

function ensureTab(route, search) {
  const existing = state.tabs.find((tab) => tab.key === route.path);
  if (existing) {
    existing.title = route.title;
    existing.search = search || "";
    existing.pinned = Boolean(route.pinned);
  } else {
    state.tabs.push(tabForRoute(route, search));
  }
}

function disposeInstance(instance, options = {}) {
  if (!instance) return;
  try {
    if (typeof instance.cleanup === "function") instance.cleanup();
    else if (instance.cleanup && typeof instance.cleanup.unmount === "function") instance.cleanup.unmount();
  } catch (error) {
    console.warn("[原型] 页面卸载失败：", error);
  }
  instance.cleanup = null;
  if (options.removeContainer && instance.container) instance.container.remove();
}

function disposeAllInstances() {
  instances.forEach((instance) => disposeInstance(instance, { removeContainer: true }));
  instances.clear();
  currentInstance = null;
}

function removeTab(key) {
  state.tabs = state.tabs.filter((tab) => tab.key !== key);
  const instance = instances.get(key);
  if (instance) {
    disposeInstance(instance, { removeContainer: true });
    instances.delete(key);
  }
}

function getActiveInstance() {
  return currentInstance;
}

function syncLeaveChecker() {
  const checker = async () => {
    const instance = getActiveInstance();
    if (!instance || typeof instance.leaveChecker !== "function") return true;
    const result = await instance.leaveChecker();
    return result !== false;
  };
  checker.dirty = () => {
    const instance = getActiveInstance();
    return Boolean(instance && typeof instance.leaveChecker === "function");
  };
  setRouterLeaveChecker(checker);
}

function buildContext(route, instance) {
  return {
    route,
    search: state.location.search,
    role: state.role,
    roles: state.roles,
    navigate: (path) => routerNavigate(path),
    setLeaveChecker: (fn) => {
      instance.leaveChecker = typeof fn === "function" ? fn : null;
      syncLeaveChecker();
    },
    notify,
    confirmDialog: (options) => confirmDialog(options),
    workflows,
    isActive: () => state.activeKey === route.path,
    getSearch: () => state.location.search,
    getRole: () => state.role,
    refresh: () => render()
  };
}

function createInstance(route) {
  const container = document.createElement("div");
  container.className = "proto-page-instance";
  container.hidden = true;
  pageHost.appendChild(container);
  const body = document.createElement("div");
  body.className = "proto-page-body";
  container.appendChild(body);

  const instance = {
    key: route.path,
    route,
    container,
    body,
    module: pages[route.page] || null,
    search: null,
    roleKey: null,
    leaveChecker: null,
    cleanup: null,
    ctx: null
  };
  instance.ctx = buildContext(route, instance);
  instances.set(route.path, instance);
  return instance;
}

function mountInstance(instance) {
  disposeInstance(instance);
  instance.leaveChecker = null;
  instance.body.replaceChildren();
  instance.ctx.search = state.location.search;
  instance.ctx.role = state.role;
  if (instance.module && typeof instance.module.mount === "function") {
    instance.cleanup = instance.module.mount(instance.body, instance.ctx) || null;
  }
  instance.search = state.location.search;
  instance.roleKey = state.role.key;
}

function hideAllPages() {
  instances.forEach((instance) => {
    instance.container.hidden = true;
    instance.container.removeAttribute("data-page");
    instance.container.removeAttribute("data-mode");
    instance.container.removeAttribute("data-primary");
    instance.container.setAttribute("data-page-inactive", instance.route.title);
  });
  if (resultHost) {
    if (resultRoot) {
      resultRoot.unmount();
      resultRoot = null;
    }
    resultHost.hidden = true;
    resultHost.replaceChildren();
    resultHost.removeAttribute("data-page");
    resultHost.removeAttribute("data-mode");
    resultHost.removeAttribute("data-primary");
    resultHost.removeAttribute("data-result");
  }
}

function showResult(kind, matched) {
  const view = RESULT_VIEWS[kind] || RESULT_VIEWS["404"];
  hideAllPages();
  resultHost.hidden = false;
  resultHost.setAttribute("data-page", view.page);
  resultHost.setAttribute(
    "data-mode",
    (matched && matched.mode) || "operate"
  );
  resultHost.setAttribute("data-primary", "false");
  resultHost.setAttribute("data-result", kind);
  const node = document.createElement("div");
  resultHost.appendChild(node);
  resultRoot = Tone.mount(
    node,
    h(Tone.ToneEmptyState, {
      title: view.title,
      description: view.description,
      action: h(
        Tone.ToneButton,
        {
          variant: "secondary",
          size: "sm",
          onClick: () => routerNavigate(findHomeRoute(state.role) ? findHomeRoute(state.role).path : "/")
        },
        "返回首页"
      )
    })
  );
  currentInstance = null;
  syncLeaveChecker();
  document.title = view.page + " · " + projectConfig.name;
}

function renderPage(activeRoute, matched, forbidden, notFound) {
  hideAllPages();
  if (forbidden) {
    state.activeKey = (matched && matched.path) || state.location.path;
    showResult("403", matched);
    return;
  }
  if (notFound || !activeRoute) {
    state.activeKey = (matched && matched.path) || state.location.path;
    showResult("404", matched);
    return;
  }
  if (!pages[activeRoute.page]) {
    state.activeKey = activeRoute.path;
    showResult("500", activeRoute);
    return;
  }

  state.activeKey = activeRoute.path;
  let instance = instances.get(activeRoute.path);
  if (!instance) instance = createInstance(activeRoute);
  if (instance.roleKey !== state.role.key) {
    mountInstance(instance);
  } else if (instance.search !== state.location.search) {
    instance.ctx.search = state.location.search;
    if (instance.module && typeof instance.module.update === "function") {
      instance.module.update(instance.body, instance.ctx);
      instance.search = state.location.search;
    } else {
      mountInstance(instance);
    }
  }

  instance.container.hidden = false;
  instance.container.setAttribute("data-page", activeRoute.title);
  instance.container.setAttribute(
    "data-mode",
    activeRoute.mode || (activeRoute.shell === "cockpit" ? "cockpit" : "operate")
  );
  instance.container.setAttribute("data-primary", activeRoute.menu ? "true" : "false");
  instance.container.removeAttribute("data-page-inactive");
  currentInstance = instance;
  syncLeaveChecker();
  if (instance.module && typeof instance.module.activate === "function") {
    instance.module.activate(instance.body, instance.ctx);
  }
  document.title = activeRoute.title + " · " + projectConfig.name;
}

function navGroups() {
  const groups = new Map();
  routes
    .filter((route) => route.menu && route.path !== "*" && canAccessRoute(state.role, route))
    .forEach((route) => {
      const label = route.module || "导航";
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push({ id: route.path, label: route.title });
    });
  return Array.from(groups, ([label, items]) => ({ label, items }));
}

function applyCockpitMode(shell) {
  if (shell === "cockpit") document.documentElement.setAttribute("data-mode", "cockpit");
  else document.documentElement.removeAttribute("data-mode");
}

function shellElement(shell, activeRoute, matched) {
  const cockpit = shell === "cockpit";
  const children = h(
    "div",
    { className: "proto-workspace" },
    h("div", {
      className: "proto-page-host",
      ref: (node) => {
        if (node) pageHost = node;
      }
    }),
    Tone.ToneToaster ? h(Tone.ToneToaster, { position: "bottom-right", locale: "zh" }) : null
  );
  return h(
    Tone.ToneWorkbenchShell,
    {
      config: projectConfig,
      shell,
      navGroups: cockpit ? [] : navGroups(),
      activeNavId: activeRoute ? activeRoute.path : "",
      onNavSelect: (path) => routerNavigate(path),
      openTabs: state.tabs.map((tab) => ({ value: tab.path, label: tab.title, closable: !tab.pinned })),
      activeOpenTabId: state.activeKey,
      onOpenTabSelect: (path) => routerNavigate(path),
      onOpenTabClose: (path) => closeTab(path),
      breadcrumbItems: activeRoute
        ? [{ label: activeRoute.module || projectConfig.name }, { label: activeRoute.title }]
        : [{ label: matched ? matched.title : projectConfig.name }],
      pageTitle: activeRoute ? activeRoute.title : null,
      userMenu: {
        name: state.role ? state.role.name : projectConfig.name,
        status: "online",
        roles: state.roles.map((role) => ({ value: role.key, label: role.name })),
        activeRoleId: state.role ? state.role.key : undefined,
        onRoleChange: (key) => switchRole(key)
      },
      mobileTitle: activeRoute ? activeRoute.title : projectConfig.name,
      mobileSubtitle: state.role ? state.role.name : ""
    },
    children
  );
}

function renderShell(shell, activeRoute, matched) {
  const element = shellElement(shell, activeRoute, matched);
  const previousHost = pageHost;
  if (!shellRoot) {
    Tone.ReactDOM.flushSync(() => {
      shellRoot = Tone.mount(appRoot, element);
    });
  } else {
    Tone.ReactDOM.flushSync(() => shellRoot.render(element));
  }
  if (pageHost !== previousHost) {
    disposeAllInstances();
    if (resultRoot) {
      resultRoot.unmount();
      resultRoot = null;
    }
    resultHost = null;
  }
  if (pageHost && !resultHost) {
    resultHost = document.createElement("div");
    resultHost.className = "result-host";
    resultHost.hidden = true;
    pageHost.appendChild(resultHost);
  }
}

function render() {
  const matched = findRoute(state.location.path);
  const notFound = !matched || matched.path === "*";
  const forbidden = Boolean(matched && matched.path !== "*" && !canAccessRoute(state.role, matched));
  const activeRoute = matched && matched.path !== "*" && !forbidden ? matched : null;

  ensureHomeTab();
  if (activeRoute) ensureTab(activeRoute, state.location.search);

  const isCockpitShell = Boolean(activeRoute && activeRoute.shell === "cockpit");
  const shell = isCockpitShell ? "cockpit" : projectConfig.shellMode || "internal-tabs";

  applyCockpitMode(shell);
  renderShell(shell, activeRoute, matched);
  renderPage(activeRoute, matched, forbidden, notFound);
}

async function closeTab(key) {
  if (!key) return;
  if (!(await confirmLeave())) return;
  const wasActive = state.activeKey === key;
  const index = state.tabs.findIndex((tab) => tab.key === key);
  removeTab(key);
  if (wasActive) {
    const fallback = state.tabs[index] || state.tabs[index - 1] || state.tabs[0] || null;
    const home = findHomeRoute(state.role);
    const target = fallback
      ? fallback.path + (fallback.search ? "?" + fallback.search : "")
      : (home ? home.path : "/");
    await routerNavigate(target, { force: true });
  } else {
    render();
  }
}

async function switchRole(key) {
  const nextRole = getRole(key);
  if (!nextRole || !state.role || nextRole.key === state.role.key) return;
  if (!(await confirmLeave())) return;
  state.role = nextRole;
  try {
    window.localStorage.setItem(STORAGE_ROLE, nextRole.key);
  } catch {
    /* 存储受限时只在当前会话生效 */
  }
  state.tabs = state.tabs.filter((tab) => {
    const route = routes.find((item) => item.path === tab.path);
    return route && canAccessRoute(nextRole, route);
  });
  ensureHomeTab();
  Array.from(instances.entries()).forEach(([path, instance]) => {
    const route = routes.find((item) => item.path === path);
    if (!route || !canAccessRoute(nextRole, route)) {
      disposeInstance(instance, { removeContainer: true });
      instances.delete(path);
    }
  });
  const currentRoute = findRoute(state.location.path);
  const canStay = currentRoute && currentRoute.path !== "*" && canAccessRoute(nextRole, currentRoute);
  if (!canStay) {
    const home = findHomeRoute(nextRole);
    const targetPath = home ? home.path : "/";
    const prevHash = window.location.hash;
    await routerNavigate(targetPath, { force: true });
    if (window.location.hash === prevHash || !home) {
      render();
    }
  } else {
    render();
  }
}

function openConfirm(options = {}) {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = Tone.ReactDOMClient.createRoot(host);
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
      window.setTimeout(() => {
        root.unmount();
        host.remove();
      }, 0);
    };
    root.render(
      h(Tone.ToneConfirmDialog, {
        open: true,
        onClose: () => finish(false),
        onOpenChange: (open) => {
          if (!open) finish(false);
        },
        onConfirm: () => finish(true),
        title: options.title || "确认操作",
        message: options.message || "",
        confirmLabel: options.confirmText || options.confirmLabel || "确认",
        cancelLabel: options.cancelText || "取消",
        destructive: options.tone === "danger",
        locale: "zh"
      })
    );
  });
}

function mountApp() {
  if (window.location.protocol === "file:") return;
  appRoot = document.getElementById("app");
  if (!appRoot) return;

  Tone.applyToneProjectConfig(projectConfig);
  window.__PROTO_CONFIRM__ = openConfirm;
  registerConfirmHandler(openConfirm);

  configureRoles(projectConfig.roles);
  state.roles = getRoles();
  let storedRole = null;
  try {
    storedRole = window.localStorage.getItem(STORAGE_ROLE);
  } catch {
    storedRole = null;
  }
  state.role = getRole(storedRole) || state.roles[0];
  state.tabs = [];
  ensureHomeTab();

  const initial = getLocation();
  const home = findHomeRoute(state.role);
  if ((!window.location.hash || initial.path === "/") && home) {
    window.history.replaceState(null, "", "#" + home.path);
  }

  startRouter((location) => {
    state.location = location;
    render();
  });

  window.__PROTO_APP__ = {
    getState: () => ({
      role: state.role,
      roles: state.roles,
      tabs: state.tabs.map((tab) => Object.assign({}, tab)),
      activeKey: state.activeKey,
      location: Object.assign({}, state.location)
    }),
    navigate: routerNavigate,
    closeTab,
    switchRole,
    render
  };
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountApp, { once: true });
} else {
  mountApp();
}

export { mountApp };
