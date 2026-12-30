/**
 * `prototype-inspect` 浏览器探针纯 JSON 签名与运行时边界守卫。
 *
 * 严禁引入任何 DOM 类型或导入 `browser-probes.ts`（确保根 `tsconfig.json` 纯 Node 隔离）。
 */

import { isPlainRecord } from "../../lib/index.ts";

export interface ExistingPrototypeFiles {
  readonly routes: boolean;
  readonly generated: boolean;
  readonly generatedRoles: boolean;
  readonly role: boolean;
  readonly config: boolean;
}

export interface NormalizedRouteRecord {
  readonly path: string;
  readonly title: string;
  readonly page: string;
  readonly menu: boolean;
  readonly module: string | null;
  readonly roles: readonly string[] | null;
  readonly pinned: boolean;
  readonly mode: string;
  readonly shell: string;
  readonly mobile: boolean;
  readonly inspectPath: string;
  readonly sampleQuery: string;
}

export interface RoleRecord {
  readonly key: string;
  readonly name: string;
}

export interface AppMetadataResult {
  readonly routes: readonly NormalizedRouteRecord[];
  readonly roles: readonly RoleRecord[];
  readonly errors: readonly string[];
}

export interface PageAuditSnapshot {
  readonly pageName: string;
  readonly resultKind: string | null;
  readonly horizontalOverflow: boolean;
}

export interface RoleStateSnapshot {
  readonly key: string | null;
}

export interface RoleSwitchDoneSnapshot {
  readonly done: boolean;
  readonly key: string | null;
  readonly error: string | null;
}

export interface BrowserProbesModule {
  readonly extractAppMetadataProbe: (existing: ExistingPrototypeFiles) => Promise<AppMetadataResult>;
  readonly hasAppRootProbe: () => boolean;
  readonly setHashProbe: (nextHash: string) => void;
  readonly getHashProbe: () => string;
  readonly auditCurrentPageProbe: () => PageAuditSnapshot;
  readonly visiblePageTextProbe: () => string;
  readonly collectCandidateOperationsProbe: () => string[];
  readonly getCurrentRoleKeyProbe: () => string | null;
  readonly isRoleActiveProbe: (expected: RoleRecord) => boolean;
  readonly hasAppSwitchRoleProbe: () => boolean;
  readonly triggerAppSwitchRoleProbe: (roleKey: string) => void;
  readonly isRoleSwitchDoneProbe: () => boolean;
  readonly isRoleSwitchCompleteProbe: (expectedKey: string) => boolean;
  readonly getRoleSwitchStatusProbe: () => RoleSwitchDoneSnapshot;
}

const REQUIRED_PROBE_KEYS: readonly (keyof BrowserProbesModule)[] = [
  "extractAppMetadataProbe",
  "hasAppRootProbe",
  "setHashProbe",
  "getHashProbe",
  "auditCurrentPageProbe",
  "visiblePageTextProbe",
  "collectCandidateOperationsProbe",
  "getCurrentRoleKeyProbe",
  "isRoleActiveProbe",
  "hasAppSwitchRoleProbe",
  "triggerAppSwitchRoleProbe",
  "isRoleSwitchDoneProbe",
  "isRoleSwitchCompleteProbe",
  "getRoleSwitchStatusProbe",
];

/** 运行期守卫：校验动态装载的 `browser-probes.ts` 导出全部约定探针函数。 */
export function isBrowserProbesModule(value: unknown): value is BrowserProbesModule {
  if (!value || typeof value !== "object") return false;
  return REQUIRED_PROBE_KEYS.every((key) => typeof Reflect.get(value, key) === "function");
}

export function narrowBrowserProbesModule(value: unknown): BrowserProbesModule {
  if (!value || typeof value !== "object") {
    throw new Error("browser-probes.ts 模块导出异常：非对象");
  }
  if (!isBrowserProbesModule(value)) {
    const missing = REQUIRED_PROBE_KEYS.filter((key) => typeof Reflect.get(value, key) !== "function");
    throw new Error(`browser-probes.ts 缺少探针函数：${missing.join(", ")}`);
  }
  return value;
}

export function isAppMetadataResult(value: unknown): value is AppMetadataResult {
  return (
    isPlainRecord(value) &&
    Array.isArray(value["routes"]) &&
    Array.isArray(value["roles"]) &&
    Array.isArray(value["errors"])
  );
}

export function isPageAuditSnapshot(value: unknown): value is PageAuditSnapshot {
  return (
    isPlainRecord(value) &&
    typeof value["pageName"] === "string" &&
    (value["resultKind"] === null || typeof value["resultKind"] === "string") &&
    typeof value["horizontalOverflow"] === "boolean"
  );
}

export function isRoleSwitchDoneSnapshot(value: unknown): value is RoleSwitchDoneSnapshot {
  return (
    isPlainRecord(value) &&
    typeof value["done"] === "boolean" &&
    (value["key"] === null || typeof value["key"] === "string")
  );
}
