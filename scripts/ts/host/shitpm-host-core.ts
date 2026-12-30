/**
 * 5 大宿主 junction 映射、精确 ownership 校验、旧 10-Skill 升级清理与全局规则管理核心
 * （迁自 scripts/python/shitpm-host.py）。
 *
 * 有意编码收敛（CODING_STANDARDS §5.1）：
 * - 写入宿主规则文件统一采用 UTF-8 无 BOM + `\n` 行尾（替代旧 `utf-8-sig` + `\r\n`）；
 * - 读取仍经 `readUtf8` 自动剥离前导 BOM。
 * - 所有外部 `cmd /c mklink /J` 调用显式传 `stdio: ["ignore", "pipe", "pipe"]` 与超时。
 */

import { existsSync, mkdirSync, readlinkSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, normalize, resolve } from "node:path";
import {
  getErrnoCode,
  isJunctionOrSymlink,
  readUtf8,
  removeLinkSafe,
  resolveRealpathNearestExisting,
  runWindowsMklinkJunction,
  toPosixPath,
  writeUtf8,
} from "../lib/index.ts";

export const REPO_ROOT = resolve(import.meta.dirname, "..", "..", "..");
export const USER_HOME = homedir();
export const START_MARKER = "<!-- SHITPM GLOBAL RULES START -->" as const;
export const END_MARKER = "<!-- SHITPM GLOBAL RULES END -->" as const;
export const BUNDLE_NAME = "shitpm" as const;

export const HOSTS = ["agents", "codex", "trae-cn", "claude-code", "workbuddy"] as const;
export type HostName = (typeof HOSTS)[number];

export const SKILL_NAMES = [
  "spm-start",
  "spm-design",
  "spm-build",
  "spm-review",
  "spm-fix",
] as const;

export const LEGACY_SKILL_NAMES = [
  "spm-align",
  "spm-design-review",
  "spm-prd",
  "spm-prd-review",
  "spm-prototype",
  "spm-prototype-mark",
  "spm-prototype-review",
] as const;

export const ALL_MANAGED_SKILL_NAMES = [...SKILL_NAMES, ...LEGACY_SKILL_NAMES] as const;

export interface HostToolError extends Error { readonly isToolError: true; }
export const makeHostToolError = (msg: string): HostToolError =>
  Object.assign(new Error(msg), { isToolError: true as const });
export const isHostToolError = (err: unknown): err is HostToolError =>
  err instanceof Error && "isToolError" in err && err.isToolError === true;

export interface HostEnv {
  readonly repoRoot?: string;
  readonly userHome?: string;
  readonly warn?: (message: string) => void;
  readonly removeLink?: (linkPath: string) => void;
  readonly readLink?: (linkPath: string) => string;
}

export const isHostName = (value: string): value is HostName => (HOSTS as readonly string[]).includes(value);
const getRepoRoot = (env?: HostEnv): string => resolve(env?.repoRoot ?? REPO_ROOT);
const getUserHome = (env?: HostEnv): string => resolve(env?.userHome ?? USER_HOME);
const emitWarning = (message: string, env?: HostEnv): void => { env?.warn?.(message); };

function doRemoveLink(linkPath: string, env?: HostEnv): void {
  const remover = env?.removeLink ?? removeLinkSafe;
  remover(linkPath);
}

export function hostBase(host: HostName, hostDir?: string | null, env?: HostEnv): string {
  if (hostDir) {
    return resolve(hostDir);
  }
  const home = getUserHome(env);
  switch (host) {
    case "agents":
      return join(home, ".agents");
    case "codex":
      return join(home, ".codex");
    case "claude-code":
      return join(home, ".claude");
    case "trae-cn":
      return join(home, ".trae-cn");
    case "workbuddy":
      return join(home, ".workbuddy");
  }
}

export function hostBundle(host: HostName, hostDir?: string | null, env?: HostEnv): string {
  return join(hostBase(host, hostDir, env), BUNDLE_NAME);
}

function ensureDir(dirPath: string): void {
  try {
    mkdirSync(dirPath, { recursive: true });
  } catch (err) {
    throw makeHostToolError(`无法创建宿主目录 ${dirPath}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function existsOrLink(targetPath: string): boolean {
  return existsSync(targetPath) || isJunctionOrSymlink(targetPath);
}

export function readLinkTarget(targetPath: string, env?: HostEnv): string | null {
  if (!env?.readLink && !isJunctionOrSymlink(targetPath)) return null;
  let raw: string;
  try {
    raw = env?.readLink ? env.readLink(targetPath) : readlinkSync(targetPath, "utf8");
  } catch (err) {
    const code = getErrnoCode(err);
    if (code === "ENOENT" || code === "EINVAL" || code === "ENOTDIR") return null;
    throw makeHostToolError(`无法读取链接目标 ${targetPath}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (raw.startsWith("\\\\?\\")) raw = raw.slice(4);
  if (!isAbsolute(raw)) raw = join(dirname(targetPath), raw);
  return resolve(raw);
}

/** 复用 `lib/paths.ts` 统一实现：解析既有祖先的 realpath，兼容断链且非 ENOENT/ENOTDIR 错误显式抛出。 */
function normalizedForCompare(targetPath: string): string {
  const norm = normalize(resolveRealpathNearestExisting(targetPath)).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? norm.toLowerCase() : norm;
}

export function isShitpmTarget(
  target: string | null,
  skillName?: string | null,
  env?: HostEnv,
): boolean {
  if (!target) {
    return false;
  }
  const repoRoot = getRepoRoot(env);
  const expected = skillName ? join(repoRoot, "skills", skillName) : repoRoot;
  return normalizedForCompare(target) === normalizedForCompare(expected);
}

function removeShitpmLink(
  linkPath: string,
  label: string,
  skillName: string | null | undefined,
  env?: HostEnv,
): boolean {
  if (!existsOrLink(linkPath)) {
    return true;
  }
  const target = readLinkTarget(linkPath, env);
  if (!target || !isShitpmTarget(target, skillName, env)) {
    emitWarning(
      `${label}: 已存在但不是 ShitPM ${skillName ? "Skill" : "bundle"} 链接，保留原路径: ${linkPath}`,
      env,
    );
    return false;
  }
  try {
    doRemoveLink(linkPath, env);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    emitWarning(`${label}: 删除旧链接失败，保留原路径: ${linkPath}: ${detail}`, env);
    return false;
  }
  return true;
}

export function ensureJunction(
  linkPath: string,
  targetPath: string,
  options: { readonly label: string; readonly skillName?: string | null },
  env?: HostEnv,
): boolean {
  if (existsOrLink(linkPath)) {
    const target = readLinkTarget(linkPath, env);
    if (!target || !isShitpmTarget(target, options.skillName, env)) {
      emitWarning(`${options.label}: 已存在但不是 ShitPM 管理的链接，保留原路径: ${linkPath}`, env);
      return false;
    }
    try {
      doRemoveLink(linkPath, env);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      emitWarning(`${options.label}: 删除旧链接失败，保留原路径: ${linkPath}: ${detail}`, env);
      return false;
    }
  }
  ensureDir(dirname(linkPath));
  const result = runWindowsMklinkJunction(linkPath, targetPath);
  if (result.error) {
    throw makeHostToolError(`failed to create junction: ${linkPath} -> ${targetPath}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw makeHostToolError(`failed to create junction: ${linkPath} -> ${targetPath}: ${result.stderr + result.stdout}`.trim());
  }
  return true;
}

export function readText(filePath: string): string {
  return readUtf8(filePath);
}

/** 统一写入 UTF-8 无 BOM + `\n` 行尾（有意收敛替代旧 `utf-8-sig` + `\r\n`）。 */
export function writeText(filePath: string, content: string): void {
  writeUtf8(filePath, content);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function upsertBlock(filePath: string, block: string): void {
  const existing = existsSync(filePath) ? readText(filePath) : "";
  const pattern = new RegExp(`${escapeRegExp(START_MARKER)}[\\s\\S]*?${escapeRegExp(END_MARKER)}`);
  let updated: string;
  if (pattern.test(existing)) {
    updated = existing.replace(pattern, () => block);
  } else if (existing.trim()) {
    updated = `${existing.trimEnd()}\n\n${block}`;
  } else {
    updated = block;
  }
  writeText(filePath, updated);
}

export function removeBlock(filePath: string): void {
  if (!existsSync(filePath)) {
    return;
  }
  const existing = readText(filePath);
  const pattern = new RegExp(
    `\\r?\\n?${escapeRegExp(START_MARKER)}[\\s\\S]*?${escapeRegExp(END_MARKER)}\\r?\\n?`,
  );
  const updated = existing.replace(pattern, "").trim();
  writeText(filePath, updated ? `${updated}\n` : "");
}

// ── bundle 映射 ──────────────────────────────────────────────

export function writeBundleMapping(host: HostName, hostDir?: string | null, env?: HostEnv): boolean {
  return ensureJunction(
    hostBundle(host, hostDir, env),
    getRepoRoot(env),
    { label: "bundle", skillName: null },
    env,
  );
}

export function verifyBundleMapping(host: HostName, hostDir?: string | null, env?: HostEnv): void {
  const path = hostBundle(host, hostDir, env);
  if (!existsSync(path)) {
    throw new Error(`bundle mapping missing: ${path}`);
  }
  if (!existsSync(join(path, "README.md")) || !existsSync(join(path, "skills"))) {
    throw new Error(`bundle mapping target wrong: ${path}`);
  }
}

export function removeBundleMapping(host: HostName, hostDir?: string | null, env?: HostEnv): void {
  const path = hostBundle(host, hostDir, env);
  removeShitpmLink(path, "bundle", null, env);
}

// ── skill 映射 ───────────────────────────────────────────────

export function writeSkillMappings(
  host: HostName,
  hostDir?: string | null,
  env?: HostEnv,
): Set<string> {
  const bundleSkills = join(hostBundle(host, hostDir, env), "skills");
  const skillsRoot = join(hostBase(host, hostDir, env), "skills");
  ensureDir(skillsRoot);
  const preserved = new Set<string>();
  for (const skillName of SKILL_NAMES) {
    const targetDir = join(skillsRoot, skillName);
    const created = ensureJunction(
      targetDir,
      join(bundleSkills, skillName),
      { label: `skill:${skillName}`, skillName },
      env,
    );
    if (!created) {
      preserved.add(skillName);
    }
  }
  for (const legacyName of LEGACY_SKILL_NAMES) {
    removeShitpmLink(
      join(skillsRoot, legacyName),
      `legacy-skill:${legacyName}`,
      legacyName,
      env,
    );
  }
  return preserved;
}

export function verifySkillMappings(
  host: HostName,
  hostDir?: string | null,
  skip?: ReadonlySet<string> | null,
  env?: HostEnv,
): void {
  const skillsRoot = join(hostBase(host, hostDir, env), "skills");
  for (const skillName of SKILL_NAMES) {
    if (skip?.has(skillName)) {
      continue;
    }
    const skillMd = join(skillsRoot, skillName, "SKILL.md");
    if (!existsSync(skillMd)) {
      throw new Error(`skill mapping missing: ${skillMd}`);
    }
  }
  for (const legacyName of LEGACY_SKILL_NAMES) {
    const legacyPath = join(skillsRoot, legacyName);
    const target = readLinkTarget(legacyPath, env);
    if (target && isShitpmTarget(target, legacyName, env)) {
      throw new Error(
        `legacy skill mapping still points to ShitPM: ${legacyPath}; run install to clean it before verify`,
      );
    }
  }
}

export function removeSkillMappings(host: HostName, hostDir?: string | null, env?: HostEnv): void {
  const skillsRoot = join(hostBase(host, hostDir, env), "skills");
  for (const name of ALL_MANAGED_SKILL_NAMES) {
    removeShitpmLink(join(skillsRoot, name), `skill:${name}`, name, env);
  }
}

// ── 全局规则 ─────────────────────────────────────────────────

function globalRuleTarget(host: HostName, hostDir?: string | null, env?: HostEnv): string {
  const base = hostBase(host, hostDir, env);
  switch (host) {
    case "agents":
    case "codex":
      return join(base, "AGENTS.md");
    case "claude-code":
      return join(base, "CLAUDE.md");
    case "trae-cn":
      return join(base, "rules", "shitpm-global.md");
    case "workbuddy":
      return join(base, "MEMORY.md");
  }
}

export function writeGlobalRules(host: HostName, hostDir?: string | null, env?: HostEnv): void {
  const bundleRootPosix = toPosixPath(getRepoRoot(env));
  const block = [START_MARKER, `ShitPM bundle root: ${bundleRootPosix}`, END_MARKER].join("\n");
  const target = globalRuleTarget(host, hostDir, env);
  switch (host) {
    case "claude-code":
    case "codex":
    case "agents":
      upsertBlock(target, block);
      return;
    case "trae-cn": {
      const content = ["---", "alwaysApply: true", "---", `ShitPM bundle root: ${bundleRootPosix}`].join("\n");
      writeText(target, content);
      return;
    }
    case "workbuddy": {
      const content = `${block}\n- 禁止使用 PS1/PowerShell 脚本，可用 js/sh/py 代替`;
      upsertBlock(target, content);
      return;
    }
  }
}

export function verifyGlobalRules(host: HostName, hostDir?: string | null, env?: HostEnv): void {
  const target = globalRuleTarget(host, hostDir, env);
  if (!existsSync(target)) {
    throw new Error(`global rules missing: ${target}`);
  }
  const content = readText(target);
  if (!content.includes("ShitPM bundle root:") && !content.includes("ShitPM 插件")) {
    throw new Error(`global rules missing ShitPM block: ${target}`);
  }
  const repoRoot = getRepoRoot(env);
  const bundlePath = hostBundle(host, hostDir, env);
  const refs = [
    toPosixPath(repoRoot),
    repoRoot,
    toPosixPath(bundlePath),
    bundlePath,
  ];
  if (!refs.some((ref) => content.includes(ref))) {
    throw new Error(`global rules missing bundle ref: ${target}`);
  }
}

export function removeGlobalRules(host: HostName, hostDir?: string | null, env?: HostEnv): void {
  const target = globalRuleTarget(host, hostDir, env);
  if (host === "trae-cn") {
    if (existsSync(target)) {
      unlinkSync(target);
    }
    return;
  }
  removeBlock(target);
}

// ── 命令 ─────────────────────────────────────────────────────

export function cmdInstall(host: HostName, hostDir?: string | null, env?: HostEnv): string {
  const bundleOk = writeBundleMapping(host, hostDir, env);
  let preserved: Set<string>;
  if (bundleOk) {
    preserved = writeSkillMappings(host, hostDir, env);
  } else {
    preserved = new Set(SKILL_NAMES);
    emitWarning("bundle: 未写入 ShitPM bundle 链接，跳过 Skill 映射重建", env);
  }
  writeGlobalRules(host, hostDir, env);
  if (bundleOk) {
    verifyBundleMapping(host, hostDir, env);
  }
  verifySkillMappings(host, hostDir, preserved, env);
  verifyGlobalRules(host, hostDir, env);
  return "shitpm-install:ok";
}

export function cmdVerify(host: HostName, hostDir?: string | null, env?: HostEnv): string {
  verifyBundleMapping(host, hostDir, env);
  verifySkillMappings(host, hostDir, null, env);
  verifyGlobalRules(host, hostDir, env);
  return "shitpm-verify:ok";
}

export function cmdRemove(host: HostName, hostDir?: string | null, env?: HostEnv): string {
  removeGlobalRules(host, hostDir, env);
  removeSkillMappings(host, hostDir, env);
  removeBundleMapping(host, hostDir, env);
  return "shitpm-remove:ok";
}
