/**
 * 统一 CLI 参数解析、输出通道隔离与退出码契约（CODING_STANDARDS §4）。
 *
 * - 统一基于 `node:util` `parseArgs({ strict: true })`，未知选项/缺值/空白参数报 exit 2；
 * - 退出码严格遵循 `2 > 1 > 0`；
 * - stdout 与 stderr 严格分离。
 */

import { parseArgs } from "node:util";
import type { Result } from "../ir/ir-v2.ts";
import { isPlainRecord } from "./fs-safe.ts";

export type ExitCode = 0 | 1 | 2;

export type CliOptionSpec = {
  readonly type: "boolean" | "string";
  readonly short?: string;
  readonly multiple?: boolean;
  readonly default?: string | boolean | string[];
};

export type CliParseOptions<T extends Record<string, CliOptionSpec>> = {
  readonly args: readonly string[];
  readonly options: T;
  readonly allowPositionals?: boolean;
};

export type ParsedCliArgs = {
  readonly values: Readonly<Record<string, string | boolean | string[] | undefined>>;
  readonly positionals: readonly string[];
};

function isCliOptionValue(value: unknown): value is string | boolean | string[] | undefined {
  if (value === undefined || typeof value === "string" || typeof value === "boolean") {
    return true;
  }
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function narrowParsedValues(
  raw: unknown,
): Result<Readonly<Record<string, string | boolean | string[] | undefined>>, "invalid_args"> {
  if (!isPlainRecord(raw)) {
    return { ok: false, code: "invalid_args", message: "参数解析结果结构异常" };
  }
  const narrowed: Record<string, string | boolean | string[] | undefined> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!isCliOptionValue(value)) {
      return { ok: false, code: "invalid_args", message: `参数 --${key} 值类型无效` };
    }
    narrowed[key] = value;
  }
  return { ok: true, data: narrowed };
}

/** 严格解析 CLI 参数；捕获 `ERR_PARSE_ARGS_*` 并返回明确中文错误。 */
export function parseStrictArgs<T extends Record<string, CliOptionSpec>>(
  config: CliParseOptions<T>,
): Result<ParsedCliArgs, "invalid_args"> {
  try {
    const parsed = parseArgs({
      args: [...config.args],
      options: config.options,
      strict: true,
      allowPositionals: config.allowPositionals ?? false,
    });
    const valuesRes = narrowParsedValues(parsed.values);
    if (!valuesRes.ok) {
      return valuesRes;
    }
    return {
      ok: true,
      data: {
        values: valuesRes.data,
        positionals: parsed.positionals,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      code: "invalid_args",
      message: `参数错误：${message}`,
    };
  }
}

/** 校验可选字符串参数：若显式传入则禁止为空或纯空白。 */
export function requireNonBlankOption(
  value: string | boolean | string[] | undefined,
  flagName: string,
): Result<string | undefined, "invalid_args"> {
  if (value === undefined) {
    return { ok: true, data: undefined };
  }
  if (typeof value !== "string") {
    return { ok: false, code: "invalid_args", message: `参数 ${flagName} 必须为字符串` };
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return { ok: false, code: "invalid_args", message: `参数 ${flagName} 不能为空白` };
  }
  return { ok: true, data: trimmed };
}

/** 按仓级硬契约解析退出码：`2（工具/参数/配置故障）> 1（业务 red/失败）> 0（通过）`。 */
export function resolveExitCode(state: {
  readonly hasToolError?: boolean;
  readonly hasBusinessFailure?: boolean;
}): ExitCode {
  if (state.hasToolError) {
    return 2;
  }
  if (state.hasBusinessFailure) {
    return 1;
  }
  return 0;
}

/** 向 stdout 写入纯净 UTF-8 JSON（不混入任何调试文本）。 */
export function writeJsonStdout(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

/** 向 stderr 写入人类可读摘要或错误文本。 */
export function writeStderr(message: string): void {
  const line = message.endsWith("\n") ? message : `${message}\n`;
  process.stderr.write(line);
}
