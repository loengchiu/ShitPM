/**
 * 设计集清单模块中文别名提取与匹配（自 prd-target.ts 拆分以保持单文件 ≤ 500 行）。
 */

import { basename, extname, resolve } from "node:path";
import { isFilePath, readUtf8Safe, splitLines } from "./fs-safe.ts";
import { DESIGN_ROOT_REL_POSIX, loadDesignManifest, type DesignManifestEntry } from "./manifest.ts";
import { stripHeadingNumber } from "./markdown.ts";
import { resolveWithinRoot } from "./paths.ts";

const H1_RE = /^#\s+(.+)$/;

export interface ModuleAliasEntry {
  readonly id: string;
  readonly module: string;
  readonly path: string;
  readonly aliases: ReadonlySet<string>;
}

export interface ModulePrdAliases {
  readonly matchedEntry: DesignManifestEntry | null;
  readonly targetAliases: ReadonlySet<string>;
  readonly otherAliases: ReadonlySet<string>;
  readonly allModules: readonly ModuleAliasEntry[];
  readonly manifestError: string | null;
}

function normalizeAlias(text: string): string {
  const withoutNum = stripHeadingNumber(text);
  const compact = withoutNum.replace(/\s+/g, "").toLowerCase();
  return compact.replace(/(?:模块设计|模块|设计|管理)$/, "");
}

function extractDesignH1(filePath: string): string {
  const res = readUtf8Safe(filePath);
  if (!res.ok) {
    return "";
  }
  const lines = splitLines(res.data).slice(0, 20);
  for (const line of lines) {
    const m = H1_RE.exec(line.trim());
    if (m && m[1]) {
      return m[1].trim();
    }
  }
  return "";
}

function aliasesForModuleEntry(root: string, entry: DesignManifestEntry): Set<string> {
  const aliases = new Set<string>();
  const addCandidate = (value: string): void => {
    const trimmed = value.trim();
    if (!trimmed) {
      return;
    }
    aliases.add(trimmed);
    const norm = normalizeAlias(trimmed);
    if (norm) {
      aliases.add(norm);
    }
  };
  if (entry.module) {
    addCandidate(entry.module);
  }
  if (entry.path.trim()) {
    const relPath = entry.path.trim();
    const stem = basename(relPath, extname(relPath));
    addCandidate(stem);
    addCandidate(stem.replace(/(?:模块设计|模块|设计)$/, ""));
    const fullCheck = resolveWithinRoot(root, `${DESIGN_ROOT_REL_POSIX}/${relPath}`);
    if (fullCheck.ok && isFilePath(fullCheck.data.absolute)) {
      const h1 = extractDesignH1(fullCheck.data.absolute);
      if (h1) {
        addCandidate(h1);
      }
    }
  }
  return aliases;
}

/** 轻量只读设计集清单，生成目标模块中文别名集与其他模块别名集（复用 manifest.ts 校验）。 */
export function modulePrdAliases(projectRoot: string, moduleName?: string | null): ModulePrdAliases {
  const root = resolve(projectRoot);
  const empty = (manifestError: string | null): ModulePrdAliases => ({
    matchedEntry: null,
    targetAliases: new Set(),
    otherAliases: new Set(),
    allModules: [],
    manifestError,
  });

  const manifestRes = loadDesignManifest(root);
  if (!manifestRes.ok) {
    // 兼容无设计集清单的旧项目；其他任何损坏/越界/结构错一律透出 manifestError
    if (manifestRes.code === "manifest_missing") {
      return empty(null);
    }
    return empty(manifestRes.message);
  }

  const modClean = (moduleName ?? "").trim();
  let matchedEntry: DesignManifestEntry | null = null;
  const targetAliases = new Set<string>();
  const otherAliases = new Set<string>();
  const allModules: ModuleAliasEntry[] = [];

  for (const item of manifestRes.data.files) {
    if (item.type !== "module") {
      continue;
    }
    const entryMod = (item.module ?? "").trim();
    const entryPath = item.path.trim();
    const aliases = aliasesForModuleEntry(root, item);
    allModules.push({
      id: item.id,
      module: entryMod,
      path: entryPath,
      aliases,
    });
    if (modClean && entryMod === modClean) {
      matchedEntry = item;
      for (const a of aliases) {
        targetAliases.add(a);
      }
    } else if (modClean) {
      for (const a of aliases) {
        otherAliases.add(a);
      }
    }
  }

  return {
    matchedEntry,
    targetAliases,
    otherAliases,
    allModules,
    manifestError: null,
  };
}

/** 判断 PRD 标题是否命中给定别名集（保留 `3D`/`5G`/`2024` 前缀，防误剥）。 */
export function titleMatchesAliases(title: string, aliases: ReadonlySet<string>): boolean {
  if (!title || aliases.size === 0) {
    return false;
  }
  const raw = stripHeadingNumber(title);
  const norm = normalizeAlias(raw);
  for (const alias of aliases) {
    if (raw === alias || raw.toLowerCase() === alias.toLowerCase()) {
      return true;
    }
    if (norm && norm === normalizeAlias(alias)) {
      return true;
    }
  }
  return false;
}

/** 当 `--module` 未命中清单 module 键时，格式化可用键提示；清单损坏时 fail-closed 显式提示错误。 */
export function formatModuleKeyHint(projectRoot: string, requested: string): string {
  const info = modulePrdAliases(projectRoot, requested);
  if (info.manifestError) {
    return `清单不可读或已损坏（无法列出可用 module 键）：${info.manifestError}`;
  }
  const pairs = info.allModules
    .filter((m) => m.module)
    .map((m) => `${m.module}（${m.path ? basename(m.path) : m.id}）`);
  if (pairs.length === 0) {
    return "";
  }
  return `清单可用 module 键：${pairs.join("、")}`;
}
