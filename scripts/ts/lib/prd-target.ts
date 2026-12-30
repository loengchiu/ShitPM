/**
 * PRD 分模块 × 分迭代统一目标解析与槽位隔离公共模块。
 *
 * 完整迁移自 scripts/python/prd_target.py，并修复第 2 批公共解析器缺陷：
 * 1. `.workflow/provenance/prd.json` 损坏/非 UTF-8/结构非法时 Fail-Closed 报错（不再静默降级空数组）；
 * 2. `--module` 未命中 provenance 时同时探测 `output/prd/modules/<mod>-prd.md` 与平铺 `output/prd/<mod>-prd.md`；
 * 3. 模块别名归一化复用 `stripHeadingNumber`，不再误剥 `3D`/`5G`/`2024` 数字前缀；
 * 4. 全部路径归一化经 `resolveWithinRoot` 双重防穿越校验。
 */

import { existsSync, readdirSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import type { Result } from "../ir/ir-v2.ts";
import { isDirPath, isFilePath, isPlainRecord, readJsonFile, sha256Text } from "./fs-safe.ts";
import {
  resolveWithinRoot,
  toPosixPath,
  validatePathSegment,
  type PathErrorCode,
} from "./paths.ts";

export {
  formatModuleKeyHint,
  modulePrdAliases,
  titleMatchesAliases,
  type ModuleAliasEntry,
  type ModulePrdAliases,
} from "./prd-target-aliases.ts";

export const DEFAULT_PRD_POSIX = "output/prd/prd.md" as const;
export const DEFAULT_MANIFEST_POSIX = ".workflow/runtime/scaffold/prd-scaffold-manifest.json" as const;
export const DEFAULT_SLOTS_POSIX = ".workflow/runtime/scaffold/prd-slots" as const;
export const PRD_PROVENANCE_POSIX = ".workflow/provenance/prd.json" as const;

export const VALID_SCOPE_KINDS = ["baseline", "delta"] as const;
export type ScopeKind = (typeof VALID_SCOPE_KINDS)[number];

const EXCLUDED_PRD_FILENAMES: ReadonlySet<string> = new Set(["common.md", "readme.md"]);
const EXCLUDED_DIR_NAMES: ReadonlySet<string> = new Set(["diagrams", "assets"]);
const ITER_BUNDLE_RE = /^output\/prd\/iterations\/[^/]+\/prd\.md$/;

export interface PrdProvenanceTarget {
  readonly target_id?: string;
  readonly module?: string;
  readonly iteration?: string;
  readonly output_path?: string;
  readonly scope_kind?: string;
}

export type PrdTargetResolved = {
  readonly ok: true;
  readonly prdPath: string;
  readonly prdRel: string;
  readonly isDefault: boolean;
  readonly isDefaultFallback: boolean;
  readonly isSplit: boolean;
  readonly scopeKind: ScopeKind;
  readonly error: null;
};

export type PrdTargetError = {
  readonly ok: false;
  readonly prdPath: null;
  readonly prdRel: null;
  readonly isDefault: false;
  readonly isDefaultFallback: false;
  readonly isSplit: false;
  readonly error: string;
};

export type PrdTargetResult = PrdTargetResolved | PrdTargetError;

function isScopeKind(value: unknown): value is ScopeKind {
  return value === "baseline" || value === "delta";
}

function isExcludedDir(name: string): boolean {
  return !name || name.startsWith(".") || name.startsWith("_") || EXCLUDED_DIR_NAMES.has(name.toLowerCase());
}

function isExcludedFile(name: string): boolean {
  return EXCLUDED_PRD_FILENAMES.has(name.toLowerCase());
}

function stripLeadingDotSlash(p: string): string {
  let out = toPosixPath(p.trim());
  while (out.startsWith("./")) {
    out = out.slice(2);
  }
  return out;
}

/** 将输入 PRD 路径归一化为项目根内相对 POSIX 路径，严格拦截路径逃逸。 */
export function normalizeRelPrdPath(
  projectRoot: string,
  rawPath: string,
): Result<{ readonly absolute: string; readonly relativePosix: string }, PathErrorCode> {
  const checked = resolveWithinRoot(projectRoot, rawPath, { allowRoot: false });
  if (!checked.ok) {
    return { ok: false, code: checked.code, message: `PRD 路径无效或逃逸项目根目录：${checked.message}` };
  }
  return { ok: true, data: checked.data };
}

/** 按显式白名单层级扫描受管 PRD 文件。 */
export function discoverPrdFiles(projectRoot: string): string[] {
  const root = resolve(projectRoot);
  const prdDir = join(root, "output", "prd");
  if (!isDirPath(prdDir)) {
    return [];
  }
  const found = new Set<string>();
  const scanDir = (dir: string, relPrefix: string): void => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (isFilePath(full) && extname(name).toLowerCase() === ".md" && !isExcludedFile(name)) {
        found.add(`${relPrefix}/${name}`);
      }
    }
  };
  scanDir(prdDir, "output/prd");
  const modulesDir = join(prdDir, "modules");
  if (isDirPath(modulesDir)) {
    scanDir(modulesDir, "output/prd/modules");
  }
  const iterationsDir = join(prdDir, "iterations");
  if (isDirPath(iterationsDir)) {
    for (const iterName of readdirSync(iterationsDir)) {
      const iterSub = join(iterationsDir, iterName);
      if (isDirPath(iterSub) && !isExcludedDir(iterName)) {
        scanDir(iterSub, `output/prd/iterations/${iterName}`);
      }
    }
  }
  return [...found].sort();
}

/** Fail-Closed 读取 `.workflow/provenance/prd.json`。 */
export function loadPrdProvenance(
  projectRoot: string,
): Result<readonly PrdProvenanceTarget[], "provenance_error"> {
  const provCheck = resolveWithinRoot(projectRoot, PRD_PROVENANCE_POSIX);
  if (!provCheck.ok) {
    return { ok: false, code: "provenance_error", message: `prd.json 路径异常：${provCheck.message}` };
  }
  const provPath = provCheck.data.absolute;
  if (!existsSync(provPath)) {
    return { ok: true, data: [] };
  }
  const parsed = readJsonFile(provPath);
  if (!parsed.ok) {
    return { ok: false, code: "provenance_error", message: `PRD provenance 文件损坏或无法解析（fail-closed）：${parsed.message}` };
  }
  if (!isPlainRecord(parsed.data)) {
    return { ok: false, code: "provenance_error", message: `PRD provenance 根节点必须为 JSON 对象：${provPath}` };
  }
  const rawTargets = parsed.data["targets"];
  if (!Array.isArray(rawTargets)) {
    return { ok: false, code: "provenance_error", message: `PRD provenance 缺少有效的 targets 数组：${provPath}` };
  }
  const targets: PrdProvenanceTarget[] = [];
  for (let i = 0; i < rawTargets.length; i += 1) {
    const item = rawTargets[i];
    if (!isPlainRecord(item)) {
      return { ok: false, code: "provenance_error", message: `PRD provenance targets[${i}] 必须为对象：${provPath}` };
    }
    for (const field of ["target_id", "module", "iteration", "output_path", "scope_kind"] as const) {
      const val = item[field];
      if (val !== undefined && typeof val !== "string") {
        return {
          ok: false,
          code: "provenance_error",
          message: `PRD provenance targets[${i}].${field} 必须为字符串：${provPath}`,
        };
      }
    }
    const rawScopeKind = item["scope_kind"];
    if (typeof rawScopeKind === "string" && !isScopeKind(rawScopeKind)) {
      return {
        ok: false,
        code: "provenance_error",
        message: `PRD provenance targets[${i}].scope_kind 仅支持 ${VALID_SCOPE_KINDS.join(" / ")}，实际为 ${rawScopeKind}：${provPath}`,
      };
    }
    targets.push({
      target_id: typeof item["target_id"] === "string" ? item["target_id"] : undefined,
      module: typeof item["module"] === "string" ? item["module"] : undefined,
      iteration: typeof item["iteration"] === "string" ? item["iteration"] : undefined,
      output_path: typeof item["output_path"] === "string" ? item["output_path"] : undefined,
      scope_kind: typeof rawScopeKind === "string" ? rawScopeKind : undefined,
    });
  }
  return { ok: true, data: targets };
}

function targetMatchesModule(target: PrdProvenanceTarget, moduleName: string): boolean {
  const mod = moduleName.trim();
  if (!mod) {
    return false;
  }
  const tMod = (target.module ?? "").trim();
  if (tMod) {
    return tMod === mod;
  }
  const tid = (target.target_id ?? "").trim();
  return tid === `prd:${mod}` || tid.endsWith(`:${mod}`);
}

export function isSplitPrdRel(prdRel: string): boolean {
  const norm = toPosixPath(prdRel);
  return norm !== DEFAULT_PRD_POSIX && !ITER_BUNDLE_RE.test(norm);
}

/** 四级优先级判定 scope_kind：显式 > provenance > iterations/ 路径 > 默认 baseline。 */
export function resolveScopeKind(
  projectRoot: string,
  prdRel: string | null,
  options: {
    readonly explicitScopeKind?: string | null;
    readonly module?: string | null;
    readonly iteration?: string | null;
    readonly targets?: readonly PrdProvenanceTarget[];
  } = {},
): Result<ScopeKind, "invalid_scope_kind" | "provenance_error"> {
  if (options.explicitScopeKind !== undefined && options.explicitScopeKind !== null) {
    const cleaned = options.explicitScopeKind.trim();
    if (!isScopeKind(cleaned)) {
      return { ok: false, code: "invalid_scope_kind", message: `scope_kind 仅支持 ${VALID_SCOPE_KINDS.join(" / ")}：${options.explicitScopeKind}` };
    }
    return { ok: true, data: cleaned };
  }
  let targets = options.targets;
  if (targets === undefined) {
    const loaded = loadPrdProvenance(projectRoot);
    if (!loaded.ok) {
      return loaded;
    }
    targets = loaded.data;
  }
  if (prdRel) {
    const normRel = stripLeadingDotSlash(prdRel);
    for (const t of targets) {
      if (stripLeadingDotSlash(t.output_path ?? "") === normRel && isScopeKind(t.scope_kind)) {
        return { ok: true, data: t.scope_kind };
      }
    }
  } else if (options.module || options.iteration) {
    const iterTrim = options.iteration?.trim();
    const modTrim = options.module?.trim();
    for (const t of targets) {
      if (iterTrim && (t.iteration ?? "").trim() !== iterTrim) {
        continue;
      }
      if (modTrim && !targetMatchesModule(t, modTrim)) {
        continue;
      }
      if (isScopeKind(t.scope_kind)) {
        return { ok: true, data: t.scope_kind };
      }
    }
  }
  if (prdRel && toPosixPath(prdRel).startsWith("output/prd/iterations/")) {
    return { ok: true, data: "delta" };
  }
  return { ok: true, data: "baseline" };
}

function makeErr(error: string): PrdTargetError {
  return {
    ok: false,
    prdPath: null,
    prdRel: null,
    isDefault: false,
    isDefaultFallback: false,
    isSplit: false,
    error,
  };
}

/** 统一 4 级优先级解析 PRD 目标文件与作用域类型（Fail-Closed）。 */
export function resolvePrdTarget(
  projectRoot: string,
  options: {
    readonly prdFile?: string | null;
    readonly module?: string | null;
    readonly iteration?: string | null;
    readonly scopeKind?: string | null;
  } = {},
): PrdTargetResult {
  const root = resolve(projectRoot);
  const provRes = loadPrdProvenance(root);
  if (!provRes.ok) {
    return makeErr(provRes.message);
  }
  const targets = provRes.data;
  let prdPath: string;
  let prdRel: string;
  let isDefaultFallback = false;

  if (options.prdFile) {
    const norm = normalizeRelPrdPath(root, options.prdFile);
    if (!norm.ok) {
      return makeErr(norm.message);
    }
    prdPath = norm.data.absolute;
    prdRel = norm.data.relativePosix;
  } else if (options.iteration) {
    const iterSeg = validatePathSegment(options.iteration, "--iteration");
    if (!iterSeg.ok) {
      return makeErr(iterSeg.message);
    }
    let modClean: string | undefined;
    if (options.module) {
      const modSeg = validatePathSegment(options.module, "--module");
      if (!modSeg.ok) {
        return makeErr(modSeg.message);
      }
      modClean = modSeg.data;
    }
    const matched = targets.filter(
      (t) =>
        (t.iteration ?? "").trim() === iterSeg.data &&
        (!modClean || targetMatchesModule(t, modClean)),
    );
    if (matched.length === 1 && matched[0]?.output_path) {
      const norm = normalizeRelPrdPath(root, matched[0].output_path);
      if (!norm.ok) {
        return makeErr(norm.message);
      }
      prdPath = norm.data.absolute;
      prdRel = norm.data.relativePosix;
    } else if (matched.length > 1) {
      const list = matched.map((t) => t.output_path ?? t.target_id ?? "").join(", ");
      return makeErr(`迭代 ${iterSeg.data} 下命中多个 PRD 目标（${list}），请补充 --module 或显式传 --prd-file 消歧`);
    } else {
      const relStr = modClean
        ? `output/prd/iterations/${iterSeg.data}/${modClean}-prd.md`
        : `output/prd/iterations/${iterSeg.data}/prd.md`;
      const norm = normalizeRelPrdPath(root, relStr);
      if (!norm.ok) {
        return makeErr(norm.message);
      }
      prdPath = norm.data.absolute;
      prdRel = norm.data.relativePosix;
    }
  } else if (options.module) {
    const modSeg = validatePathSegment(options.module, "--module");
    if (!modSeg.ok) {
      return makeErr(modSeg.message);
    }
    const modClean = modSeg.data;
    const matched = targets.filter((t) => targetMatchesModule(t, modClean));
    if (matched.length > 0) {
      const baselines: PrdProvenanceTarget[] = [];
      const deltas: PrdProvenanceTarget[] = [];
      for (const entry of matched) {
        const rawOut = (entry.output_path ?? "").trim();
        const normOut = rawOut ? normalizeRelPrdPath(root, rawOut) : null;
        const effOut = normOut && normOut.ok ? normOut.data.relativePosix : toPosixPath(rawOut);
        const skRes = resolveScopeKind(root, effOut || null, {
          explicitScopeKind: isScopeKind(entry.scope_kind) ? entry.scope_kind : null,
          targets,
        });
        if (!skRes.ok) {
          return makeErr(skRes.message);
        }
        if (skRes.data === "delta") {
          deltas.push(entry);
        } else {
          baselines.push(entry);
        }
      }
      if (baselines.length === 1) {
        const norm = normalizeRelPrdPath(root, (baselines[0]?.output_path ?? "").trim());
        if (!norm.ok) {
          return makeErr(norm.message);
        }
        prdPath = norm.data.absolute;
        prdRel = norm.data.relativePosix;
      } else if (baselines.length >= 2) {
        const list = baselines.map((t) => t.output_path ?? t.target_id ?? "").join(", ");
        return makeErr(`模块 ${modClean} 存在多条 baseline PRD 记录（${list}），请显式传入 --prd-file 消歧`);
      } else {
        const iters = deltas.map((t) => t.iteration ?? t.output_path ?? t.target_id ?? "").join(", ");
        return makeErr(`模块 ${modClean} 无 baseline PRD，仅存在迭代增量记录（${iters}）；请显式传入 --iteration 或 --prd-file 消歧`);
      }
    } else {
      let found: { readonly absolute: string; readonly relativePosix: string } | null = null;
      for (const rel of [`output/prd/modules/${modClean}-prd.md`, `output/prd/${modClean}-prd.md`]) {
        const check = resolveWithinRoot(root, rel);
        if (check.ok && isFilePath(check.data.absolute)) {
          found = check.data;
          break;
        }
      }
      if (found) {
        prdPath = found.absolute;
        prdRel = found.relativePosix;
      } else {
        prdPath = resolve(root, DEFAULT_PRD_POSIX);
        prdRel = DEFAULT_PRD_POSIX;
        isDefaultFallback = true;
      }
    }
  } else {
    prdPath = resolve(root, DEFAULT_PRD_POSIX);
    prdRel = DEFAULT_PRD_POSIX;
    isDefaultFallback = true;
  }

  const skRes = resolveScopeKind(root, prdRel, {
    explicitScopeKind: options.scopeKind ?? null,
    module: options.module ?? null,
    iteration: options.iteration ?? null,
    targets,
  });
  if (!skRes.ok) {
    return makeErr(skRes.message);
  }
  return {
    ok: true,
    prdPath,
    prdRel,
    isDefault: prdRel === DEFAULT_PRD_POSIX,
    isDefaultFallback,
    isSplit: isSplitPrdRel(prdRel),
    scopeKind: skRes.data,
    error: null,
  };
}

function scopeSlug(prdRel: string): string {
  const norm = toPosixPath(prdRel);
  let base = norm.startsWith("output/prd/") ? norm.slice("output/prd/".length) : norm;
  if (base.toLowerCase().endsWith(".md")) {
    base = base.slice(0, -3);
  }
  let safe = base.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "prd";
  if (safe.length > 40) {
    safe = safe.slice(0, 40).replace(/_+$/, "");
  }
  return `${safe}_${sha256Text(norm).slice(0, 8)}`;
}

/** 返回相对项目根的 (manifestRel, slotsRel)。默认 prd.md 保持旧路径不变。 */
export function scaffoldRuntimePaths(prdRel: string): {
  readonly manifestRel: string;
  readonly slotsRel: string;
} {
  const relStr = stripLeadingDotSlash(prdRel);
  if (relStr === DEFAULT_PRD_POSIX) {
    return { manifestRel: DEFAULT_MANIFEST_POSIX, slotsRel: DEFAULT_SLOTS_POSIX };
  }
  const base = `.workflow/runtime/scaffold/prd-targets/${scopeSlug(relStr)}`;
  return { manifestRel: `${base}/manifest.json`, slotsRel: `${base}/slots` };
}
