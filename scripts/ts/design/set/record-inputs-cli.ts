/**
 * DesignSet `record-inputs`（含 `--auto` 推导）CLI 处理函数（4.3.0 T-1）。
 */

import { resolve } from "node:path";
import {
  isDirPath,
  parseStrictArgs,
  requireNonBlankOption,
  writeJsonStdout,
  writeStderr,
} from "../../lib/index.ts";
import { resolveAutoRecordInputs, runDesignSetRecordInputs } from "./inputs-record-core.ts";
import type { DesignSetArtifact } from "./types-core.ts";

export function runRecordInputsCli(rest: readonly string[]): number {
  const parsed = parseStrictArgs({
    args: [...rest],
    options: {
      "project-root": { type: "string" },
      auto: { type: "boolean", default: false },
      artifact: { type: "string" },
      "target-id": { type: "string" },
      "target-name": { type: "string" },
      "output-path": { type: "string" },
      "output-locator": { type: "string" },
      inputs: { type: "string" },
      module: { type: "string" },
      iteration: { type: "string" },
      "scope-kind": { type: "string" },
    },
  });
  if (!parsed.ok) {
    writeStderr(parsed.message);
    return 2;
  }
  const v = parsed.data.values;
  const rootRes = requireNonBlankOption(v["project-root"], "--project-root");
  if (!rootRes.ok || !rootRes.data) {
    writeStderr(rootRes.ok ? "缺少必填参数 --project-root" : rootRes.message);
    return 2;
  }
  const root = resolve(rootRes.data);
  if (!isDirPath(root)) {
    writeStderr(`项目根目录不存在: ${root}`);
    return 2;
  }

  let artifact: DesignSetArtifact | null = null;
  if (v["artifact"] !== undefined) {
    if (v["artifact"] === "prd" || v["artifact"] === "prototype") {
      artifact = v["artifact"];
    } else {
      writeStderr("参数 --artifact 必须为 prd 或 prototype");
      return 2;
    }
  }

  if (v["auto"] === true) {
    const outRes = requireNonBlankOption(v["output-path"], "--output-path");
    if (!outRes.ok || !outRes.data) {
      writeStderr(outRes.ok ? "record-inputs --auto 缺少必填参数 --output-path" : outRes.message);
      return 2;
    }
    const autoRes = resolveAutoRecordInputs(root, {
      outputPath: outRes.data,
      artifact,
      targetId: typeof v["target-id"] === "string" ? v["target-id"] : null,
      targetName: typeof v["target-name"] === "string" ? v["target-name"] : null,
      outputLocator: typeof v["output-locator"] === "string" ? v["output-locator"] : null,
      inputs: typeof v["inputs"] === "string" ? v["inputs"] : null,
      module: typeof v["module"] === "string" ? v["module"] : null,
      iteration: typeof v["iteration"] === "string" ? v["iteration"] : null,
      scopeKind: typeof v["scope-kind"] === "string" ? v["scope-kind"] : null,
    });
    if (!autoRes.ok) {
      writeJsonStdout({ ok: false, errors: [autoRes.message] });
      return 2;
    }
    const res = runDesignSetRecordInputs(root, autoRes.data);
    writeJsonStdout(res.payload);
    return res.exitCode;
  }

  if (!artifact) {
    writeStderr("参数 --artifact 必须为 prd 或 prototype");
    return 2;
  }
  const required = ["--target-id", "--target-name", "--output-path", "--output-locator", "--inputs"] as const;
  const vals: string[] = [];
  for (const flag of required) {
    const r = requireNonBlankOption(v[flag.slice(2)], flag);
    if (!r.ok || !r.data) {
      writeStderr(r.ok ? `record-inputs 缺少必填参数 ${flag}` : r.message);
      return 2;
    }
    vals.push(r.data);
  }
  const res = runDesignSetRecordInputs(root, {
    artifact,
    targetId: vals[0] ?? "",
    targetName: vals[1] ?? "",
    outputPath: vals[2] ?? "",
    outputLocator: vals[3] ?? "",
    inputs: vals[4] ?? "",
    module: typeof v["module"] === "string" ? v["module"] : null,
    iteration: typeof v["iteration"] === "string" ? v["iteration"] : null,
    scopeKind: typeof v["scope-kind"] === "string" ? v["scope-kind"] : null,
  });
  writeJsonStdout(res.payload);
  return res.exitCode;
}
