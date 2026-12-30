/**
 * DesignSet 递归依赖闭包（closure）核心（迁自 scripts/python/design-set.py）。
 */

import type { Result } from "../../ir/ir-v2.ts";
import { isFilePath, isPlainRecord } from "../../lib/index.ts";
import {
  designFileAbsPath,
  isPlannedModule,
  loadManifestRaw,
  validatePathField,
  type DesignSetCommandResult,
} from "./types-core.ts";

export function splitClosureArgs(rest: readonly string[]): { targets: string[]; opts: string[] } {
  const targets: string[] = [];
  const opts: string[] = [];
  let inTargets = false;
  for (let i = 0; i < rest.length; i += 1) {
    const tok = rest[i] ?? "";
    if (tok === "--targets") {
      inTargets = true;
      continue;
    }
    if (tok.startsWith("--")) {
      inTargets = false;
      opts.push(tok);
      const next = rest[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        opts.push(next);
        i += 1;
      }
      continue;
    }
    if (inTargets) {
      targets.push(tok);
    } else {
      opts.push(tok);
    }
  }
  return { targets, opts };
}

export function closureIds(
  data: Readonly<Record<string, unknown>>,
  targets: readonly string[],
): Result<{ ordered: string[]; missing: string[] }, "cycle"> {
  const rawFiles = Array.isArray(data["files"]) ? data["files"] : [];
  const idToEntry = new Map<string, Record<string, unknown>>();
  for (const e of rawFiles) {
    if (isPlainRecord(e) && typeof e["id"] === "string") {
      idToEntry.set(e["id"], e);
    }
  }
  const missing = targets.filter((t) => !idToEntry.has(t));
  const ordered: string[] = [];
  const seen = new Set<string>();
  const visitingStack: string[] = [];
  const visitingSet = new Set<string>();

  const visit = (fid: string): Result<void, "cycle"> => {
    if (visitingSet.has(fid)) {
      const idx = visitingStack.indexOf(fid);
      const cycle = [...visitingStack.slice(idx), fid].join(" -> ");
      return { ok: false, code: "cycle", message: `检测到依赖环: ${cycle}` };
    }
    if (seen.has(fid)) {
      return { ok: true, data: undefined };
    }
    const entry = idToEntry.get(fid);
    if (!entry) {
      if (!missing.includes(fid)) {
        missing.push(fid);
      }
      return { ok: true, data: undefined };
    }
    visitingStack.push(fid);
    visitingSet.add(fid);
    const deps = Array.isArray(entry["depends_on"]) ? entry["depends_on"] : [];
    for (const dep of deps) {
      if (typeof dep === "string" && (visitingSet.has(dep) || !seen.has(dep))) {
        const res = visit(dep);
        if (!res.ok) {
          return res;
        }
      }
    }
    visitingStack.pop();
    visitingSet.delete(fid);
    seen.add(fid);
    ordered.push(fid);
    return { ok: true, data: undefined };
  };

  for (const t of targets) {
    const res = visit(t);
    if (!res.ok) {
      return res;
    }
  }
  return { ok: true, data: { ordered, missing } };
}

export function closureFiles(
  projectRoot: string,
  data: Readonly<Record<string, unknown>>,
  ordered: readonly string[],
): Record<string, unknown>[] {
  const rawFiles = Array.isArray(data["files"]) ? data["files"] : [];
  const idToEntry = new Map<string, Record<string, unknown>>();
  for (const e of rawFiles) {
    if (isPlainRecord(e) && typeof e["id"] === "string") {
      idToEntry.set(e["id"], e);
    }
  }
  const out: Record<string, unknown>[] = [];
  for (const fid of ordered) {
    const entry = idToEntry.get(fid);
    if (!entry) {
      continue;
    }
    const rel = typeof entry["path"] === "string" ? entry["path"] : "";
    const exists = rel.length > 0 && validatePathField(rel).length === 0 && isFilePath(designFileAbsPath(projectRoot, rel));
    out.push({
      id: fid,
      path: rel,
      type: entry["type"],
      module: entry["module"],
      sha256: entry["sha256"],
      exists,
    });
  }
  return out;
}

export function runDesignSetClosure(
  projectRoot: string,
  targets: readonly string[],
): DesignSetCommandResult {
  const loaded = loadManifestRaw(projectRoot);
  if (!loaded.ok) {
    return { exitCode: 1, payload: { ok: false, errors: [loaded.message] } };
  }
  const rawFiles = Array.isArray(loaded.data["files"]) ? loaded.data["files"] : [];
  const idToEntry = new Map<string, Record<string, unknown>>();
  for (const e of rawFiles) {
    if (isPlainRecord(e) && typeof e["id"] === "string") {
      idToEntry.set(e["id"], e);
    }
  }
  const plannedRoots = targets.filter((t) => isPlannedModule(idToEntry.get(t)));
  if (plannedRoots.length > 0) {
    return {
      exitCode: 2,
      payload: { ok: false, errors: [`规划中占位模块尚未落盘，不能作为 closure 根目标: ${plannedRoots.join(", ")}`] },
    };
  }
  const res = closureIds(loaded.data, targets);
  if (!res.ok) {
    return { exitCode: 1, payload: { ok: false, errors: [res.message] } };
  }
  const activeIds: string[] = [];
  const plannedDeps: Array<Record<string, unknown>> = [];
  for (const fid of res.data.ordered) {
    const entry = idToEntry.get(fid);
    if (entry && isPlannedModule(entry)) {
      const dep: Record<string, unknown> = { id: fid, path: entry["path"] };
      if (typeof entry["wave"] === "string") dep["wave"] = entry["wave"];
      if (typeof entry["planned_note"] === "string") dep["planned_note"] = entry["planned_note"];
      plannedDeps.push(dep);
    } else {
      activeIds.push(fid);
    }
  }
  const files = closureFiles(projectRoot, loaded.data, activeIds);
  return {
    exitCode: res.data.missing.length === 0 ? 0 : 1,
    payload: {
      ok: res.data.missing.length === 0,
      targets,
      closure_ids: res.data.ordered,
      missing: res.data.missing,
      files,
      planned_dependencies: plannedDeps,
    },
  };
}
