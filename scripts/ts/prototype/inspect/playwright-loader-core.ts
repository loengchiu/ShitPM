/**
 * 按需动态加载宿主全局或 `PLAYWRIGHT_PATH` 提供的 `playwright` 模块。
 *
 * - 严禁将 `playwright` 写入仓根 `package.json`；
 * - 严禁在本 `*-core.ts` 内读取 `process.env`（由 CLI 入口或调用方显式传入）；
 * - 经运行时类型守卫收窄为最小结构化 `PlaywrightModule` 接口。
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isPlainRecord } from "../../lib/index.ts";

export interface PlaywrightLocator {
  first(): PlaywrightLocator;
  last(): PlaywrightLocator;
  nth(index: number): PlaywrightLocator;
  count(): Promise<number>;
  isVisible(): Promise<boolean>;
  isEnabled(): Promise<boolean>;
  click(options?: { readonly timeout?: number }): Promise<void>;
  textContent(): Promise<string | null>;
  getAttribute(name: string): Promise<string | null>;
  waitFor(options?: { readonly state?: "visible" | "hidden" | "attached" | "detached"; readonly timeout?: number }): Promise<void>;
  locator(selector: string): PlaywrightLocator;
}

export interface PlaywrightDialog {
  accept(): Promise<void>;
}

export interface PlaywrightConsoleMessage {
  type(): string;
  text(): string;
}

export interface PlaywrightRequest {
  url(): string;
}

export interface PlaywrightResponse {
  status(): number;
  url(): string;
}

export interface PlaywrightKeyboard {
  press(key: string): Promise<void>;
}

export interface PlaywrightPage {
  readonly keyboard: PlaywrightKeyboard;
  url(): string;
  on(event: "console", listener: (msg: PlaywrightConsoleMessage) => void): void;
  on(event: "pageerror", listener: (err: Error) => void): void;
  on(event: "request", listener: (req: PlaywrightRequest) => void): void;
  on(event: "response", listener: (res: PlaywrightResponse) => void): void;
  on(event: "dialog", listener: (dialog: PlaywrightDialog) => void): void;
  off(event: "console", listener: (msg: PlaywrightConsoleMessage) => void): void;
  off(event: "pageerror", listener: (err: Error) => void): void;
  off(event: "request", listener: (req: PlaywrightRequest) => void): void;
  off(event: "response", listener: (res: PlaywrightResponse) => void): void;
  off(event: "dialog", listener: (dialog: PlaywrightDialog) => void): void;
  goto(url: string, options?: { readonly waitUntil?: "load" | "domcontentloaded" | "networkidle"; readonly timeout?: number }): Promise<unknown>;
  evaluate<R>(fn: () => R | Promise<R>): Promise<R>;
  evaluate<A, R>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
  waitForFunction<A>(fn: (arg: A) => boolean, arg: A, options?: { readonly timeout?: number }): Promise<unknown>;
  waitForFunction(fn: () => boolean, arg: null, options?: { readonly timeout?: number }): Promise<unknown>;
  waitForSelector(selector: string, options?: { readonly timeout?: number }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  locator(selector: string): PlaywrightLocator;
  screenshot(options: { readonly path: string; readonly fullPage?: boolean }): Promise<unknown>;
}

export interface PlaywrightContext {
  newPage(): Promise<PlaywrightPage>;
  close(): Promise<void>;
}

export interface PlaywrightBrowser {
  newContext(options?: { readonly viewport?: { readonly width: number; readonly height: number } }): Promise<PlaywrightContext>;
  close(): Promise<void>;
}

export interface PlaywrightModule {
  readonly chromium: {
    launch(options?: { readonly headless?: boolean }): Promise<PlaywrightBrowser>;
  };
}

export interface PlaywrightLookupOptions {
  readonly playwrightPath?: string;
  readonly appData?: string;
}

function isPlaywrightModule(value: unknown): value is PlaywrightModule {
  if (!isPlainRecord(value)) return false;
  const chromium = value["chromium"];
  if (!isPlainRecord(chromium)) return false;
  return typeof chromium["launch"] === "function";
}

function candidatePaths(options: PlaywrightLookupOptions): string[] {
  const candidates: string[] = [];
  if (options.playwrightPath) candidates.push(options.playwrightPath);
  if (options.appData) {
    candidates.push(join(options.appData, "npm", "node_modules", "playwright", "index.mjs"));
  }
  const npmRes = spawnSync("npm", ["root", "-g"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 5_000,
  });
  if (npmRes.error === undefined && npmRes.status === 0) {
    const globalRoot = (npmRes.stdout ?? "").trim();
    if (globalRoot) {
      candidates.push(join(globalRoot, "playwright", "index.mjs"));
      candidates.push(join(globalRoot, "playwright-core", "index.mjs"));
    }
  }
  return candidates;
}

export async function loadPlaywright(options: PlaywrightLookupOptions = {}): Promise<PlaywrightModule> {
  const bareSpecifier = "playwright";
  const attemptErrors: string[] = [];
  try {
    const loaded: unknown = await import(bareSpecifier);
    if (isPlaywrightModule(loaded)) return loaded;
  } catch (err) {
    attemptErrors.push(err instanceof Error ? err.message : String(err));
  }
  for (const candidate of candidatePaths(options)) {
    if (!candidate || !existsSync(candidate)) continue;
    const loaded: unknown = await import(pathToFileURL(candidate).href);
    if (isPlaywrightModule(loaded)) return loaded;
  }
  const detail = attemptErrors.length > 0 ? `（裸导入失败：${attemptErrors[0]}）` : "";
  throw new Error(`未找到 Node playwright 模块，请安装全局 playwright 或设置 PLAYWRIGHT_PATH${detail}`);
}
