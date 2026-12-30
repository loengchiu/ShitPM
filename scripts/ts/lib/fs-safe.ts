/**
 * UTF-8 安全文件读写、安全切行与 SHA-256 哈希基础工具。
 *
 * 纪律（CODING_STANDARDS §5.1 / §5.2）：
 * - 读取严格按 UTF-8 解码（fatal: true），自动剥离前导 BOM（\uFEFF）；
 * - 写入统一 UTF-8 无 BOM + `\n` 行尾；
 * - 切行统一使用 `text.replace(/\r\n?/g, "\n").split("\n")`，绝不拆分 `\u2028`/`\u2029`。
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Result } from "../ir/ir-v2.ts";

const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

export type FsReadErrorCode = "io_error" | "invalid_utf8" | "invalid_json";

/** 运行时判断值是否为普通对象（排除 null 与数组）。 */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 运行时安全提取 Node errno 错误码，避免 `as NodeJS.ErrnoException` 强转。 */
export function getErrnoCode(err: unknown): string | undefined {
  if (!isPlainRecord(err)) {
    return undefined;
  }
  const code = err["code"];
  return typeof code === "string" ? code : undefined;
}

/** 判断错误是否仅表示路径不存在（ENOENT / ENOTDIR）。 */
export function isMissingPathError(err: unknown): boolean {
  const code = getErrnoCode(err);
  return code === "ENOENT" || code === "ENOTDIR";
}

/** 判断路径是否为普通文件；仅在不存在时返回 false，权限/IO 错显式抛出。 */
export function isFilePath(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch (err) {
    if (isMissingPathError(err)) {
      return false;
    }
    throw err;
  }
}

/** 判断路径是否为目录；仅在不存在时返回 false，权限/IO 错显式抛出。 */
export function isDirPath(dirPath: string): boolean {
  try {
    return statSync(dirPath).isDirectory();
  } catch (err) {
    if (isMissingPathError(err)) {
      return false;
    }
    throw err;
  }
}

/** 剥离字符串开头单个 UTF-8 BOM（\uFEFF）。 */
export function stripBom(text: string): string {
  return text.startsWith("\uFEFF") ? text.slice(1) : text;
}

/** 将 CRLF/CR 行尾统一归一化为 LF（\n），不修改 \u2028/\u2029。 */
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** 安全切行：归一化 CRLF/CR 后按 `\n` 切分，绝不将 `\u2028`/`\u2029` 当作行分隔符。 */
export function splitLines(text: string): string[] {
  return normalizeLineEndings(text).split("\n");
}

/** 将字节数组严格解码为 UTF-8 字符串并剥离前导 BOM。 */
export function decodeUtf8Strict(bytes: Uint8Array): string {
  return stripBom(UTF8_DECODER.decode(bytes));
}

/** 严格读取 UTF-8 文件并自动剥离前导 BOM；非法 UTF-8 或 I/O 失败时抛出异常。 */
export function readUtf8(filePath: string): string {
  const bytes = readFileSync(filePath);
  return decodeUtf8Strict(bytes);
}

/** Fail-closed 读取 UTF-8 文件，返回判别联合而非抛异常。 */
export function readUtf8Safe(filePath: string): Result<string, "io_error" | "invalid_utf8"> {
  let bytes: Buffer;
  try {
    bytes = readFileSync(filePath);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, code: "io_error", message: `无法读取文件 ${filePath}: ${message}` };
  }
  try {
    return { ok: true, data: decodeUtf8Strict(bytes) };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, code: "invalid_utf8", message: `文件不是合法 UTF-8 编码 ${filePath}: ${message}` };
  }
}

/** 以 UTF-8 无 BOM + `\n` 行尾写入文件，必要时创建父目录。 */
export function writeUtf8(filePath: string, content: string): void {
  const normalized = normalizeLineEndings(stripBom(content));
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, normalized, { encoding: "utf8" });
}

/** 计算 UTF-8 文本的 SHA-256 十六进制摘要。 */
export function sha256Text(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** 计算原始字节的 SHA-256 十六进制摘要。 */
export function sha256Bytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** 计算文件原始字节的 SHA-256 十六进制摘要（与 design-index / verify-all 对齐）。 */
export function sha256File(filePath: string): string {
  return sha256Bytes(readFileSync(filePath));
}

/** 计算文件 UTF-8 文本（去前导 BOM）的 SHA-256 摘要（与 shared_md.sha256_file 对齐）。 */
export function sha256FileText(filePath: string): string {
  return sha256Text(readUtf8(filePath));
}

/** Fail-closed 读取并解析 JSON 文件；损坏或非 UTF-8 显式返回错误。 */
export function readJsonFile(filePath: string): Result<unknown, FsReadErrorCode> {
  const textResult = readUtf8Safe(filePath);
  if (!textResult.ok) {
    return textResult;
  }
  try {
    const data: unknown = JSON.parse(textResult.data);
    return { ok: true, data };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, code: "invalid_json", message: `JSON 解析失败 ${filePath}: ${message}` };
  }
}
