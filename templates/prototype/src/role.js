export const DEFAULT_ROLES = [
  { key: "admin", name: "管理员" },
  { key: "operator", name: "普通操作员" }
];

export const ROLES = DEFAULT_ROLES;

let roles = DEFAULT_ROLES.slice();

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
