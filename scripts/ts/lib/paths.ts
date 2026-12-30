/**
 * 跨平台路径归一化、根目录防穿越校验与 NTFS junction 安全辅助工具。
 *
 * 纪律（CODING_STANDARDS §5.3 / §5.4）：
 * - 路径比较或哈希建键前统一经 `toPosixPath()` 转换为 `/`；
 * - 用户/配置路径统一经 `resolveWithinRoot()` 校验：拦截盘符相对路径、控制字符、
 *   `..` 分段穿越，并用 `path.resolve` + `fs.realpathSync` 双校验防符号链接/junction 越界；
 * - 清理含 junction/软链的临时目录时，绝不递归进入链接目标。
 */

import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { Result } from "../ir/ir-v2.ts";
import { getErrnoCode, isMissingPathError } from "./fs-safe.ts";

export type PathErrorCode =
  | "empty_path"
  | "control_char"
  | "drive_relative"
  | "traversal_segment"
  | "outside_root"
  | "root_not_allowed"
  | "realpath_error";

export interface ResolvedWithinRoot {
  readonly absolute: string;
  readonly relativePosix: string;
}

export interface ResolveWithinRootOptions {
  /** 是否允许结果等于根目录本身，默认 false。 */
  readonly allowRoot?: boolean;
  /** 是否在解析后执行 realpath 越界复核，默认 true。 */
  readonly checkRealpath?: boolean;
  /** 是否直接拦截任何 `..` 路径分段，默认 true。 */
  readonly rejectTraversal?: boolean;
}

const WINDOWS_DRIVE_RELATIVE_RE = /^[A-Za-z]:(?![/\\])/;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

/** 将任意路径分隔符统一转换为 POSIX `/`（不改变盘符大小写）。 */
export function toPosixPath(value: string): string {
  return value.replaceAll("\\", "/");
}

/** 判断是否为 Windows 盘符相对路径（如 `C:foo/bar`）。 */
export function isWindowsDriveRelative(raw: string): boolean {
  return WINDOWS_DRIVE_RELATIVE_RE.test(raw);
}

/** 判断字符串是否包含 ASCII 控制字符（含 NUL）。 */
export function hasControlChars(raw: string): boolean {
  return CONTROL_CHAR_RE.test(raw);
}

/** 判断路径任一分段是否为 `..`（同时兼容 `/` 与 `\` 分隔符）。 */
export function hasTraversalSegment(raw: string): boolean {
  return raw.split(/[/\\]/).some((seg) => seg === "..");
}

/** 判断 `targetResolved` 是否位于 `rootResolved` 之内（含相等）。 */
export function isSubPath(rootResolved: string, targetResolved: string): boolean {
  const rel = relative(rootResolved, targetResolved);
  if (rel === "") {
    return true;
  }
  if (rel === ".." || rel.startsWith("../") || rel.startsWith("..\\")) {
    return false;
  }
  return !isAbsolute(rel);
}

export function resolveRealpathNearestExisting(target: string): string {
  const missingSegments: string[] = [];
  let cursor = resolve(target);
  while (true) {
    try {
      const realCursor = realpathSync(cursor);
      return missingSegments.length === 0
        ? realCursor
        : resolve(realCursor, ...missingSegments.reverse());
    } catch (err) {
      if (!isMissingPathError(err)) {
        throw err;
      }
      const parent = dirname(cursor);
      if (parent === cursor) {
        return resolve(target);
      }
      const seg = relative(parent, cursor);
      if (seg) {
        missingSegments.push(seg);
      }
      cursor = parent;
    }
  }
}

/**
 * 校验并解析 `raw` 到 `root` 目录以内（Fail-Closed）。
 *
 * 拦截：空字符串、控制字符、Windows 盘符相对路径（`C:rel`）、`..` 穿越分段，
 * 以及通过 `resolve` 或符号链接/NTFS junction `realpath` 逃逸出 `root` 的路径。
 */
export function resolveWithinRoot(
  root: string,
  raw: string,
  options: ResolveWithinRootOptions = {},
): Result<ResolvedWithinRoot, PathErrorCode> {
  const allowRoot = options.allowRoot ?? false;
  const checkRealpath = options.checkRealpath ?? true;
  const rejectTraversal = options.rejectTraversal ?? true;

  if (typeof raw !== "string" || raw.trim() === "") {
    return { ok: false, code: "empty_path", message: "路径不能为空" };
  }
  if (hasControlChars(raw)) {
    return { ok: false, code: "control_char", message: `路径包含非法控制字符: ${JSON.stringify(raw)}` };
  }
  const trimmed = raw.trim();
  if (isWindowsDriveRelative(trimmed)) {
    return { ok: false, code: "drive_relative", message: `禁止使用 Windows 盘符相对路径: ${trimmed}` };
  }
  if (rejectTraversal && hasTraversalSegment(trimmed)) {
    return { ok: false, code: "traversal_segment", message: `路径包含非法穿越分段 '..': ${trimmed}` };
  }

  const rootResolved = resolve(root);
  const candidate = resolve(rootResolved, trimmed);
  if (!isSubPath(rootResolved, candidate)) {
    return { ok: false, code: "outside_root", message: `路径越界超出根目录: ${trimmed}` };
  }

  const relLogical = toPosixPath(relative(rootResolved, candidate));
  if (!allowRoot && (relLogical === "" || relLogical === ".")) {
    return { ok: false, code: "root_not_allowed", message: `路径不能指向根目录本身: ${trimmed}` };
  }

  if (checkRealpath) {
    try {
      const realRoot = realpathSync(rootResolved);
      const realCandidate = resolveRealpathNearestExisting(candidate);
      if (!isSubPath(realRoot, realCandidate)) {
        return {
          ok: false,
          code: "outside_root",
          message: `路径经符号链接或目录联接越界超出根目录: ${trimmed}`,
        };
      }
      const relReal = toPosixPath(relative(realRoot, realCandidate));
      if (!allowRoot && (relReal === "" || relReal === ".")) {
        return { ok: false, code: "root_not_allowed", message: `路径经解析指向根目录本身: ${trimmed}` };
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return { ok: false, code: "realpath_error", message: `无法校验真实路径 ${trimmed}: ${detail}` };
    }
  }

  return {
    ok: true,
    data: {
      absolute: candidate,
      relativePosix: relLogical === "" ? "." : relLogical,
    },
  };
}

/** 校验单一路径分段（如 `--module` 或 `--iteration`）不包含分隔符或穿越符。 */
export function validatePathSegment(value: string, label: string): Result<string, PathErrorCode> {
  if (typeof value !== "string" || value.trim() === "") {
    return { ok: false, code: "empty_path", message: `${label} 不能为空` };
  }
  if (hasControlChars(value)) {
    return { ok: false, code: "control_char", message: `${label} 包含非法控制字符` };
  }
  const trimmed = value.trim();
  if (isWindowsDriveRelative(trimmed)) {
    return { ok: false, code: "drive_relative", message: `${label} 包含非法盘符前缀：${value}` };
  }
  if (
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..") ||
    trimmed === "."
  ) {
    return { ok: false, code: "traversal_segment", message: `${label} 包含非法路径字符：${value}` };
  }
  return { ok: true, data: trimmed };
}

/** 判断路径本身是否为符号链接或 Windows NTFS 目录联接（junction），不跟随目标。 */
export function isJunctionOrSymlink(targetPath: string): boolean {
  try {
    return lstatSync(targetPath).isSymbolicLink();
  } catch (err) {
    if (isMissingPathError(err)) {
      return false;
    }
    throw err;
  }
}

/** 仅解除符号链接或 NTFS junction 本身，绝不进入链接目标删除源内容。 */
export function removeLinkSafe(linkPath: string): void {
  try {
    if (process.platform === "win32") {
      try {
        rmdirSync(linkPath);
        return;
      } catch (err) {
        const code = getErrnoCode(err);
        if (code === "ENOENT") {
          try {
            lstatSync(linkPath);
          } catch (lstatErr) {
            if (isMissingPathError(lstatErr)) {
              return;
            }
            throw lstatErr;
          }
          unlinkSync(linkPath);
          return;
        }
        if (code === "ENOTDIR" || code === "EINVAL" || code === "EISDIR") {
          unlinkSync(linkPath);
          return;
        }
        throw err;
      }
    }
    unlinkSync(linkPath);
  } catch (err) {
    if (isMissingPathError(err)) {
      return;
    }
    throw err;
  }
}

/** 安全递归清理目录树：先解除符号链接/NTFS junction 本身，再删普通文件与空目录。 */
export function cleanTreeSafe(targetPath: string): void {
  if (isJunctionOrSymlink(targetPath)) {
    removeLinkSafe(targetPath);
    return;
  }
  let stat: ReturnType<typeof lstatSync>;
  try {
    stat = lstatSync(targetPath);
  } catch (err) {
    if (isMissingPathError(err)) {
      return;
    }
    throw err;
  }
  if (stat.isDirectory()) {
    for (const entry of readdirSync(targetPath)) {
      cleanTreeSafe(join(targetPath, entry));
    }
    rmdirSync(targetPath);
    return;
  }
  unlinkSync(targetPath);
}

export interface MklinkResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: Error;
}

export function runWindowsMklinkJunction(linkPath: string, targetPath: string): MklinkResult {
  const result = spawnSync("cmd", ["/c", "mklink", "/J", resolve(linkPath), resolve(targetPath)], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 15_000,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    ...(result.error ? { error: result.error } : {}),
  };
}

/**
 * 为只读目录创建 Windows NTFS junction 或 POSIX 目录软链。
 * 失败返回 false，由调用方决定是否降级拷贝。
 */
export function createJunctionOrSymlink(srcDir: string, dstDir: string): boolean {
  const srcResolved = resolve(srcDir);
  if (!existsSync(srcResolved) || existsSync(dstDir) || isJunctionOrSymlink(dstDir)) {
    return false;
  }
  mkdirSync(dirname(dstDir), { recursive: true });
  if (process.platform === "win32") {
    const result = runWindowsMklinkJunction(dstDir, srcResolved);
    return result.status === 0 && existsSync(dstDir);
  }
  try {
    symlinkSync(srcResolved, resolve(dstDir), "dir");
    return true;
  } catch (err) {
    const code = getErrnoCode(err);
    if (code === "EEXIST" || code === "ENOSYS" || code === "ENOTSUP" || code === "EXDEV") {
      return false;
    }
    throw err;
  }
}
