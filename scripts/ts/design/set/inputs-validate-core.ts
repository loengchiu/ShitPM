/**
 * DesignSet 下游 provenance 校验与产物存在性探测核心（从 inputs-core.ts 拆分）。
 */

import { join } from "node:path";
import {
  VALID_SCOPE_KINDS,
  discoverPrdFiles,
  isDirPath,
  isFilePath,
  isPlainRecord,
  normalizeRelPrdPath,
} from "../../lib/index.ts";
import {
  ID_RE,
  SCHEMA_INPUTS,
  VALID_CHECK_SET,
  VALID_CHECK_STATUS,
  VALID_TARGET_SET,
  VALID_TARGET_STATUS,
  isValidSha256,
  type DesignSetArtifact,
} from "./types-core.ts";

export const VALID_SCOPE_KIND_SET: ReadonlySet<string> = new Set(VALID_SCOPE_KINDS);

export function validateProvenance(
  data: Readonly<Record<string, unknown>>,
  artifact: DesignSetArtifact,
): string[] {
  const problems: string[] = [];
  if (data["schema_version"] !== SCHEMA_INPUTS) {
    problems.push(`schema_version 必须为 ${SCHEMA_INPUTS}`);
  }
  if (data["artifact"] !== artifact) {
    problems.push(`artifact 必须为 ${artifact}`);
  }
  const targets = data["targets"];
  if (!Array.isArray(targets)) {
    problems.push("targets 必须是数组");
    return problems;
  }
  const seen = new Set<string>();
  for (let i = 0; i < targets.length; i += 1) {
    const t = targets[i];
    if (!isPlainRecord(t)) {
      problems.push(`targets[${i}] 必须是对象`);
      continue;
    }
    const tid = t["target_id"];
    if (typeof tid !== "string" || !tid) {
      problems.push(`targets[${i}].target_id 必须是非空字符串`);
    } else if (seen.has(tid)) {
      problems.push(`重复 target_id: ${tid}`);
    } else {
      seen.add(tid);
    }
    const status = t["status"];
    if (typeof status !== "string" || !VALID_TARGET_SET.has(status)) {
      problems.push(`targets[${i}].status 只允许 ${JSON.stringify(VALID_TARGET_STATUS)}`);
    }
    const checkStatus = t["check_status"];
    if (typeof checkStatus !== "string" || !VALID_CHECK_SET.has(checkStatus)) {
      problems.push(`targets[${i}].check_status 只允许 ${JSON.stringify(VALID_CHECK_STATUS)}`);
    }
    if ("module" in t && (typeof t["module"] !== "string" || !t["module"].trim())) {
      problems.push(`targets[${i}].module 必须是非空字符串`);
    }
    if ("iteration" in t && t["iteration"] !== null && typeof t["iteration"] !== "string") {
      problems.push(`targets[${i}].iteration 必须是字符串或 null`);
    }
    if ("scope_kind" in t && (typeof t["scope_kind"] !== "string" || !VALID_SCOPE_KIND_SET.has(t["scope_kind"]))) {
      problems.push(`targets[${i}].scope_kind 只允许 ${JSON.stringify(VALID_SCOPE_KINDS)}`);
    }
    const affected = t["affected_by"];
    if (!Array.isArray(affected) || !affected.every((a) => typeof a === "string" && ID_RE.test(a))) {
      problems.push(`targets[${i}].affected_by 必须是 Design ID 数组`);
    }
    const inputs = t["design_inputs"];
    if (!Array.isArray(inputs)) {
      problems.push(`targets[${i}].design_inputs 必须是数组`);
    } else {
      for (let j = 0; j < inputs.length; j += 1) {
        const inp = inputs[j];
        if (!isPlainRecord(inp)) {
          problems.push(`targets[${i}].design_inputs[${j}] 必须是对象`);
          continue;
        }
        if (typeof inp["id"] !== "string" || !ID_RE.test(inp["id"])) {
          problems.push(`targets[${i}].design_inputs[${j}].id 非法`);
        }
        if (!isValidSha256(inp["sha256"])) {
          problems.push(`targets[${i}].design_inputs[${j}].sha256 必须是 64 位小写十六进制`);
        }
        if ("semantic_sha256" in inp && !isValidSha256(inp["semantic_sha256"])) {
          problems.push(`targets[${i}].design_inputs[${j}].semantic_sha256 必须是 64 位小写十六进制`);
        }
      }
    }
  }
  return problems;
}

export function downstreamOutputExists(
  projectRoot: string,
  artifact: DesignSetArtifact,
  provData: Readonly<Record<string, unknown>>,
): boolean {
  if (artifact === "prd") {
    if (discoverPrdFiles(projectRoot).length > 0) {
      return true;
    }
    const targets = Array.isArray(provData["targets"]) ? provData["targets"] : [];
    for (const t of targets) {
      if (!isPlainRecord(t)) {
        continue;
      }
      const out = String(t["output_path"] ?? "").trim();
      if (!out) {
        continue;
      }
      const normRes = normalizeRelPrdPath(projectRoot, out);
      if (normRes.ok && isFilePath(normRes.data.absolute)) {
        return true;
      }
    }
    return false;
  }
  return isDirPath(join(projectRoot, "output", "prototype")) && isDirPath(join(projectRoot, "output", "prototype", "src"));
}
