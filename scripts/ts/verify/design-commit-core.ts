/**
 * `design-commit` 一键合流编排核心（4.3.0 T-2）。
 *
 * 位于顶层编排域 `verify/` 以保持严格无环 DAG：
 * `verify → design`、`verify → context`，零反向依赖。
 *
 * 严格两阶段执行（100% 进程内直调，0 子进程套娃）：
 * 1. 内存只读预检（清单结构 → 术语表 → compileIndex），任一失败立即短路、零写盘；
 * 2. 预检全过后顺序写盘（sync --write → 必要时重编 → writeIndex → check-inputs → mark-stale → stage-verify）。
 */

import { resolve } from "node:path";
import { runProseMarkStale } from "../context/index.ts";
import {
  checkDesignGlossary,
  checkManifest,
  compileIndex,
  loadManifestRaw,
  runDesignSetCheckInputs,
  runDesignSetSync,
  writeIndex,
} from "../design/index.ts";
import { isDirPath, isPlainRecord, resolveExitCode, type ExitCode } from "../lib/index.ts";
import { runStageVerify } from "./stage/dispatch-core.ts";

export interface DesignCommitOptions {
  readonly projectRoot: string;
  readonly dryRun?: boolean;
  readonly requireCurrentFormat?: boolean;
  readonly strictPending?: boolean;
}

export interface DesignCommitResult {
  readonly ok: boolean;
  readonly exit_code: ExitCode;
  readonly dry_run: boolean;
  readonly index_basis: "written" | "disk";
  readonly written_steps: readonly string[];
  readonly aborted_at: string | null;
  readonly recovery_hint: string | null;
  readonly errors: readonly string[];
  readonly affected_modules: readonly unknown[];
  readonly affected_pages: readonly unknown[];
  readonly affected_targets: readonly Record<string, unknown>[];
  readonly stale_slot_ids: readonly string[];
  readonly stage_verify: Record<string, unknown> | null;
}

function extractStaleSlotIds(report: Readonly<Record<string, unknown>>): string[] {
  const files = report["files"];
  if (!Array.isArray(files)) return [];
  const ids = new Set<string>();
  for (const f of files) {
    if (!isPlainRecord(f)) continue;
    const marked = Array.isArray(f["marked"]) ? f["marked"] : [];
    const already = Array.isArray(f["already_stale"]) ? f["already_stale"] : [];
    for (const entry of [...marked, ...already]) {
      if (isPlainRecord(entry) && typeof entry["id"] === "string" && entry["id"].trim()) {
        ids.add(entry["id"].trim());
      }
    }
  }
  return [...ids].sort();
}

function collectAffectedTargets(
  artifact: "prd" | "prototype",
  payload: Readonly<Record<string, unknown>>,
): Record<string, unknown>[] {
  if (payload["ok"] !== true) return [];
  const targets = payload["targets"];
  if (!Array.isArray(targets)) return [];
  const out: Record<string, unknown>[] = [];
  for (const t of targets) {
    if (!isPlainRecord(t)) continue;
    const st = t["status"];
    if (st === "affected" || st === "incomplete") {
      out.push({
        artifact,
        target_id: t["target_id"],
        status: st,
        output_path: t["output_path"] ?? null,
      });
    }
  }
  return out;
}

function collectErrorMessages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    if (typeof item === "string") return item;
    if (isPlainRecord(item) && typeof item["message"] === "string") return item["message"];
    return JSON.stringify(item);
  });
}

function makeAbort(
  exitCode: ExitCode,
  dryRun: boolean,
  indexBasis: "written" | "disk",
  writtenSteps: readonly string[],
  abortedAt: string,
  errors: readonly string[],
  extra?: Partial<Pick<DesignCommitResult, "affected_modules" | "affected_pages" | "affected_targets" | "stale_slot_ids" | "recovery_hint">>,
): DesignCommitResult {
  const recoveryHint =
    extra?.recovery_hint ??
    (writtenSteps.length > 0
      ? `部分步骤已落盘（${writtenSteps.join(" -> ")}），已在 ${abortedAt} 中断；请修复问题后重跑 design-commit.ts 完成收口。`
      : null);
  return {
    ok: false,
    exit_code: exitCode,
    dry_run: dryRun,
    index_basis: indexBasis,
    written_steps: [...writtenSteps],
    aborted_at: abortedAt,
    recovery_hint: recoveryHint,
    errors: [...errors],
    affected_modules: extra?.affected_modules ?? [],
    affected_pages: extra?.affected_pages ?? [],
    affected_targets: extra?.affected_targets ?? [],
    stale_slot_ids: extra?.stale_slot_ids ?? [],
    stage_verify: null,
  };
}

export async function runDesignCommit(options: DesignCommitOptions): Promise<DesignCommitResult> {
  const root = resolve(options.projectRoot);
  const dryRun = Boolean(options.dryRun);
  const requireCurrentFormat = Boolean(options.requireCurrentFormat);
  const strictPending = Boolean(options.strictPending);
  const writtenSteps: string[] = [];

  if (!isDirPath(root)) {
    return makeAbort(2, dryRun, "disk", writtenSteps, "project-root", [`项目根目录不存在: ${root}`]);
  }

  // 阶段 1：严格只读内存预检（零写盘）
  const manifestRes = loadManifestRaw(root);
  if (!manifestRes.ok) {
    return makeAbort(2, dryRun, "disk", writtenSteps, "manifest", [manifestRes.message]);
  }
  const structural = checkManifest(root, manifestRes.data, { checkFingerprints: false });
  if (structural.length > 0) {
    return makeAbort(2, dryRun, "disk", writtenSteps, "manifest", structural);
  }

  const glossaryRes = checkDesignGlossary(root);
  if (!glossaryRes.ok || glossaryRes.errors.length > 0) {
    const isToolErr = Boolean(glossaryRes.manifest_error);
    const msgs = glossaryRes.errors.map((e) => e.message);
    if (glossaryRes.manifest_error) msgs.unshift(glossaryRes.manifest_error);
    return makeAbort(isToolErr ? 2 : 1, dryRun, "disk", writtenSteps, "glossary", msgs);
  }

  let compiledRes = compileIndex(root, requireCurrentFormat);
  if (!compiledRes.ok) {
    return makeAbort(2, dryRun, "disk", writtenSteps, "compile", [compiledRes.message]);
  }
  const preErrors = collectErrorMessages(compiledRes.data["errors"]);
  if (preErrors.length > 0) {
    return makeAbort(1, dryRun, "disk", writtenSteps, "compile", preErrors);
  }

  // 阶段 2A：严格只读 dry-run 预览
  if (dryRun) {
    const syncRes = runDesignSetSync(root, { write: false });
    const affectedModules = Array.isArray(syncRes.payload["affected_modules"]) ? syncRes.payload["affected_modules"] : [];
    const affectedPages = Array.isArray(syncRes.payload["affected_pages"]) ? syncRes.payload["affected_pages"] : [];
    const prdCheck = runDesignSetCheckInputs(root, { artifact: "prd" });
    const protoCheck = runDesignSetCheckInputs(root, { artifact: "prototype" });
    const checkInputsFailed = prdCheck.payload["ok"] === false || protoCheck.payload["ok"] === false;
    const affectedTargets = [
      ...collectAffectedTargets("prd", prdCheck.payload),
      ...collectAffectedTargets("prototype", protoCheck.payload),
    ];
    const markRes = runProseMarkStale(root, { dryRun: true });
    const staleSlotIds = extractStaleSlotIds(markRes.report);
    const markHasIndexErr = Boolean(markRes.report["index_error"]);
    const markHasSyntaxErr = Number(markRes.report["syntax_error_count"] ?? 0) > 0;
    const stageRes = await runStageVerify({
      stage: "design",
      projectRoot: root,
      strictPending,
      requireCurrentFormat,
      format: "json",
    });

    const errors: string[] = [];
    if (syncRes.exitCode !== 0) errors.push(...collectErrorMessages(syncRes.payload["errors"]));
    if (prdCheck.payload["ok"] === false) errors.push(...collectErrorMessages(prdCheck.payload["errors"]));
    if (protoCheck.payload["ok"] === false) errors.push(...collectErrorMessages(protoCheck.payload["errors"]));
    if (typeof markRes.report["error"] === "string") errors.push(markRes.report["error"]);
    if (markHasSyntaxErr) {
      const syntaxCount = Number(markRes.report["syntax_error_count"] ?? 0);
      errors.push(`prose-sync 标黄发现 ${syntaxCount} 处语法错误，未写盘`);
    }

    const exitCode = resolveExitCode({
      hasToolError: syncRes.exitCode === 2 || checkInputsFailed || markHasIndexErr || stageRes.exit_code === 2,
      hasBusinessFailure: syncRes.exitCode === 1 || markHasSyntaxErr || markRes.exitCode !== 0 || stageRes.exit_code === 1,
    });
    return {
      ok: exitCode === 0,
      exit_code: exitCode,
      dry_run: true,
      index_basis: "disk",
      written_steps: [],
      aborted_at: null,
      recovery_hint: null,
      errors,
      affected_modules: affectedModules,
      affected_pages: affectedPages,
      affected_targets: affectedTargets,
      stale_slot_ids: staleSlotIds,
      stage_verify: {
        ok: stageRes.ok,
        exit_code: stageRes.exit_code,
        summary: stageRes.summary,
      },
    };
  }

  // 阶段 2B：预检全过后顺序落盘
  const syncRes = runDesignSetSync(root, { write: true });
  if (syncRes.exitCode !== 0) {
    return makeAbort(2, false, "disk", writtenSteps, "sync", collectErrorMessages(syncRes.payload["errors"]));
  }
  const affectedModules = Array.isArray(syncRes.payload["affected_modules"]) ? syncRes.payload["affected_modules"] : [];
  const affectedPages = Array.isArray(syncRes.payload["affected_pages"]) ? syncRes.payload["affected_pages"] : [];
  if (syncRes.payload["written"] === true) {
    writtenSteps.push("sync");
    compiledRes = compileIndex(root, requireCurrentFormat);
    if (!compiledRes.ok) {
      return makeAbort(2, false, "disk", writtenSteps, "compile-after-sync", [compiledRes.message], {
        affected_modules: affectedModules,
        affected_pages: affectedPages,
        recovery_hint: "仅 设计集清单.json 已落盘，design-index.json 与 stale-prose.json 未改写；请修复编译问题后重跑 design-commit.ts。",
      });
    }
    const afterErrors = collectErrorMessages(compiledRes.data["errors"]);
    if (afterErrors.length > 0) {
      return makeAbort(1, false, "disk", writtenSteps, "compile-after-sync", afterErrors, {
        affected_modules: affectedModules,
        affected_pages: affectedPages,
        recovery_hint: "仅 设计集清单.json 已落盘，design-index.json 与 stale-prose.json 未改写；请修复索引错误后重跑 design-commit.ts。",
      });
    }
  }

  writeIndex(root, compiledRes.data);
  writtenSteps.push("compile");

  const prdCheck = runDesignSetCheckInputs(root, { artifact: "prd" });
  const protoCheck = runDesignSetCheckInputs(root, { artifact: "prototype" });
  if (prdCheck.payload["ok"] === false || protoCheck.payload["ok"] === false) {
    const checkErrs = [
      ...collectErrorMessages(prdCheck.payload["errors"]),
      ...collectErrorMessages(protoCheck.payload["errors"]),
    ];
    return makeAbort(2, false, "written", writtenSteps, "check-inputs", checkErrs, {
      affected_modules: affectedModules,
      affected_pages: affectedPages,
    });
  }
  const affectedTargets = [
    ...collectAffectedTargets("prd", prdCheck.payload),
    ...collectAffectedTargets("prototype", protoCheck.payload),
  ];

  const markRes = runProseMarkStale(root, { dryRun: false });
  const staleSlotIds = extractStaleSlotIds(markRes.report);
  if (markRes.report["index_error"]) {
    const msg = typeof markRes.report["error"] === "string" ? markRes.report["error"] : String(markRes.report["index_error"]);
    return makeAbort(2, false, "written", writtenSteps, "mark-stale", [msg], {
      affected_modules: affectedModules,
      affected_pages: affectedPages,
      affected_targets: affectedTargets,
      stale_slot_ids: staleSlotIds,
    });
  }
  const syntaxCount = Number(markRes.report["syntax_error_count"] ?? 0);
  if (syntaxCount > 0 || markRes.exitCode !== 0) {
    return makeAbort(1, false, "written", writtenSteps, "mark-stale", [`prose-sync 标黄发现 ${syntaxCount} 处语法错误，未写盘`], {
      affected_modules: affectedModules,
      affected_pages: affectedPages,
      affected_targets: affectedTargets,
      stale_slot_ids: staleSlotIds,
    });
  }
  writtenSteps.push("mark-stale");

  const stageRes = await runStageVerify({
    stage: "design",
    projectRoot: root,
    strictPending,
    requireCurrentFormat,
    format: "json",
  });
  const exitCode = resolveExitCode({
    hasToolError: stageRes.exit_code === 2,
    hasBusinessFailure: stageRes.exit_code === 1,
  });
  return {
    ok: exitCode === 0,
    exit_code: exitCode,
    dry_run: false,
    index_basis: "written",
    written_steps: writtenSteps,
    aborted_at: null,
    recovery_hint: null,
    errors: [],
    affected_modules: affectedModules,
    affected_pages: affectedPages,
    affected_targets: affectedTargets,
    stale_slot_ids: staleSlotIds,
    stage_verify: {
      ok: stageRes.ok,
      exit_code: stageRes.exit_code,
      summary: stageRes.summary,
    },
  };
}
