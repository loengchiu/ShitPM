/**
 * `prototype-scaffold` 共享常量与数据类型（迁自 scripts/python/prototype-scaffold.py）。
 */

import { sha256Text, splitRoles } from "../../lib/index.ts";

export const SCAFFOLD_SCHEMA_VERSION = "prototype-scaffold/v1" as const;
export const SCAFFOLD_TOOL_VERSION = "3.2.0" as const;
export const PROTOTYPE_REL_POSIX = "output/prototype" as const;
export const SCAFFOLD_MANIFEST_REL_POSIX = "src/generated/scaffold-manifest.json" as const;

export const STANDARD_ENGINE_KINDS: Readonly<Record<string, "standard_ledger" | "standard_detail" | "standard_form">> = {
  标准台账列表: "standard_ledger",
  标准详情: "standard_detail",
  标准录入表单: "standard_form",
};

export const ENGINE_ROUTE_KEYS: Readonly<Record<string, "list" | "detail" | "form">> = {
  standard_ledger: "list",
  standard_detail: "detail",
  standard_form: "form",
};

export const TEMPLATE_EXCLUDED_SCAFFOLD_FILES: readonly string[] = [
  "src/routes.js",
  "src/role.js",
  "src/workflow.js",
  "src/project.config.js",
  "src/pages/",
  "src/fixtures/",
];

export const CORE_TEMPLATE_FILES: readonly string[] = [
  "index.html",
  "tokens.css",
  "src/app.js",
  "src/charts.js",
  "src/router.js",
  "src/runtime/tone-page-engine.js",
  "src/runtime/tone-bridge.js",
  "mark/mark.js",
  "mark/mark.css",
  "mark/notes.md",
  "vendor/tone/tone-core.js",
  "vendor/tone/tone-workbench.js",
  "vendor/tone/tone-runtime.css",
  "vendor/tone/source-manifest.json",
  "vendor/tone/fonts/tone-fonts-cjk-misans.css",
  "public/favicon.svg",
];

export const PROJECT_SHELL_MODE = "internal-tabs" as const;
export const PROJECT_PRIMARY_BUTTON_COLOR = "ink" as const;
export const PROJECT_CANVAS = "neutral" as const;

export interface ScaffoldIssue {
  readonly code: string;
  readonly message: string;
  readonly page?: unknown;
  readonly page_key?: string;
  readonly file?: string;
  readonly files?: readonly string[];
}

export function makeScaffoldIssue(
  code: string,
  message: string,
  extra: Omit<ScaffoldIssue, "code" | "message"> = {},
): ScaffoldIssue {
  return { code, message, ...extra };
}

export function jsLiteral(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export function sha256Utf8(content: string): string {
  return sha256Text(content);
}

export function isExcludedTemplateFile(rel: string): boolean {
  return TEMPLATE_EXCLUDED_SCAFFOLD_FILES.some(
    (item) => rel === item || (item.endsWith("/") && rel.startsWith(item)),
  );
}

export function splitScaffoldRoles(value: unknown): string[] {
  if (typeof value !== "string") return [];
  const raw = splitRoles(value);
  const out: string[] = [];
  for (const role of raw) {
    if (role && !["系统", "无", "不适用", "—", "-"].includes(role) && !out.includes(role)) {
      out.push(role);
    }
  }
  return out;
}

export function pageTypeValue(page: Readonly<Record<string, unknown>>): string {
  const attrs = page["attributes"];
  if (!attrs || typeof attrs !== "object" || Array.isArray(attrs)) return "";
  const v = Reflect.get(attrs, "page_type");
  return typeof v === "string" ? v.trim() : "";
}

export function standardEngineKind(
  page: Readonly<Record<string, unknown>>,
): "standard_ledger" | "standard_detail" | "standard_form" | null {
  return STANDARD_ENGINE_KINDS[pageTypeValue(page)] ?? null;
}

export function layoutTier(page: Readonly<Record<string, unknown>>): "standard" | "expressive" {
  return standardEngineKind(page) ? "standard" : "expressive";
}

export function normalizeShell(value: unknown): "cockpit" | typeof PROJECT_SHELL_MODE {
  return String(value ?? "").trim() === "cockpit" ? "cockpit" : PROJECT_SHELL_MODE;
}

export function stateTone(name: string): "danger" | "success" | "warning" | "neutral" {
  if (["作废", "驳回", "失败", "取消", "终止"].some((w) => name.includes(w))) return "danger";
  if (["支付", "完成", "通过", "归档", "已审核", "已支付"].some((w) => name.includes(w))) return "success";
  if (["待", "草稿", "处理中", "审核中"].some((w) => name.includes(w))) return "warning";
  return "neutral";
}

export interface ScaffoldPlan {
  readonly generated: Record<string, string>;
  readonly assembly: Record<string, string>;
  readonly custom: Record<string, string>;
  readonly pages: Record<string, unknown>[];
  readonly roles: Array<{ readonly key: string; readonly name: string }>;
  readonly project_name: string;
  readonly manifest: Record<string, unknown>;
  managed_generated?: Set<string>;
  removed_generated?: string[];
  warnings?: ScaffoldIssue[];
  removed_pages?: string[];
}
