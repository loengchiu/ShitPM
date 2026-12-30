/**
 * DesignSet 清单校验（check）与指纹刷新（refresh）核心（迁自 design-set.py）。
 */

import { isFilePath, isPlainRecord, readUtf8Safe, sha256File } from "../../lib/index.ts";
import { DESIGN_ROOT_REL_POSIX } from "../../lib/index.ts";
import { VALID_TYPES } from "../frontends/common.ts";
import {
  DEC_RE,
  ID_RE,
  LINK_RE,
  MAP_ID_RE,
  SCHEMA_SET,
  VALID_DECISION_SET,
  VALID_DECISION_STATUS,
  VALID_TYPE_SET,
  computeFileSemanticHashes,
  computeSetSha256,
  designFileAbsPath,
  hasDependencyCycle,
  isPlannedModule,
  isValidSha256,
  isWithinDesignRoot,
  loadManifestRaw,
  manifestAbsPath,
  rewriteSetSha256,
  saveJsonFile,
  validateExternalSystems,
  validatePathField,
  type DesignSetCommandResult,
} from "./types-core.ts";

export function checkManifest(
  projectRoot: string,
  data: Readonly<Record<string, unknown>>,
  options: { readonly checkFingerprints?: boolean } = {},
): string[] {
  const checkFingerprints = options.checkFingerprints ?? true;
  const problems: string[] = [];

  if (data["schema_version"] !== SCHEMA_SET) {
    problems.push(`schema_version 必须为 ${SCHEMA_SET}`);
  }
  const filesRaw = data["files"];
  const files = Array.isArray(filesRaw) && filesRaw.length > 0 ? filesRaw : [];
  if (!Array.isArray(filesRaw) || filesRaw.length === 0) {
    problems.push("files 必须是非空数组");
  }

  const seenIds = new Set<string>();
  const idToEntry = new Map<string, Record<string, unknown>>();

  for (let i = 0; i < files.length; i += 1) {
    const entry = files[i];
    if (!isPlainRecord(entry)) {
      problems.push(`files[${i}] 必须是对象`);
      continue;
    }
    const fid = entry["id"];
    if (typeof fid !== "string" || !ID_RE.test(fid)) {
      problems.push(`files[${i}].id 必须匹配 (MAP|SYS|CON|MOD|GUI)-NNN: ${JSON.stringify(fid)}`);
    } else {
      if (seenIds.has(fid)) {
        problems.push(`重复文件 ID: ${fid}`);
      }
      seenIds.add(fid);
      idToEntry.set(fid, entry);
    }

    const ftype = entry["type"];
    if (typeof ftype !== "string" || !VALID_TYPE_SET.has(ftype)) {
      problems.push(`files[${i}].type 只允许 ${JSON.stringify(VALID_TYPES)}: ${JSON.stringify(ftype)}`);
    }

    const status = entry["status"];
    if (status !== undefined && status !== "active" && status !== "planned") {
      problems.push(`files[${i}].status 只允许 ["active","planned"]: ${JSON.stringify(status)}`);
    }
    const planned = status === "planned";
    if (planned && ftype !== "module") {
      problems.push(`files[${i}] 只有 type=module 允许设置 status=planned`);
    }
    if (entry["wave"] !== undefined && typeof entry["wave"] !== "string") {
      problems.push(`files[${i}].wave 必须是字符串`);
    }
    if (entry["planned_note"] !== undefined && typeof entry["planned_note"] !== "string") {
      problems.push(`files[${i}].planned_note 必须是字符串`);
    }

    const fpath = entry["path"];
    let pathValid = false;
    if (typeof fpath !== "string") {
      problems.push(`files[${i}].path 必须是字符串`);
    } else {
      const pathProblems = validatePathField(fpath);
      for (const p of pathProblems) {
        problems.push(`files[${i}].path ${p}`);
      }
      if (pathProblems.length === 0) {
        if (!isWithinDesignRoot(projectRoot, fpath)) {
          problems.push(`files[${i}].path 越界（不得逃逸出 ${DESIGN_ROOT_REL_POSIX}）: ${fpath}`);
        } else {
          pathValid = true;
          const resolved = designFileAbsPath(projectRoot, fpath);
          if (!planned && !isFilePath(resolved)) {
            problems.push(`files[${i}].path 文件不存在: ${fpath}`);
          }
        }
      }
    }

    const mod = entry["module"];
    if (ftype === "module") {
      if (typeof mod !== "string" || !mod) {
        problems.push(`files[${i}] type=module 时 module 必填`);
      }
    } else if (mod !== null && mod !== undefined) {
      problems.push(`files[${i}] type=${String(ftype)} 时 module 必须为 null`);
    }

    const chains = entry["business_chains"];
    if (!Array.isArray(chains) || !chains.every((c) => typeof c === "string")) {
      problems.push(`files[${i}].business_chains 必须是字符串数组`);
    }

    const deps = entry["depends_on"];
    if (!Array.isArray(deps)) {
      problems.push(`files[${i}].depends_on 必须是数组`);
    } else {
      for (const dep of deps) {
        if (typeof dep !== "string" || !ID_RE.test(dep)) {
          problems.push(`files[${i}].depends_on 含非法 ID: ${JSON.stringify(dep)}`);
        } else if (ftype !== "guide" && dep.startsWith("GUI-")) {
          problems.push(`files[${i}] type=${String(ftype)} 不得依赖体验指南 ${dep}；只有 guide 文件可以依赖 GUI-*`);
        }
      }
    }

    const digest = entry["sha256"];
    if (planned && digest === null) {
      // 规划中占位允许 sha256 为 null
    } else if (!isValidSha256(digest)) {
      problems.push(`files[${i}].sha256 必须是 64 位小写十六进制${planned ? "（planned 允许 null）" : ""}: ${JSON.stringify(digest)}`);
    } else if (!planned && checkFingerprints && pathValid && typeof fpath === "string" && typeof fid === "string" && ID_RE.test(fid)) {
      const resolved = designFileAbsPath(projectRoot, fpath);
      if (isFilePath(resolved)) {
        const actual = sha256File(resolved);
        if (actual !== digest) {
          problems.push(`文件指纹不一致: ${fid} (${fpath}) 登记 ${digest.slice(0, 12)}… 实际 ${actual.slice(0, 12)}…`);
        }
      }
    }

    if ("semantic_sha256" in entry && !isValidSha256(entry["semantic_sha256"])) {
      problems.push(`files[${i}].semantic_sha256 必须是 64 位小写十六进制: ${JSON.stringify(entry["semantic_sha256"])}`);
    }
  }

  for (const entry of files) {
    if (!isPlainRecord(entry)) {
      continue;
    }
    const fid = entry["id"];
    const deps = entry["depends_on"];
    if (typeof fid !== "string" || !Array.isArray(deps)) {
      continue;
    }
    for (const dep of deps) {
      if (typeof dep === "string" && !idToEntry.has(dep)) {
        problems.push(`${fid}.depends_on 引用不存在的 ID: ${dep}`);
      }
    }
  }

  for (const fid of idToEntry.keys()) {
    if (hasDependencyCycle(fid, idToEntry, new Set(), new Set())) {
      problems.push(`依赖环: ${fid}`);
    }
  }

  const extCheck = validateExternalSystems(data["external_systems"]);
  for (const err of extCheck.errors) {
    problems.push(err);
  }
  const validExtIds = extCheck.ids;

  const decisionsRaw = data["decisions"];
  const decisions = Array.isArray(decisionsRaw) ? decisionsRaw : [];
  if (!Array.isArray(decisionsRaw)) {
    problems.push("decisions 必须是数组");
  }
  const seenDec = new Set<string>();
  for (let i = 0; i < decisions.length; i += 1) {
    const dec = decisions[i];
    if (!isPlainRecord(dec)) {
      problems.push(`decisions[${i}] 必须是对象`);
      continue;
    }
    const did = dec["id"];
    if (typeof did !== "string" || !DEC_RE.test(did)) {
      problems.push(`decisions[${i}].id 必须匹配 DEC-NNN: ${JSON.stringify(did)}`);
    } else if (seenDec.has(did)) {
      problems.push(`重复决策 ID: ${did}`);
    } else {
      seenDec.add(did);
    }
    const title = dec["title"];
    if (typeof title !== "string" || !title.trim()) {
      problems.push(`decisions[${i}].title 必须是非空字符串`);
    }
    const owner = dec["owner_file_id"];
    if (typeof owner !== "string" || !idToEntry.has(owner)) {
      problems.push(`decisions[${i}].owner_file_id 必须引用存在的文件 ID: ${JSON.stringify(owner)}`);
    }
    const status = dec["status"];
    if (typeof status !== "string" || !VALID_DECISION_SET.has(status)) {
      problems.push(`decisions[${i}].status 只允许 ${JSON.stringify(VALID_DECISION_STATUS)}: ${JSON.stringify(status)}`);
    }
    const affects = dec["affects"];
    if (!Array.isArray(affects)) {
      problems.push(`decisions[${i}].affects 必须是数组`);
    } else {
      for (const af of affects) {
        if (typeof af !== "string" || !idToEntry.has(af)) {
          problems.push(`decisions[${i}].affects 引用不存在的 ID: ${JSON.stringify(af)}`);
        }
      }
    }
  }

  const mapEntry = files.find((e): e is Record<string, unknown> => isPlainRecord(e) && e["type"] === "map");
  if (!mapEntry) {
    problems.push("清单中缺少 type=map 的入口（设计地图）");
  } else {
    const mapRel = mapEntry["path"];
    if (typeof mapRel === "string" && validatePathField(mapRel).length === 0) {
      if (!isWithinDesignRoot(projectRoot, mapRel)) {
        problems.push(`设计地图路径越界（不得逃逸出 ${DESIGN_ROOT_REL_POSIX}）: ${mapRel}`);
      } else {
        const mapPath = designFileAbsPath(projectRoot, mapRel);
        if (isFilePath(mapPath)) {
          const readRes = readUtf8Safe(mapPath);
          if (!readRes.ok) {
            problems.push(`设计地图不可读: ${readRes.message}`);
          } else {
            const text = readRes.data;
            const validDecIds = new Set(
              decisions.filter(isPlainRecord).map((d) => (typeof d["id"] === "string" ? d["id"] : "")).filter(Boolean),
            );
            const idRe = new RegExp(MAP_ID_RE.source, "g");
            let m: RegExpExecArray | null;
            while ((m = idRe.exec(text)) !== null) {
              const token = m[0];
              if (token.startsWith("DEC-")) {
                if (!validDecIds.has(token)) {
                  problems.push(`设计地图引用了未登记的决策 ID: ${token}`);
                }
              } else if (token.startsWith("EXT-")) {
                if (!validExtIds.has(token)) {
                  problems.push(`设计地图引用了未登记的外部系统 ID: ${token}`);
                }
              } else if (!idToEntry.has(token)) {
                problems.push(`设计地图引用了未登记的文件 ID: ${token}`);
              }
            }
            const linkRe = new RegExp(LINK_RE.source, "g");
            while ((m = linkRe.exec(text)) !== null) {
              let target = (m[1] ?? "").trim();
              if (target.startsWith("http://") || target.startsWith("https://") || target.startsWith("#")) {
                continue;
              }
              target = target.split("#", 1)[0] ?? "";
              if (!target) {
                continue;
              }
              if (!files.some((e) => isPlainRecord(e) && e["path"] === target)) {
                problems.push(`设计地图链接未在清单登记: ${target}`);
              }
            }
          }
        } else {
          problems.push(`设计地图文件不存在: ${mapRel}`);
        }
      }
    }
  }

  const expectedSetSha = computeSetSha256(
    files,
    Array.isArray(data["external_systems"]) ? data["external_systems"] : undefined,
  );
  const storedSetSha = data["set_sha256"];
  if (storedSetSha !== expectedSetSha) {
    problems.push(`set_sha256 不一致: 登记 ${String(storedSetSha)} 期望 ${expectedSetSha}`);
  }
  return problems;
}

export function runDesignSetCheck(projectRoot: string): DesignSetCommandResult {
  const loaded = loadManifestRaw(projectRoot);
  if (!loaded.ok) {
    return { exitCode: 2, payload: { ok: false, errors: [loaded.message] } };
  }
  const problems = checkManifest(projectRoot, loaded.data);
  const ok = problems.length === 0;
  const files = Array.isArray(loaded.data["files"]) ? loaded.data["files"] : [];
  return {
    exitCode: ok ? 0 : 2,
    payload: {
      ok,
      schema_version: loaded.data["schema_version"],
      set_sha256: loaded.data["set_sha256"],
      file_count: files.length,
      errors: problems,
    },
  };
}

export function runDesignSetRefresh(projectRoot: string): DesignSetCommandResult {
  const loaded = loadManifestRaw(projectRoot);
  if (!loaded.ok) {
    return { exitCode: 1, payload: { ok: false, errors: [loaded.message] } };
  }
  const data = loaded.data;
  const files = data["files"];
  if (!Array.isArray(files)) {
    return { exitCode: 1, payload: { ok: false, errors: ["设计集清单缺少 files 数组"] } };
  }
  const missing: string[] = [];
  const preflightErrors: string[] = [];
  const warnings: Array<Record<string, unknown>> = [];
  const validEntries: Array<{ entry: Record<string, unknown>; fid: string; rel: string; resolved: string }> = [];

  for (let i = 0; i < files.length; i += 1) {
    const entry = files[i];
    if (!isPlainRecord(entry)) {
      preflightErrors.push(`files[${i}] 必须是对象`);
      continue;
    }
    const rel = entry["path"];
    const fid = entry["id"];
    if (typeof rel !== "string" || typeof fid !== "string") {
      preflightErrors.push(`files[${i}] 缺少有效的 id 或 path`);
      continue;
    }
    const pathErrs = validatePathField(rel);
    if (pathErrs.length > 0) {
      for (const p of pathErrs) {
        preflightErrors.push(`files[${i}].path ${p}`);
      }
      continue;
    }
    if (!isWithinDesignRoot(projectRoot, rel)) {
      preflightErrors.push(`files[${i}].path 越界（不得逃逸出 ${DESIGN_ROOT_REL_POSIX}）: ${rel}`);
      continue;
    }
    const resolved = designFileAbsPath(projectRoot, rel);
    if (isPlannedModule(entry)) {
      if (isFilePath(resolved)) {
        warnings.push({
          code: "planned_ready_to_activate",
          file_id: fid,
          path: rel,
          message: `规划中模块 ${fid} (${rel}) 磁盘文件已存在，请确认后将其 status 切换为 active`,
        });
      }
      continue;
    }
    if (!isFilePath(resolved)) {
      missing.push(`${fid} (${rel})`);
      continue;
    }
    validEntries.push({ entry, fid, rel, resolved });
  }

  if (preflightErrors.length > 0 || missing.length > 0) {
    return {
      exitCode: 1,
      payload: {
        ok: false,
        updated: [],
        missing,
        errors: [...preflightErrors, ...missing.map((m) => `文件不存在: ${m}`)],
        set_sha256: data["set_sha256"],
      },
    };
  }

  const sem = computeFileSemanticHashes(projectRoot);
  if (!sem.ok) {
    return {
      exitCode: 1,
      payload: {
        ok: false,
        updated: [],
        missing: [],
        errors: ["语义指纹编译失败，已中止刷新以避免清空 semantic_sha256"],
        semantic_failed: [...sem.failedFids].sort(),
        set_sha256: data["set_sha256"],
      },
    };
  }

  const updated: string[] = [];
  for (const { entry, fid, resolved } of validEntries) {
    const digest = sha256File(resolved);
    const shaChanged = entry["sha256"] !== digest;
    let changedEntry = false;
    if (shaChanged) {
      entry["sha256"] = digest;
      changedEntry = true;
    }
    if (sem.failedFids.has(fid)) {
      if (shaChanged && "semantic_sha256" in entry) {
        delete entry["semantic_sha256"];
        changedEntry = true;
      }
    } else {
      const semDigest = sem.map[fid];
      if (isValidSha256(semDigest)) {
        if (entry["semantic_sha256"] !== semDigest) {
          entry["semantic_sha256"] = semDigest;
          changedEntry = true;
        }
      } else if ("semantic_sha256" in entry) {
        delete entry["semantic_sha256"];
        changedEntry = true;
      }
    }
    if (changedEntry) {
      updated.push(fid);
    }
  }

  rewriteSetSha256(data);
  saveJsonFile(manifestAbsPath(projectRoot), data);
  return {
    exitCode: 0,
    payload: {
      ok: true,
      updated,
      missing: [],
      warnings,
      semantic_failed: [...sem.failedFids].sort(),
      set_sha256: data["set_sha256"],
    },
  };
}
