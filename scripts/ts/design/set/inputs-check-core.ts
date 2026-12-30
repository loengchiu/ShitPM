/**
 * DesignSet 下游输入依据检查（check-inputs）核心（从 inputs-core.ts 拆分）。
 */

import { join } from "node:path";
import {
  discoverPrdFiles,
  isDirPath,
  isFilePath,
  isPlainRecord,
  normalizeRelPrdPath,
  toPosixPath,
} from "../../lib/index.ts";
import { downstreamOutputExists, validateProvenance } from "./inputs-validate-core.ts";
import { checkManifest } from "./manifest-core.ts";
import {
  ID_RE,
  computeFileSemanticHashes,
  isValidSha256,
  loadManifestRaw,
  loadProvenanceRaw,
  type DesignSetArtifact,
  type DesignSetCommandResult,
} from "./types-core.ts";

export function runDesignSetCheckInputs(
  projectRoot: string,
  options: {
    readonly artifact: DesignSetArtifact;
    readonly target?: string | null;
    readonly strictFileHash?: boolean;
  },
): DesignSetCommandResult {
  const loaded = loadManifestRaw(projectRoot);
  if (!loaded.ok) {
    return { exitCode: 1, payload: { ok: false, errors: [loaded.message] } };
  }
  const provRes = loadProvenanceRaw(projectRoot, options.artifact);
  if (!provRes.ok) {
    return { exitCode: 1, payload: { ok: false, errors: [provRes.message] } };
  }
  const prov = provRes.data.data;
  const provMissing = provRes.data.missing;
  const problems = validateProvenance(prov, options.artifact);

  const manifestProblems = checkManifest(projectRoot, loaded.data);
  const fingerprintMismatch = new Set<string>();
  for (const msg of manifestProblems) {
    if (msg.startsWith("文件指纹不一致: ")) {
      const rest = msg.slice("文件指纹不一致: ".length);
      const fid = rest.split(" ", 1)[0] ?? "";
      if (ID_RE.test(fid)) {
        fingerprintMismatch.add(fid);
      }
    } else {
      problems.push(msg);
    }
  }
  if (problems.length > 0) {
    return { exitCode: 1, payload: { ok: false, artifact: options.artifact, errors: problems } };
  }

  const rawFiles = Array.isArray(loaded.data["files"]) ? loaded.data["files"].filter(isPlainRecord) : [];
  const idToEntry = new Map<string, Record<string, unknown>>();
  for (const e of rawFiles) {
    if (typeof e["id"] === "string") {
      idToEntry.set(e["id"], e);
    }
  }

  const strictFileHash = Boolean(options.strictFileHash);
  let diskSemCache: { map: Record<string, string>; ok: boolean; failedFids: Set<string> } | null = null;
  const results: Record<string, unknown>[] = [];
  const targets = Array.isArray(prov["targets"]) ? prov["targets"].filter(isPlainRecord) : [];

  for (const t of targets) {
    if (options.target && t["target_id"] !== options.target) {
      continue;
    }
    const status = String(t["status"] ?? "");
    const stale: Record<string, unknown>[] = [];
    const actualMismatch: Record<string, unknown>[] = [];
    const proseOnlyById = new Map<string, { id: string; unrecorded_in_manifest: boolean }>();
    const inputs = Array.isArray(t["design_inputs"]) ? t["design_inputs"].filter(isPlainRecord) : [];

    for (const inp of inputs) {
      const fid = String(inp["id"] ?? "");
      const entry = idToEntry.get(fid);
      const inpSem = inp["semantic_sha256"];
      if (!entry) {
        stale.push({ id: fid, reason: "not_in_manifest" });
        if (fingerprintMismatch.has(fid)) {
          actualMismatch.push({ id: fid, reason: "file_changed_externally" });
        }
        continue;
      }
      if (strictFileHash) {
        if (entry["sha256"] !== inp["sha256"]) {
          stale.push({ id: fid, reason: "fingerprint_mismatch" });
        }
        if (fingerprintMismatch.has(fid)) {
          actualMismatch.push({ id: fid, reason: "file_changed_externally" });
        }
        continue;
      }
      if (fingerprintMismatch.has(fid)) {
        if (diskSemCache === null) {
          diskSemCache = computeFileSemanticHashes(projectRoot);
        }
        const diskSem = diskSemCache.ok && !diskSemCache.failedFids.has(fid) ? diskSemCache.map[fid] : undefined;
        if (isValidSha256(diskSem) && isValidSha256(inpSem) && diskSem === inpSem) {
          proseOnlyById.set(fid, { id: fid, unrecorded_in_manifest: true });
        } else {
          actualMismatch.push({ id: fid, reason: "file_changed_externally" });
          if (entry["sha256"] !== inp["sha256"]) {
            stale.push({ id: fid, reason: "fingerprint_mismatch" });
          }
        }
      } else if (entry["sha256"] !== inp["sha256"]) {
        const entrySem = entry["semantic_sha256"];
        if (isValidSha256(entrySem) && isValidSha256(inpSem) && entrySem === inpSem) {
          proseOnlyById.set(fid, { id: fid, unrecorded_in_manifest: false });
        } else {
          stale.push({ id: fid, reason: "fingerprint_mismatch" });
        }
      }
    }

    const proseOnlyFiles: Array<{ id: string; unrecorded_in_manifest: boolean }> = [];
    for (const k of [...proseOnlyById.keys()].sort()) {
      const item = proseOnlyById.get(k);
      if (item) proseOnlyFiles.push(item);
    }
    let effectiveStatus = status;
    if (effectiveStatus === "current" && (stale.length > 0 || actualMismatch.length > 0)) {
      effectiveStatus = "affected";
    }

    let outputMissing = false;
    if (options.artifact === "prd") {
      const outPathStr = String(t["output_path"] ?? "").trim();
      if (outPathStr) {
        const normRes = normalizeRelPrdPath(projectRoot, outPathStr);
        const isModular =
          (normRes.ok && normRes.data.relativePosix !== "output/prd/prd.md") ||
          Boolean(t["module"]) ||
          (t["iteration"] !== null && t["iteration"] !== undefined) ||
          Boolean(t["scope_kind"]);
        if (isDirPath(join(projectRoot, "output", "prd")) || isModular) {
          if (!normRes.ok || !isFilePath(normRes.data.absolute)) {
            outputMissing = true;
            effectiveStatus = "incomplete";
          }
        }
      }
    }

    const itemResult: Record<string, unknown> = {
      target_id: t["target_id"],
      target_name: t["target_name"],
      output_path: t["output_path"],
      status: effectiveStatus,
      check_status: t["check_status"],
      affected_by: t["affected_by"],
      stale_inputs: stale,
      actual_mismatch: actualMismatch,
    };
    if (t["module"]) {
      itemResult["module"] = t["module"];
    }
    if (t["iteration"] !== null && t["iteration"] !== undefined) {
      itemResult["iteration"] = t["iteration"];
    }
    if (t["scope_kind"]) {
      itemResult["scope_kind"] = t["scope_kind"];
    }
    if (outputMissing) {
      itemResult["output_missing"] = true;
    }
    if (stale.length === 0 && actualMismatch.length === 0 && proseOnlyFiles.length > 0) {
      itemResult["prose_only_change"] = true;
      itemResult["prose_only_files"] = proseOnlyFiles;
    }
    results.push(itemResult);
  }

  if (provMissing && downstreamOutputExists(projectRoot, options.artifact, prov)) {
    results.push({
      target_id: `${options.artifact}:unknown`,
      target_name: null,
      status: "incomplete",
      check_status: "not_run",
      affected_by: [],
      stale_inputs: [],
      actual_mismatch: [],
      reason: "provenance_missing: 下游产物存在但无 Design 依据记录，请先执行 record-inputs",
    });
  }

  const payload: Record<string, unknown> = { ok: true, artifact: options.artifact, targets: results };
  if (diskSemCache && diskSemCache.failedFids.size > 0) {
    payload["semantic_failed"] = [...diskSemCache.failedFids].sort();
  }
  if (options.artifact === "prd") {
    const trackedPaths = new Set<string>();
    for (const t of targets) {
      const rawOut = String(t["output_path"] ?? "").trim();
      if (!rawOut) {
        continue;
      }
      const normRes = normalizeRelPrdPath(projectRoot, rawOut);
      if (normRes.ok) {
        trackedPaths.add(normRes.data.relativePosix);
      } else {
        let cleaned = toPosixPath(rawOut);
        while (cleaned.startsWith("./")) {
          cleaned = cleaned.slice(2);
        }
        trackedPaths.add(cleaned);
      }
    }
    const untracked = discoverPrdFiles(projectRoot).filter((p) => !trackedPaths.has(p));
    if (untracked.length > 0) {
      payload["untracked_prd_files"] = untracked;
    }
  }
  return { exitCode: 0, payload };
}
