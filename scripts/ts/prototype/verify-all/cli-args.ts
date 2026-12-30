/**
 * `prototype-verify-all` CLI 帮助文本与严格参数解析（4.2.7 T-3 拆分）。
 */

import { parseStrictArgs, requireNonBlankOption } from "../../lib/index.ts";
import { parseCsvOption, parsePositiveIntOption } from "../inspect/cli-args.ts";
import { validateVerifyAllOptions } from "./types-core.ts";

export function formatPrototypeVerifyAllHelp(): string {
  return (
    `用法: node scripts/ts/prototype-verify-all.ts [选项]\n\n` +
    `单次起服串跑 7 项只读原型验收，输出 7 合 1 JSON。\n\n` +
    `选项:\n` +
    `  --project-root <dir>             项目根目录（默认当前目录，原型定位 <root>/output/prototype）\n` +
    `  --module <name>                  按模块隔离范围外页面与历史老债（透传给 ④⑤⑥⑦）\n` +
    `  --json                           只输出 JSON（默认也输出 JSON，另在 stderr 打摘要）\n` +
    `  --extra-routes <csv>             转发给 prototype-inspect 的额外巡检路由\n` +
    `  --role <csv>                     转发给 prototype-inspect 的角色过滤列表\n` +
    `  --routes <csv>                   转发给 prototype-inspect 的路由过滤列表\n` +
    `  --concurrency <n>                转发给 prototype-inspect 的并发 worker 数（1..4，默认 1）\n` +
    `  --timeout-ms <n>                 转发给 prototype-inspect 的整体超时（毫秒，>= 5000）\n` +
    `  --skip-tone                      跳过 Tone ①②（与 --tone-only/--review-pack-dir/--all-viewports/--motion 互斥）\n` +
    `  --tone-only                      仅跑 Tone ①②（与巡检/模块/范围专属参数互斥）\n` +
    `  --tone-audit-timeout-ms <n>      Tone 静态审计超时（毫秒，正整数，默认 60000）\n` +
    `  --tone-verify-timeout-ms <n>     Tone 视觉验证超时（毫秒，正整数，默认 120000）\n` +
    `  --prototype-only                 缺少 output/design 时，把 ④⑥ 记为 skipped 而不是失败\n` +
    `  --review-pack-dir <dir>          拼图/截图输出目录\n` +
    `  --all-viewports                  tone.mjs verify 跑全量 4 视口（桌面/移动 × 浅色/深色）\n` +
    `  --motion                         按需向 tone.mjs verify 透传 --motion（默认关闭；显著增加耗时，组合 --all-viewports 需按需调大 --tone-verify-timeout-ms）\n` +
    `  --allow-stale-warn               将过期 Mark 人话降级为 warning\n` +
    `  --help                           显示帮助\n`
  );
}

export interface ParsedVerifyAllCliOptions {
  readonly projectRoot: string;
  readonly module: string | null;
  readonly extraRoutes: readonly string[];
  readonly roles: readonly string[] | null;
  readonly routes: readonly string[] | null;
  readonly concurrency: number | null;
  readonly timeoutMs: number | null;
  readonly skipTone: boolean;
  readonly toneOnly: boolean;
  readonly toneAuditTimeoutMs: number | null;
  readonly toneVerifyTimeoutMs: number | null;
  readonly prototypeOnly: boolean;
  readonly reviewPackDir: string | null;
  readonly allViewports: boolean;
  readonly motion: boolean;
  readonly allowStaleWarn: boolean;
}

export type ParseVerifyAllCliResult =
  | { readonly ok: true; readonly help: true }
  | { readonly ok: true; readonly help: false; readonly options: ParsedVerifyAllCliOptions }
  | { readonly ok: false; readonly error: string };

export function parsePrototypeVerifyAllArgs(argv: readonly string[]): ParseVerifyAllCliResult {
  const parsed = parseStrictArgs({
    args: [...argv],
    options: {
      "project-root": { type: "string" },
      module: { type: "string" },
      json: { type: "boolean", default: false },
      "extra-routes": { type: "string" },
      role: { type: "string" },
      routes: { type: "string" },
      concurrency: { type: "string" },
      "timeout-ms": { type: "string" },
      "skip-tone": { type: "boolean", default: false },
      "tone-only": { type: "boolean", default: false },
      "tone-audit-timeout-ms": { type: "string" },
      "tone-verify-timeout-ms": { type: "string" },
      "prototype-only": { type: "boolean", default: false },
      "review-pack-dir": { type: "string" },
      "all-viewports": { type: "boolean", default: false },
      motion: { type: "boolean", default: false },
      "allow-stale-warn": { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
  });
  if (!parsed.ok) return { ok: false, error: parsed.message };
  const v = parsed.data.values;
  if (v["help"] === true) return { ok: true, help: true };

  const modRes = requireNonBlankOption(v["module"], "--module");
  if (!modRes.ok) return { ok: false, error: modRes.message };
  const roleRes = parseCsvOption(v["role"], "--role");
  if (!roleRes.ok) return { ok: false, error: roleRes.error };
  const routesRes = parseCsvOption(v["routes"], "--routes");
  if (!routesRes.ok) return { ok: false, error: routesRes.error };
  const concRes = parsePositiveIntOption(v["concurrency"], "--concurrency", 1, 4);
  if (!concRes.ok) return { ok: false, error: concRes.error };
  const timeoutRes = parsePositiveIntOption(v["timeout-ms"], "--timeout-ms", 5_000);
  if (!timeoutRes.ok) return { ok: false, error: timeoutRes.error };
  const auditTimeoutRes = parsePositiveIntOption(v["tone-audit-timeout-ms"], "--tone-audit-timeout-ms", 1);
  if (!auditTimeoutRes.ok) return { ok: false, error: auditTimeoutRes.error };
  const verifyTimeoutRes = parsePositiveIntOption(v["tone-verify-timeout-ms"], "--tone-verify-timeout-ms", 1);
  if (!verifyTimeoutRes.ok) return { ok: false, error: verifyTimeoutRes.error };

  const extraRaw = typeof v["extra-routes"] === "string" ? v["extra-routes"] : "";
  const extraRoutes = extraRaw ? extraRaw.split(",").map((s) => s.trim()).filter(Boolean) : [];
  const options: ParsedVerifyAllCliOptions = {
    projectRoot: typeof v["project-root"] === "string" ? v["project-root"] : ".",
    module: modRes.data ?? null,
    extraRoutes,
    roles: roleRes.data,
    routes: routesRes.data,
    concurrency: concRes.data,
    timeoutMs: timeoutRes.data,
    skipTone: v["skip-tone"] === true,
    toneOnly: v["tone-only"] === true,
    toneAuditTimeoutMs: auditTimeoutRes.data,
    toneVerifyTimeoutMs: verifyTimeoutRes.data,
    prototypeOnly: v["prototype-only"] === true,
    reviewPackDir: typeof v["review-pack-dir"] === "string" ? v["review-pack-dir"] : null,
    allViewports: v["all-viewports"] === true,
    motion: v["motion"] === true,
    allowStaleWarn: v["allow-stale-warn"] === true,
  };
  const err = validateVerifyAllOptions(options);
  if (err) return { ok: false, error: err };
  return { ok: true, help: false, options };
}
