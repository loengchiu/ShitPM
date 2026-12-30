/**
 * `stage-verify` CLI 帮助文本与严格参数解析（4.2.7 T-3 拆分）。
 */

import { parseStrictArgs } from "../../lib/index.ts";
import { isVerifyStage, type VerifyStage } from "./types-core.ts";

export function formatStageVerifyHelp(): string {
  return (
    `用法: node scripts/ts/stage-verify.ts --stage <design|prd|prototype|fix|all> --project-root <dir> [选项]\n\n` +
    `全阶段统一只读聚合门禁（默认紧凑 text，支持 --format json）；退出码严格遵循 2 > 1 > 0。\n\n` +
    `选项:\n` +
    `  --stage <name>                   design | prd | prototype | fix | all（all 固定按 design→prd→prototype 串跑，禁传 --targets）\n` +
    `  --project-root <dir>             业务项目根目录\n` +
    `  --targets <csv>                  仅 --stage fix 使用（design,prd,prototype）\n` +
    `  --module <name>                  按模块收敛范围与历史老债\n` +
    `  --require-current-format         [design] 要求现行格式\n` +
    `  --strict-pending                 [design] 待确认项升级为阻断\n` +
    `  --prd-file <path>                [prd] 指定 PRD 文件\n` +
    `  --iteration <id>                 [prd] 指定迭代标识\n` +
    `  --scope-kind <baseline|delta>    [prd] 审查范围类型\n` +
    `  --extra-routes <csv>             [prototype] 额外巡检路由\n` +
    `  --role <csv>                     [prototype] 过滤巡检角色（key 或中文名）\n` +
    `  --routes <csv>                   [prototype] 过滤巡检路由子集\n` +
    `  --concurrency <n>                [prototype] 受控并发 worker 数（1..4，默认 1）\n` +
    `  --timeout-ms <n>                 [prototype] 巡检整体超时上限（毫秒，>= 5000）\n` +
    `  --skip-tone                      [prototype] 跳过 Tone ①②（与 --tone-only/--review-pack-dir/--all-viewports/--motion 互斥）\n` +
    `  --tone-only                      [prototype] 仅跑 Tone ①②（与巡检/模块/范围专属参数互斥）\n` +
    `  --tone-audit-timeout-ms <n>      [prototype] Tone 静态审计超时（毫秒，正整数，默认 60000）\n` +
    `  --tone-verify-timeout-ms <n>     [prototype] Tone 视觉验证超时（毫秒，正整数，默认 120000）\n` +
    `  --prototype-only                 [prototype] 缺 output/design 时将 ④⑥ 标为 skipped\n` +
    `  --review-pack-dir <dir>          [prototype] 拼图/截图输出目录\n` +
    `  --all-viewports                  [prototype] tone.mjs verify 跑 4 视口全量\n` +
    `  --motion                         [prototype] 按需向 tone.mjs verify 透传 --motion（默认关闭；显著增加耗时，组合 --all-viewports 需按需调大 --tone-verify-timeout-ms）\n` +
    `  --allow-stale-warn               [prd/prototype] 将过期告警降级为 warning/risk\n` +
    `  --verbose                        展开检查明细、[SKIPPED] 与 [RISK]\n` +
    `  --format <text|json>             输出格式（默认 text）\n` +
    `  --help, -h                       显示帮助\n`
  );
}

function optStr(value: string | boolean | string[] | undefined): string | null {
  return typeof value === "string" ? value : null;
}

function optStrArr(value: string | boolean | string[] | undefined): string[] | null {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return [value];
  return null;
}

function parseIntArg(
  raw: string | null,
  flag: string,
  min: number,
  max?: number,
): { readonly ok: true; readonly data: number | null } | { readonly ok: false; readonly error: string } {
  if (raw === null) return { ok: true, data: null };
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    const range = max !== undefined ? `${min}..${max}` : `>= ${min}`;
    return { ok: false, error: `参数 ${flag} 必须为整数（${range}），收到：${raw}` };
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < min || (max !== undefined && num > max)) {
    const range = max !== undefined ? `${min}..${max}` : `>= ${min}`;
    return { ok: false, error: `参数 ${flag} 超出允许范围（${range}），收到：${raw}` };
  }
  return { ok: true, data: num };
}

export interface ParsedStageVerifyCli {
  readonly stage: VerifyStage;
  readonly projectRoot: string;
  readonly targets: readonly string[] | null;
  readonly requireCurrentFormat: boolean;
  readonly strictPending: boolean;
  readonly module: string | null;
  readonly prdFile: string | null;
  readonly iteration: string | null;
  readonly scopeKind: "baseline" | "delta" | null;
  readonly extraRoutes: string | null;
  readonly roles: string | null;
  readonly routes: string | null;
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
  readonly verbose: boolean;
  readonly format: "text" | "json";
}

export type ParseStageVerifyArgsResult =
  | { readonly ok: true; readonly help: true }
  | { readonly ok: true; readonly help: false; readonly options: ParsedStageVerifyCli }
  | { readonly ok: false; readonly error: string };

export function parseStageVerifyArgs(argv: readonly string[]): ParseStageVerifyArgsResult {
  const parsed = parseStrictArgs({
    args: [...argv],
    options: {
      stage: { type: "string" },
      "project-root": { type: "string" },
      targets: { type: "string", multiple: true },
      "require-current-format": { type: "boolean", default: false },
      "strict-pending": { type: "boolean", default: false },
      module: { type: "string" },
      "prd-file": { type: "string" },
      iteration: { type: "string" },
      "scope-kind": { type: "string" },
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
      verbose: { type: "boolean", default: false },
      format: { type: "string", default: "text" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (!parsed.ok) return { ok: false, error: parsed.message };
  const v = parsed.data.values;
  if (v["help"] === true) return { ok: true, help: true };

  const stageRaw = optStr(v["stage"]);
  if (!stageRaw || !isVerifyStage(stageRaw)) {
    return { ok: false, error: `参数 --stage 必填且仅允许 design|prd|prototype|fix|all，实际为：${stageRaw ?? ""}` };
  }
  const projectRoot = optStr(v["project-root"]);
  if (projectRoot === null) return { ok: false, error: "缺少必填参数 --project-root" };
  const scopeRaw = optStr(v["scope-kind"]);
  if (scopeRaw !== null && scopeRaw !== "baseline" && scopeRaw !== "delta") {
    return { ok: false, error: `参数 --scope-kind 仅允许 baseline 或 delta，实际为：${scopeRaw}` };
  }
  const fmtRaw = optStr(v["format"]) ?? "text";
  if (fmtRaw !== "text" && fmtRaw !== "json") {
    return { ok: false, error: `参数 --format 仅允许 text 或 json，实际为：${fmtRaw}` };
  }
  const concRes = parseIntArg(optStr(v["concurrency"]), "--concurrency", 1, 4);
  if (!concRes.ok) return { ok: false, error: concRes.error };
  const timeoutRes = parseIntArg(optStr(v["timeout-ms"]), "--timeout-ms", 5_000);
  if (!timeoutRes.ok) return { ok: false, error: timeoutRes.error };
  const auditTimeoutRes = parseIntArg(optStr(v["tone-audit-timeout-ms"]), "--tone-audit-timeout-ms", 1);
  if (!auditTimeoutRes.ok) return { ok: false, error: auditTimeoutRes.error };
  const verifyTimeoutRes = parseIntArg(optStr(v["tone-verify-timeout-ms"]), "--tone-verify-timeout-ms", 1);
  if (!verifyTimeoutRes.ok) return { ok: false, error: verifyTimeoutRes.error };

  const csvChecks: ReadonlyArray<readonly [string, string | null]> = [
    ["--role", optStr(v["role"])],
    ["--routes", optStr(v["routes"])],
    ["--extra-routes", optStr(v["extra-routes"])],
  ];
  for (const [flag, raw] of csvChecks) {
    if (raw === null) continue;
    const items = raw.split(",").map((s) => s.trim()).filter(Boolean);
    if (items.length === 0) {
      return { ok: false, error: `参数 ${flag} 不能为空白或仅含逗号；请传入有效列表` };
    }
  }

  return {
    ok: true,
    help: false,
    options: {
      stage: stageRaw,
      projectRoot,
      targets: optStrArr(v["targets"]),
      requireCurrentFormat: v["require-current-format"] === true,
      strictPending: v["strict-pending"] === true,
      module: optStr(v["module"]),
      prdFile: optStr(v["prd-file"]),
      iteration: optStr(v["iteration"]),
      scopeKind: scopeRaw,
      extraRoutes: optStr(v["extra-routes"]),
      roles: optStr(v["role"]),
      routes: optStr(v["routes"]),
      concurrency: concRes.data,
      timeoutMs: timeoutRes.data,
      skipTone: v["skip-tone"] === true,
      toneOnly: v["tone-only"] === true,
      toneAuditTimeoutMs: auditTimeoutRes.data,
      toneVerifyTimeoutMs: verifyTimeoutRes.data,
      prototypeOnly: v["prototype-only"] === true,
      reviewPackDir: optStr(v["review-pack-dir"]),
      allViewports: v["all-viewports"] === true,
      motion: v["motion"] === true,
      allowStaleWarn: v["allow-stale-warn"] === true,
      verbose: v["verbose"] === true,
      format: fmtRaw,
    },
  };
}
