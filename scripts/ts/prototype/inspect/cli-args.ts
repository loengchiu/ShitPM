/**
 * `prototype-inspect` CLI 帮助文本与严格参数解析（4.2.7 T-2 拆分）。
 */

import { parseStrictArgs, requireNonBlankOption } from "../../lib/index.ts";
import type { PlaywrightLookupOptions } from "./playwright-loader-core.ts";
import type { PrototypeInspectOptions } from "./runner-core.ts";
import { normalizeBaseUrl } from "./server-core.ts";

export function formatPrototypeInspectHelp(): string {
  return (
    `用法: node scripts/ts/prototype-inspect.ts [选项]\n\n` +
    `只读巡检 4 项硬底线：全路由与角色切换、运行时错误、Portal 弹层开合、Mark 条件断言。\n` +
    `默认不写任何文件；仅当显式传入 --out-dir 时落盘 report.json，配合非 none 的 --screenshots 时落盘截图。\n\n` +
    `选项:\n` +
    `  --project-root <dir>     项目根目录（默认当前目录，自动定位 <root>/output/prototype）\n` +
    `  --prototype-dir <dir>    显式指定原型目录（优先级高于 --project-root）\n` +
    `  --base-url <url>         复用已启动的本机只读预览服务（仅限 127.0.0.1 / localhost）\n` +
    `  --extra-routes <csv>     额外巡检的路由及参数（与 --routes 取并集，未知路由报 exit=2）\n` +
    `  --module <name>          按模块过滤巡检路由\n` +
    `  --role <csv>             按角色 key 或名称过滤巡检角色（未知角色报 exit=2）\n` +
    `  --routes <csv>           按路由路径过滤巡检范围（未知路由报 exit=2）\n` +
    `  --concurrency <n>        受控并发 worker 数（整数 1..4，默认 1；每 worker 独立 BrowserContext）\n` +
    `  --timeout-ms <n>         整体运行级超时上限（毫秒，整数 >= 5000；超时返 exit=2）\n` +
    `  --out-dir <dir>          显式输出目录：落盘 report.json，并作为截图目录\n` +
    `  --screenshots <mode>     none（默认，只读）| key | issues | all\n` +
    `  --viewport <WxH>         视口尺寸（默认 1440x900）\n` +
    `  --headed                 使用有界面浏览器\n` +
    `  --no-probe-modals        跳过第 3 项 Portal 弹层点击探测\n` +
    `  --help                   显示帮助\n`
  );
}

type ShotMode = "none" | "key" | "issues" | "all";

function parseShotMode(raw: string): ShotMode | null {
  if (raw === "none" || raw === "key" || raw === "issues" || raw === "all") return raw;
  return null;
}

export function parseCsvOption(
  raw: string | boolean | string[] | undefined,
  flag: string,
): { readonly ok: true; readonly data: readonly string[] | null } | { readonly ok: false; readonly error: string } {
  const checked = requireNonBlankOption(raw, flag);
  if (!checked.ok) return { ok: false, error: checked.message };
  if (!checked.data) return { ok: true, data: null };
  const items = [...new Set(checked.data.split(",").map((s) => s.trim()).filter(Boolean))];
  if (items.length === 0) return { ok: false, error: `参数 ${flag} 不能为空列表` };
  return { ok: true, data: items };
}

export function parsePositiveIntOption(
  raw: string | boolean | string[] | undefined,
  flag: string,
  min: number,
  max?: number,
): { readonly ok: true; readonly data: number | null } | { readonly ok: false; readonly error: string } {
  const checked = requireNonBlankOption(raw, flag);
  if (!checked.ok) return { ok: false, error: checked.message };
  if (!checked.data) return { ok: true, data: null };
  if (!/^\d+$/.test(checked.data)) {
    const rangeDesc = max !== undefined ? `${min}..${max}` : `>= ${min}`;
    return { ok: false, error: `参数 ${flag} 必须为整数（${rangeDesc}），收到：${checked.data}` };
  }
  const num = Number(checked.data);
  if (!Number.isSafeInteger(num) || num < min || (max !== undefined && num > max)) {
    const rangeDesc = max !== undefined ? `${min}..${max}` : `>= ${min}`;
    return { ok: false, error: `参数 ${flag} 超出允许范围（${rangeDesc}），收到：${checked.data}` };
  }
  return { ok: true, data: num };
}

export type ParsedPrototypeInspectArgs =
  | { readonly ok: true; readonly help: true }
  | { readonly ok: true; readonly help: false; readonly options: PrototypeInspectOptions }
  | { readonly ok: false; readonly error: string };

export function parsePrototypeInspectArgs(
  argv: readonly string[],
  playwrightLookup: PlaywrightLookupOptions = {},
): ParsedPrototypeInspectArgs {
  const parsed = parseStrictArgs({
    args: [...argv],
    options: {
      "project-root": { type: "string" },
      "prototype-dir": { type: "string" },
      "base-url": { type: "string" },
      "extra-routes": { type: "string" },
      module: { type: "string" },
      role: { type: "string" },
      routes: { type: "string" },
      concurrency: { type: "string" },
      "timeout-ms": { type: "string" },
      "out-dir": { type: "string" },
      screenshots: { type: "string" },
      viewport: { type: "string" },
      headed: { type: "boolean" },
      "no-probe-modals": { type: "boolean" },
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

  const screenshotsRaw = typeof v["screenshots"] === "string" ? v["screenshots"] : "none";
  const screenshots = parseShotMode(screenshotsRaw);
  if (!screenshots) return { ok: false, error: `未知截图策略: ${screenshotsRaw}` };
  const outDir = typeof v["out-dir"] === "string" ? v["out-dir"] : "";
  if (screenshots !== "none" && !outDir) {
    return {
      ok: false,
      error: "--screenshots 非 none 时必须同时指定 --out-dir；默认 --screenshots none 不写任何文件",
    };
  }
  let baseUrl = "";
  if (typeof v["base-url"] === "string") {
    try {
      baseUrl = normalizeBaseUrl(v["base-url"]);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  let viewportWidth = 1440;
  let viewportHeight = 900;
  if (typeof v["viewport"] === "string") {
    const parts = v["viewport"].toLowerCase().split("x").map(Number);
    const w = parts[0];
    const h = parts[1];
    if (w !== undefined && h !== undefined && Number.isFinite(w) && Number.isFinite(h) && w > 300 && h > 300) {
      viewportWidth = w;
      viewportHeight = h;
    }
  }
  const extraRaw = typeof v["extra-routes"] === "string" ? v["extra-routes"] : "";
  const extraRoutes = extraRaw ? extraRaw.split(",").map((s) => s.trim()).filter(Boolean) : [];
  return {
    ok: true,
    help: false,
    options: {
      projectRoot: typeof v["project-root"] === "string" ? v["project-root"] : ".",
      prototypeDir: typeof v["prototype-dir"] === "string" ? v["prototype-dir"] : "",
      baseUrl,
      extraRoutes,
      module: modRes.data ?? null,
      roles: roleRes.data,
      routes: routesRes.data,
      concurrency: concRes.data ?? 1,
      timeoutMs: timeoutRes.data,
      outDir,
      screenshots,
      viewportWidth,
      viewportHeight,
      headed: v["headed"] === true,
      probeModals: v["no-probe-modals"] !== true,
      playwrightLookup,
    },
  };
}
