/**
 * context-pack 按模块事实闭包装载与单页切片核心。
 *
 * 闭环体检第 2 批缺陷（context-pack.py:505-507）：
 * - 修复 `module in e.get('path', '')` 子串误吞（如 `order` 误吞 `reorder.md`），
 *   改为精确 `entry.module === module`，兜底时仅接受精确路径段或去扩展名文件名匹配。
 * - 全量进程内直调 `design/index.ts` 与 `lib/index.ts`，零子进程套娃。
 */

import { basename, extname, join, relative, resolve } from "node:path";
import { closureIds, resolvePageProjection } from "../../design/index.ts";
import {
  isFilePath,
  loadDesignManifest,
  readUtf8Safe,
  resolveWithinRoot,
  sha256Text,
  toPosixPath,
  type DesignManifestEntry,
} from "../../lib/index.ts";
import { pageBlocks, pruneRuleDocument, sliceModulePage } from "./prune-core.ts";
import {
  countLines,
  makeContextError,
  normalizePageLookup,
  type BuiltSection,
  type PageBlock,
  type PageSliceMeta,
} from "./types-core.ts";

/**
 * 精确匹配模块路径：仅当某个目录分段或去扩展名文件名精确等于 `moduleName` 时返回 true。
 * 杜绝 `order` 子串误匹配 `reorder.md` / `pre-order/index.md`。
 */
export function matchesModulePathExact(relPath: string, moduleName: string): boolean {
  const normalized = toPosixPath(relPath);
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length === 0) {
    return false;
  }
  const fileName = parts[parts.length - 1] ?? "";
  const stem = basename(fileName, extname(fileName));
  if (stem === moduleName || fileName === moduleName) {
    return true;
  }
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (parts[i] === moduleName) {
      return true;
    }
  }
  return false;
}

export function extractDesignFragment(
  projectRootRaw: string,
  moduleName: string,
  page?: string,
): BuiltSection {
  const projectRoot = resolve(projectRootRaw);
  const manifestRes = loadDesignManifest(projectRoot);
  const manifestFile = join(projectRoot, "output", "design", "设计集清单.json");
  if (!manifestRes.ok) {
    if (manifestRes.code === "manifest_missing" && !isFilePath(manifestFile)) {
      throw makeContextError(
        `设计集清单不存在: ${manifestFile}。旧单体 Design 不再是日常装载来源，请先按迁移提示词转为多文件 Design。`,
        true,
      );
    }
    throw makeContextError(manifestRes.message, true);
  }
  const manifest = manifestRes.data;
  const files = manifest.files;

  // 1) 优先精确匹配清单 module 字段；2) 兜底按精确路径段/文件名 stem 匹配（禁止子串误吞）
  let moduleFiles: DesignManifestEntry[] = files.filter((e) => e.module === moduleName);
  if (moduleFiles.length === 0) {
    moduleFiles = files.filter(
      (e) => e.type === "module" && matchesModulePathExact(e.path, moduleName),
    );
  }
  if (moduleFiles.length === 0) {
    const available = files
      .map((e) => e.module)
      .filter((m): m is string => typeof m === "string" && m.length > 0)
      .join(", ") || "（清单中无模块登记）";
    throw makeContextError(
      `模块名 “${moduleName}” 在设计集清单中找不到对应模块文件。清单中已登记的模块：${available}`,
    );
  }
  if (moduleFiles.every((e) => e.status === "planned")) {
    throw makeContextError(
      `模块 “${moduleName}” 当前为规划中占位（status=planned），尚未落盘，无法提取上下文切片。`,
    );
  }

  const targetIds = [...new Set(moduleFiles.map((e) => e.id))].sort();
  const closureRes = closureIds(manifest.raw, targetIds);
  if (!closureRes.ok) {
    throw makeContextError(closureRes.message);
  }
  const { ordered, missing } = closureRes.data;
  if (missing.length > 0) {
    throw makeContextError(`模块“${moduleName}”的依赖闭包存在未登记文件 ID: ${missing.join(", ")}`);
  }

  const idToEntry = new Map<string, DesignManifestEntry>();
  for (const e of files) {
    idToEntry.set(e.id, e);
  }
  const designDir = resolve(projectRoot, "output", "design");
  const contentCache = new Map<string, string>();

  const loadEntryContent = (entry: DesignManifestEntry): { absPath: string; text: string } => {
    const rel = entry.path;
    const pathCheck = resolveWithinRoot(designDir, rel, { allowRoot: false, checkRealpath: true, rejectTraversal: true });
    if (!pathCheck.ok) {
      throw makeContextError(`闭包文件路径越界: ${rel}`, true);
    }
    const absPath = pathCheck.data.absolute;
    if (!isFilePath(absPath)) {
      throw makeContextError(`闭包文件不存在: ${rel}`, true);
    }
    const cached = contentCache.get(rel);
    if (cached !== undefined) {
      return { absPath, text: cached };
    }
    const readRes = readUtf8Safe(absPath);
    if (!readRes.ok) {
      throw makeContextError(readRes.message, true);
    }
    contentCache.set(rel, readRes.data);
    return { absPath, text: readRes.data };
  };

  let pageTarget: {
    entry: DesignManifestEntry;
    block: PageBlock;
    pageKey: string;
  } | null = null;

  if (page) {
    const wanted = normalizePageLookup(page);
    for (const entry of moduleFiles) {
      const { text } = loadEntryContent(entry);
      for (const block of pageBlocks(text)) {
        const projection = resolvePageProjection(
          { name: block.name, attributes: block.attributes },
          entry.id,
        );
        const keys = new Set([
          normalizePageLookup(block.name),
          normalizePageLookup(block.attributes["page_id"] ?? ""),
          normalizePageLookup(projection.page_key),
          normalizePageLookup(projection.route_path),
        ]);
        if (keys.has(wanted)) {
          pageTarget = { entry, block, pageKey: projection.page_key };
          break;
        }
      }
      if (pageTarget !== null) {
        break;
      }
    }
    if (pageTarget === null) {
      throw makeContextError(`模块“${moduleName}”中没有页面: ${page}`);
    }
  }

  let declaredRules: string[] = [];
  if (pageTarget !== null) {
    const rawRules = pageTarget.block.attributes["applicable_system_rules"] ?? "";
    declaredRules = rawRules
      .split(/[、,，]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }

  const foundRules = new Set<string>();
  const parts: string[] = [];
  let includedLines = 0;
  const loaded: Array<{ id: string; path: string }> = [];
  const usedContent = new Map<string, string>();
  const closureSourceHashes: Record<string, string> = {};

  for (const fid of ordered) {
    const entry = idToEntry.get(fid);
    if (!entry || entry.status === "planned") {
      continue;
    }
    const { absPath, text: rawText } = loadEntryContent(entry);
    const closureRelPosix = toPosixPath(relative(projectRoot, absPath));
    closureSourceHashes[closureRelPosix] = sha256Text(rawText);

    let content = rawText;
    if (pageTarget !== null) {
      if (declaredRules.length > 0 && entry.type === "system") {
        const pruned = pruneRuleDocument(content, declaredRules);
        content = pruned.pruned;
        for (const r of pruned.found) {
          foundRules.add(r);
        }
      }
      if (fid === pageTarget.entry.id) {
        content = sliceModulePage(content, pageTarget.block);
      }
    }

    usedContent.set(entry.path, content);
    parts.push(`## Design 文件：${fid}（${entry.path}）\n\n${content.trim()}`);
    includedLines += countLines(content) + 2;
    loaded.push({ id: fid, path: entry.path });
  }

  if (pageTarget !== null && declaredRules.length > 0) {
    const missingRules = declaredRules.filter((name) => !foundRules.has(name));
    if (missingRules.length > 0) {
      throw makeContextError(
        `页面“${pageTarget.block.name}”声明的适用系统规则未命中: ${missingRules.join("、")}`,
      );
    }
  }

  const fragmentText = parts.join("\n\n---\n\n");
  let pageSliceMeta: PageSliceMeta | undefined;
  if (pageTarget !== null) {
    const siblingPages = pageBlocks(loadEntryContent(pageTarget.entry).text)
      .filter((b) => b.name !== pageTarget.block.name)
      .map((b) => b.name);
    const moduleId = pageTarget.entry.id;
    const pageKey = pageTarget.pageKey;
    const sortedSources = [...usedContent.keys()].sort();
    const sourceHashes: Record<string, string> = {};
    for (const rel of sortedSources) {
      sourceHashes[rel] = sha256Text(usedContent.get(rel) ?? "");
    }
    pageSliceMeta = {
      page_key: pageKey,
      page_name: pageTarget.block.name,
      module: pageTarget.entry.module ?? moduleName,
      module_id: moduleId,
      target_prd_slot_path: `.workflow/runtime/scaffold/prd-slots/${moduleId}/${pageKey}.md`,
      target_prototype_files: [`output/prototype/src/pages/${pageKey}.js`],
      applicable_system_rules: declaredRules,
      stripped_sibling_pages: siblingPages,
      source_files: sortedSources,
      source_hashes: sourceHashes,
    };
  }

  const manifestRawRes = readUtf8Safe(manifestFile);
  if (!manifestRawRes.ok) {
    throw makeContextError(manifestRawRes.message, true);
  }
  const sectionId =
    `design-fragment:${moduleName}` + (pageSliceMeta ? `:${pageSliceMeta.page_key}` : "");

  return {
    id: sectionId,
    source: "output/design/设计集清单.json",
    source_hash: sha256Text(manifestRawRes.data),
    content_hash: sha256Text(fragmentText),
    selector: "fragment",
    content: fragmentText,
    characters: fragmentText.length,
    lines: includedLines,
    module: moduleName,
    closure_files: loaded,
    closure_source_hashes: closureSourceHashes,
    fragment_meta: {
      design_lines: includedLines,
      fragment_lines: includedLines,
      closure_ids: ordered,
      module_files: targetIds,
      unresolved_pages: [],
    },
    ...(pageSliceMeta ? { page_slice_meta: pageSliceMeta } : {}),
  };
}
