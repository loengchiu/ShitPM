/**
 * Design 6 合 1 只读聚合检查：按模块隔离范围外历史告警（迁自 design-review-check.py）。
 *
 * 复用 `lib/prd-target.ts` 模块别名解析与 `lib/markdown.ts` 标题编号剥离。
 */

import { readdirSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import {
  isDirPath,
  isFilePath,
  isPlainRecord,
  modulePrdAliases,
  readJsonFile,
  readUtf8Safe,
  splitLines,
  stripHeadingNumber,
  toPosixPath,
  type ModuleAliasEntry,
} from "../../lib/index.ts";
import { MANIFEST_RELATIVE_POSIX } from "../frontends/common.ts";
import { makeToolError, type ReviewFinding, type ReviewToolError } from "./collect-core.ts";

const GENERIC_MODULE_ALIASES: ReadonlySet<string> = new Set([
  "模块设计", "模块", "设计", "module", "design",
]);

export interface OutOfScopeBaseline {
  readonly module: string;
  readonly count: number;
  readonly red_count: number;
  readonly risk_count: number;
  readonly by_file: Readonly<Record<string, number>>;
}

function normalizeRelKey(value: string): string {
  return toPosixPath(value).trim().replace(/^(?:\.\/)+/, "");
}

function normalizeAlias(text: string): string {
  const withoutNum = stripHeadingNumber(text);
  return withoutNum.replace(/\s+/g, "").toLowerCase().replace(/(?:模块设计|模块|设计|管理)$/, "");
}

function specificAliases(aliases: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const raw of aliases) {
    const s = raw.trim();
    if (!s || GENERIC_MODULE_ALIASES.has(s.toLowerCase())) {
      continue;
    }
    out.add(s.toLowerCase());
    const n = normalizeAlias(s);
    if (n && !GENERIC_MODULE_ALIASES.has(n.toLowerCase())) {
      out.add(n.toLowerCase());
    }
  }
  return out;
}

function extractFirstH1(filePath: string): string {
  const res = readUtf8Safe(filePath);
  if (!res.ok) {
    return "";
  }
  for (const line of splitLines(res.data)) {
    const m = /^#\s+(.+?)\s*$/.exec(line.trim());
    if (m && m[1]) {
      return m[1].trim();
    }
  }
  return "";
}

function loadProjectName(root: string): string {
  const manifestPath = join(root, MANIFEST_RELATIVE_POSIX);
  if (!isFilePath(manifestPath)) {
    return "";
  }
  const res = readJsonFile(manifestPath);
  if (!res.ok || !isPlainRecord(res.data)) {
    return "";
  }
  return typeof res.data["project"] === "string" ? res.data["project"].trim() : "";
}

function listMdRecursive(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      listMdRecursive(full, out);
    } else if (st.isFile() && extname(name).toLowerCase() === ".md") {
      out.push(full);
    }
  }
}

function mapVerificationFilesToModules(
  root: string,
  allModules: readonly ModuleAliasEntry[],
): Map<string, Set<string>> {
  const verifDir = join(root, "output", "verification");
  const modToFiles = new Map<string, Set<string>>();
  for (const m of allModules) {
    modToFiles.set(m.module, new Set());
  }
  if (!isDirPath(verifDir)) {
    return modToFiles;
  }
  const projectName = loadProjectName(root);
  const modAliases = allModules
    .filter((m) => m.module.trim().length > 0)
    .map((m) => ({ module: m.module, aliases: specificAliases(m.aliases) }));

  const mdFiles: string[] = [];
  listMdRecursive(verifDir, mdFiles);
  mdFiles.sort();

  for (const mdPath of mdFiles) {
    const relFromRoot = normalizeRelKey(relative(root, mdPath));
    const relFromVerif = normalizeRelKey(relative(verifDir, mdPath));
    const fileName = basename(mdPath);
    const stem = basename(mdPath, extname(mdPath)).trim();
    const h1 = extractFirstH1(mdPath);

    const candidates = new Set<string>();
    const addCand = (raw: string): void => {
      if (!raw) return;
      candidates.add(raw.toLowerCase());
      const n = normalizeAlias(raw);
      if (n) candidates.add(n.toLowerCase());
    };
    addCand(stem);
    addCand(stem.replace(/验证包$/, "").trim());
    if (h1) {
      let cleanedH1 = h1;
      if (projectName && cleanedH1.startsWith(projectName)) {
        cleanedH1 = cleanedH1.slice(projectName.length).trim();
      }
      addCand(h1);
      addCand(cleanedH1);
      addCand(cleanedH1.replace(/\s*验证包$/, "").trim());
    }

    const matched = modAliases.filter(({ aliases }) => {
      for (const c of candidates) {
        if (aliases.has(c)) {
          return true;
        }
      }
      return false;
    });
    if (matched.length === 1 && matched[0]) {
      const bucket = modToFiles.get(matched[0].module) ?? new Set<string>();
      bucket.add(relFromRoot.toLowerCase());
      bucket.add(relFromVerif.toLowerCase());
      bucket.add(fileName.toLowerCase());
      bucket.add(stem.toLowerCase());
      modToFiles.set(matched[0].module, bucket);
    }
  }
  return modToFiles;
}

function extractLocationTokens(location: string): { normPath: string; base: string; locModule: string } {
  const parts = location.split("|").map((p) => p.trim()).filter(Boolean);
  let locPath = "";
  let locModule = "";
  for (let idx = 0; idx < parts.length; idx += 1) {
    const part = parts[idx] ?? "";
    if (part.startsWith("module=")) {
      locModule = part.slice("module=".length).trim();
    } else if (idx === 0 && !part.includes("=")) {
      locPath = part.replace(/:\d+$/, "").trim();
    }
  }
  const normPath = normalizeRelKey(locPath);
  const base = normPath ? basename(normPath) : "";
  return { normPath, base, locModule };
}

function moduleFileKeys(
  entry: ModuleAliasEntry,
  verifKeys: ReadonlySet<string>,
): { modIds: Set<string>; fileKeys: Set<string> } {
  const modIds = new Set<string>();
  const fileKeys = new Set<string>(verifKeys);
  if (entry.module.trim()) modIds.add(entry.module.trim().toLowerCase());
  if (entry.id.trim()) modIds.add(entry.id.trim().toLowerCase());
  const rel = normalizeRelKey(entry.path);
  if (rel) {
    fileKeys.add(rel.toLowerCase());
    fileKeys.add(`output/design/${rel}`.toLowerCase());
    const bn = basename(rel);
    if (bn) fileKeys.add(bn.toLowerCase());
  }
  return { modIds, fileKeys };
}

export function resolveModuleTarget(
  projectRoot: string,
  moduleArg: string,
): { matched: ModuleAliasEntry | null; allModules: readonly ModuleAliasEntry[]; toolError: ReviewToolError | null } {
  const modClean = moduleArg.trim();
  if (!modClean) {
    return {
      matched: null,
      allModules: [],
      toolError: makeToolError("design_review_check", "unknown_module", "未知模块：--module 不能为空白（请传入设计集清单中的模块名或 ID）"),
    };
  }
  const root = resolve(projectRoot);
  const aliasInfo = modulePrdAliases(root, modClean);
  const allModules = aliasInfo.allModules;

  let matched = allModules.find((m) => modClean === m.module.trim());
  if (!matched) {
    const low = modClean.toLowerCase();
    matched = allModules.find(
      (m) => low === m.module.trim().toLowerCase() || low === m.id.trim().toLowerCase(),
    );
  }
  if (!matched) {
    const low = modClean.toLowerCase();
    const norm = normalizeAlias(modClean).toLowerCase();
    const aliasHits = allModules.filter((m) => {
      const spec = specificAliases(m.aliases);
      return spec.has(low) || (norm.length > 0 && spec.has(norm));
    });
    if (aliasHits.length === 1) {
      matched = aliasHits[0];
    }
  }
  if (!matched) {
    const available = allModules.map((m) => m.module || m.id).filter(Boolean);
    const hint = available.length > 0 ? `可选模块：${available.join(", ")}` : "未在设计集清单中找到任何模块条目";
    return {
      matched: null,
      allModules,
      toolError: makeToolError("design_review_check", "unknown_module", `未知模块：${modClean}（${hint}）`),
    };
  }
  return { matched, allModules, toolError: null };
}

export function partitionFindingsByModule(
  projectRoot: string,
  moduleArg: string,
  findings: readonly ReviewFinding[],
  preResolved?: { matched: ModuleAliasEntry | null; allModules: readonly ModuleAliasEntry[]; toolError: ReviewToolError | null },
): {
  kept: ReviewFinding[];
  baseline: OutOfScopeBaseline | null;
  toolError: ReviewToolError | null;
} {
  const resolved = preResolved ?? resolveModuleTarget(projectRoot, moduleArg);
  if (!resolved.matched || resolved.toolError) {
    return { kept: [...findings], baseline: null, toolError: resolved.toolError };
  }
  const root = resolve(projectRoot);
  const modClean = moduleArg.trim();
  const allModules = resolved.allModules;
  const matched = resolved.matched;

  const verifMap = mapVerificationFilesToModules(root, allModules);
  const targetModName = matched.module.trim();
  const targetModKey = targetModName || matched.id.trim();

  const modFileMap = new Map<string, { modIds: Set<string>; relPaths: Set<string>; rawBn: Set<string> }>();
  const basenameOwners = new Map<string, Set<string>>();

  for (const m of allModules) {
    const mKey = m.module.trim() || m.id.trim();
    const { modIds, fileKeys } = moduleFileKeys(m, verifMap.get(m.module) ?? new Set());
    const relPaths = new Set<string>();
    const rawBn = new Set<string>();
    for (const k of fileKeys) {
      if (k.includes("/")) {
        relPaths.add(k);
      } else {
        rawBn.add(k);
        let owners = basenameOwners.get(k);
        if (!owners) {
          owners = new Set();
          basenameOwners.set(k, owners);
        }
        owners.add(mKey);
      }
    }
    modFileMap.set(mKey, { modIds, relPaths, rawBn });
  }

  const uniqueBn = new Set<string>();
  for (const [bn, owners] of basenameOwners) {
    if (owners.size === 1) {
      uniqueBn.add(bn);
    }
  }

  const targetSets = modFileMap.get(targetModKey) ?? { modIds: new Set<string>(), relPaths: new Set<string>(), rawBn: new Set<string>() };
  const targetUniqueBn = new Set([...targetSets.rawBn].filter((bn) => uniqueBn.has(bn)));

  const otherIds = new Set<string>();
  const otherRelPaths = new Set<string>();
  const otherUniqueBn = new Set<string>();
  for (const [mKey, sets] of modFileMap) {
    if (mKey === targetModKey) continue;
    for (const id of sets.modIds) otherIds.add(id);
    for (const rp of sets.relPaths) otherRelPaths.add(rp);
    for (const bn of sets.rawBn) {
      if (uniqueBn.has(bn)) otherUniqueBn.add(bn);
    }
  }

  const kept: ReviewFinding[] = [];
  const outOfScope: ReviewFinding[] = [];
  const byFile: Record<string, number> = {};

  const recordOut = (item: ReviewFinding, label: string): void => {
    outOfScope.push(item);
    byFile[label] = (byFile[label] ?? 0) + 1;
  };

  for (const item of findings) {
    if (item.source === "risk_guard") {
      kept.push(item);
      continue;
    }
    const { normPath, base, locModule } = extractLocationTokens(item.location);
    const pathLow = normPath.toLowerCase();
    const baseLow = base.toLowerCase();
    const modLow = locModule.toLowerCase();
    const label = base || normPath || locModule || "unknown";

    const isTargetExact =
      (modLow && targetSets.modIds.has(modLow)) ||
      (pathLow && (targetSets.modIds.has(pathLow) || targetSets.relPaths.has(pathLow)));
    const isOtherExact =
      (modLow && otherIds.has(modLow)) ||
      (pathLow && (otherIds.has(pathLow) || otherRelPaths.has(pathLow)));
    if (isTargetExact) {
      kept.push(item);
      continue;
    }
    if (isOtherExact) {
      recordOut(item, label);
      continue;
    }
    const isTargetBn = (pathLow && targetUniqueBn.has(pathLow)) || (baseLow && targetUniqueBn.has(baseLow));
    if (isTargetBn) {
      kept.push(item);
      continue;
    }
    const isOtherBn = (pathLow && otherUniqueBn.has(pathLow)) || (baseLow && otherUniqueBn.has(baseLow));
    if (isOtherBn) {
      recordOut(item, label);
      continue;
    }
    kept.push(item);
  }

  const sortedByFile: Record<string, number> = {};
  for (const k of Object.keys(byFile).sort()) {
    const v = byFile[k];
    if (v !== undefined) {
      sortedByFile[k] = v;
    }
  }

  return {
    kept,
    baseline: {
      module: targetModName || modClean,
      count: outOfScope.length,
      red_count: outOfScope.filter((x) => x.severity === "red").length,
      risk_count: outOfScope.filter((x) => x.severity === "risk").length,
      by_file: sortedByFile,
    },
    toolError: null,
  };
}
