/**
 * DesignSet 指纹同步与影响面分析（sync）核心（迁自 scripts/python/design-set.py）。
 */

import { isFilePath, isPlainRecord, readUtf8Safe, sha256File, splitLines } from "../../lib/index.ts";
import { closureIds } from "./closure-core.ts";
import { checkManifest } from "./manifest-core.ts";
import {
  computeFileSemanticHashes,
  designFileAbsPath,
  isPlannedModule,
  isValidSha256,
  loadManifestRaw,
  manifestAbsPath,
  rewriteSetSha256,
  saveJsonFile,
  type DesignSetCommandResult,
} from "./types-core.ts";

const NUM_PREFIX_RE = /^(?:[0-9]+(?:[.．][0-9]+)+\s*|[一二三四五六七八九十0-9]+[、.．)]\s*)/;

function pageHeadingName(title: string): string | null {
  const cleaned = title
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/[`*_]/g, "")
    .trim()
    .replace(NUM_PREFIX_RE, "")
    .trim();
  const match = /^页面\s*[：:]\s*(.+?)\s*$/.exec(cleaned);
  if (!match || !match[1]) {
    return null;
  }
  const name = match[1].trim().replace(NUM_PREFIX_RE, "").trim();
  return name || null;
}

export function modulePageRefs(filePath: string): Array<{ page_name: string; page_key: string }> {
  const readRes = readUtf8Safe(filePath);
  if (!readRes.ok) {
    return [];
  }
  const pages: Array<{ page_name: string; page_key: string }> = [];
  let pendingName: string | null = null;
  for (const line of splitLines(readRes.data)) {
    const heading = /^#{1,6}\s+(.+?)\s*$/.exec(line);
    const pname = heading && heading[1] ? pageHeadingName(heading[1]) : null;
    if (pname !== null) {
      if (pendingName !== null) {
        pages.push({ page_name: pendingName, page_key: "" });
      }
      pendingName = pname;
      continue;
    }
    if (pendingName !== null) {
      const pidMatch = /^\s*(?:[-*+]\s*)?(?:\*\*)?(?:页面 ID|页面标识)(?:\*\*)?[：:]\s*([A-Za-z0-9_-]+)\s*$/.exec(line);
      if (pidMatch && pidMatch[1]) {
        pages.push({ page_name: pendingName, page_key: pidMatch[1].toLowerCase().replaceAll("_", "-") });
        pendingName = null;
      }
    }
  }
  if (pendingName !== null) {
    pages.push({ page_name: pendingName, page_key: "" });
  }
  return pages;
}

export function runDesignSetSync(
  projectRoot: string,
  options: { readonly write?: boolean } = {},
): DesignSetCommandResult {
  const loaded = loadManifestRaw(projectRoot);
  if (!loaded.ok) {
    return { exitCode: 2, payload: { ok: false, errors: [loaded.message] } };
  }
  const data = loaded.data;
  const structural = checkManifest(projectRoot, data, { checkFingerprints: false });
  if (structural.length > 0) {
    return {
      exitCode: 2,
      payload: {
        ok: false,
        errors: structural,
        changed_files: [],
        affected_modules: [],
        affected_pages: [],
        written: false,
      },
    };
  }

  const files = (Array.isArray(data["files"]) ? data["files"] : []).filter(isPlainRecord);
  const idToEntry = new Map<string, Record<string, unknown>>();
  for (const e of files) {
    if (typeof e["id"] === "string") {
      idToEntry.set(e["id"], e);
    }
  }

  const changed: Array<{
    id: string;
    path: string;
    module: unknown;
    registered_sha256: unknown;
    actual_sha256: string;
  }> = [];

  const warnings: Array<Record<string, unknown>> = [];
  for (const entry of files) {
    const fid = entry["id"];
    const rel = entry["path"];
    if (typeof fid !== "string" || typeof rel !== "string") {
      continue;
    }
    const path = designFileAbsPath(projectRoot, rel);
    if (isPlannedModule(entry)) {
      if (isFilePath(path)) {
        warnings.push({
          code: "planned_ready_to_activate",
          file_id: fid,
          path: rel,
          message: `规划中模块 ${fid} (${rel}) 磁盘文件已存在，请确认后将其 status 切换为 active`,
        });
      }
      continue;
    }
    if (!isFilePath(path)) {
      continue;
    }
    const actual = sha256File(path);
    if (actual !== entry["sha256"]) {
      changed.push({
        id: fid,
        path: rel,
        module: entry["module"],
        registered_sha256: entry["sha256"],
        actual_sha256: actual,
      });
    }
  }

  const changedIds = new Set(changed.map((c) => c.id));
  const moduleIds = files
    .filter((e) => e["type"] === "module" && typeof e["id"] === "string")
    .map((e) => String(e["id"]))
    .sort();

  const affectedModuleIds: string[] = [];
  for (const mid of moduleIds) {
    const cRes = closureIds(data, [mid]);
    if (!cRes.ok) {
      return {
        exitCode: 2,
        payload: {
          ok: false,
          errors: [cRes.message],
          changed_files: [],
          affected_modules: [],
          affected_pages: [],
          written: false,
        },
      };
    }
    if (cRes.data.ordered.some((id) => changedIds.has(id))) {
      affectedModuleIds.push(mid);
    }
  }

  const affectedModules = affectedModuleIds.map((mid) => {
    const e = idToEntry.get(mid);
    return e?.["module"] || mid;
  });

  const affectedPages: Record<string, unknown>[] = [];
  for (const mid of affectedModuleIds) {
    const entry = idToEntry.get(mid);
    if (!entry) {
      continue;
    }
    const path = designFileAbsPath(projectRoot, String(entry["path"] ?? ""));
    if (!isFilePath(path)) {
      continue;
    }
    for (const page of modulePageRefs(path)) {
      affectedPages.push({
        file_id: mid,
        module: entry["module"],
        page_name: page.page_name,
        page_key: page.page_key,
      });
    }
  }

  let written = false;
  let semanticFailed: string[] = [];
  if (options.write && changed.length > 0) {
    const sem = computeFileSemanticHashes(projectRoot);
    if (!sem.ok) {
      return {
        exitCode: 2,
        payload: {
          ok: false,
          errors: ["语义指纹编译失败，已中止同步写入以避免清空 semantic_sha256"],
          changed_files: changed,
          affected_modules: affectedModules,
          affected_pages: affectedPages,
          semantic_failed: [...sem.failedFids].sort(),
          written: false,
        },
      };
    }
    semanticFailed = [...sem.failedFids].sort();
    for (const item of changed) {
      const entry = idToEntry.get(item.id);
      if (!entry) {
        continue;
      }
      entry["sha256"] = item.actual_sha256;
      if (sem.failedFids.has(item.id)) {
        delete entry["semantic_sha256"];
      } else {
        const semDigest = sem.map[item.id];
        if (isValidSha256(semDigest)) {
          entry["semantic_sha256"] = semDigest;
        } else {
          delete entry["semantic_sha256"];
        }
      }
    }
    rewriteSetSha256(data);
    saveJsonFile(manifestAbsPath(projectRoot), data);
    written = true;
  }

  return {
    exitCode: 0,
    payload: {
      ok: true,
      changed_files: changed,
      affected_modules: affectedModules,
      affected_pages: affectedPages,
      warnings,
      semantic_failed: semanticFailed,
      written,
    },
  };
}
