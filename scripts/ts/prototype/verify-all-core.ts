/**
 * 原型 7 合 1 单次起服只读验收编排核心（迁自 scripts/prototype-verify-all.mjs，4.2.7 T-3 拆解增强）。
 *
 * 自研 5 项检查（spm-audit / prototype-consistency / prototype-inspect / scaffold-check / mark-check）
 * 全部进程内直调，仅只读上游 `scripts/tone.mjs` 通过 `verify-all/tone-steps-core.ts` 受限子进程调用。
 */

import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { isPlainRecord, resolveWithinRoot } from "../lib/index.ts";
import { runSpmPrototypeAudit } from "./audit-core.ts";
import { runPrototypeConsistencyCheck } from "./consistency/report-core.ts";
import { inspectPrototype } from "./inspect/runner-core.ts";
import { startStaticServer } from "./inspect/server-core.ts";
import { runPrototypeMarkCheck } from "./mark-check/report-core.ts";
import { configureInspectorStub, runToneAuditStep, runToneVerifyStep } from "./verify-all/tone-steps-core.ts";
import {
  DEFAULT_TONE_AUDIT_TIMEOUT_MS,
  DEFAULT_TONE_VERIFY_TIMEOUT_MS,
  resolveExecutionScope,
  validateVerifyAllOptions,
  type PrototypeScaffoldChecker,
  type PrototypeVerifyAllOptions,
  type VerifyAllResult,
  type VerifyAllStep,
} from "./verify-all/types-core.ts";

export * from "./verify-all/types-core.ts";

function stepErrorField(
  exitCode: number,
  data: Readonly<Record<string, unknown>>,
): { readonly error?: string } {
  if (typeof data["error"] === "string" && data["error"].trim()) {
    return { error: data["error"].trim() };
  }
  if (exitCode === 2 && Array.isArray(data["errors"]) && isPlainRecord(data["errors"][0])) {
    const firstMsg = data["errors"][0]["message"];
    if (typeof firstMsg === "string" && firstMsg.trim()) return { error: firstMsg.trim() };
  }
  return {};
}

function isInsideDir(baseDir: string, candidate: string): boolean {
  return resolveWithinRoot(baseDir, candidate, {
    allowRoot: true,
    checkRealpath: existsSync(baseDir),
    rejectTraversal: false,
  }).ok;
}

function toPlainRecord(value: unknown): Readonly<Record<string, unknown>> {
  return isPlainRecord(value) ? value : {};
}

function runSpmAuditInProcess(prototypeDir: string): VerifyAllStep {
  const started = Date.now();
  const res = runSpmPrototypeAudit(prototypeDir);
  const seconds = (Date.now() - started) / 1000;
  const data = toPlainRecord(res.payload);
  const scanned = Array.isArray(data["scanned_files"]) ? data["scanned_files"] : [];
  const ok = res.exitCode === 0 && scanned.length > 0;
  return { id: "spm-audit", name: "ShitPM 原型专属审计", status: ok ? "passed" : "failed", exit_code: res.exitCode, seconds, scanned_files: scanned.length, ...stepErrorField(res.exitCode, data) };
}

function runConsistencyInProcess(root: string, hasDesign: boolean, prototypeOnly: boolean, mod: string | null): VerifyAllStep {
  const id = "prototype-consistency";
  const name = "Prototype/Design 一致性检查";
  if (!hasDesign) {
    return prototypeOnly
      ? { id, name, status: "skipped", reason: "缺少 output/design；已显式传 --prototype-only" }
      : { id, name, status: "failed", error: "缺少 output/design，默认判失败；如需跳过请显式传 --prototype-only" };
  }
  const started = Date.now();
  const res = runPrototypeConsistencyCheck({ projectRoot: root, module: mod });
  const seconds = (Date.now() - started) / 1000;
  const data = toPlainRecord(res.payload);
  const oos = data["out_of_scope_baseline"];
  return {
    id,
    name,
    status: res.exitCode === 0 ? "passed" : "failed",
    exit_code: res.exitCode,
    seconds,
    errors: Array.isArray(data["errors"]) ? data["errors"].length : data["error_count"],
    ...(oos ? { out_of_scope_baseline: oos } : {}),
    ...stepErrorField(res.exitCode, data),
  };
}

async function runInspectInProcess(
  root: string,
  baseUrl: string,
  options: PrototypeVerifyAllOptions,
): Promise<VerifyAllStep> {
  const started = Date.now();
  const res = await inspectPrototype({
    projectRoot: root,
    prototypeDir: "",
    baseUrl,
    extraRoutes: options.extraRoutes ?? [],
    module: options.module ?? null,
    roles: options.roles ?? null,
    routes: options.routes ?? null,
    concurrency: options.concurrency ?? 1,
    timeoutMs: options.timeoutMs ?? null,
    outDir: "",
    screenshots: "none",
    viewportWidth: 1440,
    viewportHeight: 900,
    headed: false,
    probeModals: true,
    playwrightLookup: options.playwrightLookup,
  });
  const seconds = (Date.now() - started) / 1000;
  const data = toPlainRecord(res.payload);
  const ok = res.exitCode === 0 && res.payload.ok === true;
  return {
    id: "prototype-inspect",
    name: "浏览器巡检",
    status: ok ? "passed" : "failed",
    exit_code: res.exitCode,
    seconds,
    issues: Array.isArray(data["issues"]) ? data["issues"].length : undefined,
    summary: data["summary"],
    ...stepErrorField(res.exitCode, data),
  };
}

function runScaffoldInProcess(
  scaffoldCheck: PrototypeScaffoldChecker,
  root: string,
  hasDesign: boolean,
  prototypeOnly: boolean,
  mod: string | null,
): VerifyAllStep {
  const id = "scaffold-check";
  const name = "脚手架只读门禁";
  if (!hasDesign) {
    return prototypeOnly
      ? { id, name, status: "skipped", reason: "缺少 output/design；已显式传 --prototype-only" }
      : { id, name, status: "failed", error: "缺少 output/design，默认判失败；如需跳过请显式传 --prototype-only" };
  }
  const started = Date.now();
  const res = scaffoldCheck(root, { target: "prototype", module: mod, skipConsistency: true });
  const seconds = (Date.now() - started) / 1000;
  const data = res.report;
  const oos = data["out_of_scope_baseline"];
  return {
    id,
    name,
    status: res.exitCode === 0 ? "passed" : "failed",
    exit_code: res.exitCode,
    seconds,
    ...(Array.isArray(data["errors"]) ? { errors: data["errors"].length } : {}),
    ...(oos ? { out_of_scope_baseline: oos } : {}),
    ...stepErrorField(res.exitCode, data),
  };
}

function runMarkCheckInProcess(root: string, allowStaleWarn: boolean, mod: string | null): VerifyAllStep {
  const id = "mark-check";
  const name = "Prototype Mark 同源与锚点校验";
  if (!existsSync(join(root, "output", "prototype", "mark", "notes.md"))) {
    return { id, name, status: "skipped", reason: "缺少 output/prototype/mark/notes.md" };
  }
  const started = Date.now();
  const res = runPrototypeMarkCheck(root, { allowStaleWarn, module: mod });
  const seconds = (Date.now() - started) / 1000;
  const data = toPlainRecord(res.payload);
  const ok = res.exitCode === 0 && res.payload.ok === true;
  const stats = isPlainRecord(data["stats"]) ? data["stats"] : {};
  const oos = data["out_of_scope_baseline"];
  return {
    id,
    name,
    status: ok ? "passed" : "failed",
    exit_code: res.exitCode,
    seconds,
    ...(Array.isArray(data["errors"]) ? { errors: data["errors"].length } : {}),
    ...(Array.isArray(data["warnings"]) ? { warnings: data["warnings"].length } : {}),
    ...(typeof stats["stale_prose"] === "number" ? { stale_prose: stats["stale_prose"] } : {}),
    ...(oos ? { out_of_scope_baseline: oos } : {}),
    ...stepErrorField(res.exitCode, data),
  };
}

export async function runPrototypeVerifyAll(options: PrototypeVerifyAllOptions): Promise<VerifyAllResult> {
  const optErr = validateVerifyAllOptions(options);
  if (optErr) {
    return {
      exitCode: 2,
      payload: { ok: false, exit_reason: "fatal_input_error", error: optErr },
    };
  }
  const root = resolve(options.projectRoot);
  const prototypeDir = join(root, "output", "prototype");
  if (!existsSync(join(prototypeDir, "index.html"))) {
    return {
      exitCode: 2,
      payload: { ok: false, exit_reason: "fatal_input_error", error: `原型入口缺失: ${join(prototypeDir, "index.html")}` },
    };
  }
  const hasDesign = existsSync(join(root, "output", "design"));
  let reviewOutDir: string | null = null;
  if (options.reviewPackDir) {
    reviewOutDir = resolve(options.reviewPackDir);
    const violation = isInsideDir(root, reviewOutDir)
      ? `--review-pack-dir 不得位于项目根目录内: ${reviewOutDir}`
      : isInsideDir(options.toneCacheDir, reviewOutDir)
        ? `--review-pack-dir 不得位于 tone-cache 内: ${reviewOutDir}`
        : null;
    if (violation) {
      return { exitCode: 2, payload: { ok: false, exit_reason: "fatal_input_error", error: violation } };
    }
  }

  const mod = options.module ?? null;
  const prototypeOnly = Boolean(options.prototypeOnly);
  const allViewports = Boolean(options.allViewports);
  const allowStaleWarn = Boolean(options.allowStaleWarn);
  const skipTone = Boolean(options.skipTone);
  const toneOnly = Boolean(options.toneOnly);
  const auditTimeoutMs = options.toneAuditTimeoutMs ?? DEFAULT_TONE_AUDIT_TIMEOUT_MS;
  const verifyTimeoutMs = options.toneVerifyTimeoutMs ?? DEFAULT_TONE_VERIFY_TIMEOUT_MS;
  const baseEnv = options.baseEnv ?? {};
  const scopeInfo = resolveExecutionScope(options);

  const started = Date.now();
  const { server, baseUrl } = await startStaticServer(prototypeDir);
  let tempDir: string | null = null;
  const steps: VerifyAllStep[] = [];
  try {
    if (skipTone) {
      steps.push({ id: "tone-audit", name: "Tone 静态审计", status: "skipped", reason: "已传 --skip-tone" });
      steps.push({ id: "tone-verify", name: "Tone 视觉验证", status: "skipped", reason: "已传 --skip-tone" });
    } else {
      configureInspectorStub(server);
      let verifyOut: string;
      if (reviewOutDir) {
        mkdirSync(reviewOutDir, { recursive: true });
        verifyOut = reviewOutDir;
      } else {
        tempDir = mkdtempSync(join(tmpdir(), "spm-prototype-verify-"));
        verifyOut = join(tempDir, "verify");
      }
      steps.push(await runToneAuditStep(options.toneScriptPath, prototypeDir, baseEnv, auditTimeoutMs));
      steps.push(await runToneVerifyStep(options.toneScriptPath, options.toneCacheDir, baseUrl, verifyOut, Boolean(reviewOutDir), allViewports, baseEnv, verifyTimeoutMs, Boolean(options.motion)));
    }

    if (toneOnly) {
      const skipReason = "已传 --tone-only，跳过非 Tone 步骤";
      steps.push({ id: "spm-audit", name: "ShitPM 原型专属审计", status: "skipped", reason: skipReason });
      steps.push({ id: "prototype-consistency", name: "Prototype/Design 一致性检查", status: "skipped", reason: skipReason });
      steps.push({ id: "prototype-inspect", name: "浏览器巡检", status: "skipped", reason: skipReason });
      steps.push({ id: "scaffold-check", name: "脚手架只读门禁", status: "skipped", reason: skipReason });
      steps.push({ id: "mark-check", name: "Prototype Mark 同源与锚点校验", status: "skipped", reason: skipReason });
    } else {
      steps.push(runSpmAuditInProcess(prototypeDir));
      steps.push(runConsistencyInProcess(root, hasDesign, prototypeOnly, mod));
      steps.push(await runInspectInProcess(root, baseUrl, options));
      steps.push(runScaffoldInProcess(options.scaffoldCheck, root, hasDesign, prototypeOnly, mod));
      steps.push(runMarkCheckInProcess(root, allowStaleWarn, mod));
    }
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  }

  const failed = steps.filter((item) => item.status === "failed");
  const hasExit2 = steps.some((item) => item.status === "failed" && item.exit_code === 2);
  let outOfScopeBaseline: Record<string, unknown> | null = null;
  if (mod) {
    const byStep: Record<string, number> = {};
    let totalCount = 0;
    let totalRed = 0;
    let totalRisk = 0;
    for (const step of steps) {
      const b = step["out_of_scope_baseline"];
      if (isPlainRecord(b) && typeof b["count"] === "number" && b["count"] > 0) {
        byStep[step.id] = b["count"];
        totalCount += b["count"];
        totalRed += Number(b["red_count"] ?? 0);
        totalRisk += Number(b["risk_count"] ?? 0);
      }
    }
    if (totalCount > 0) {
      outOfScopeBaseline = { module: mod, count: totalCount, red_count: totalRed, risk_count: totalRisk, by_step: byStep };
    }
  }
  const exitCode: 0 | 1 | 2 = hasExit2 ? 2 : failed.length > 0 ? 1 : 0;
  return {
    exitCode,
    payload: {
      ok: failed.length === 0,
      project_root: root,
      prototype_dir: prototypeDir,
      base_url: baseUrl,
      single_server: true,
      prototype_only: prototypeOnly,
      has_design: hasDesign,
      is_partial: scopeInfo.isPartial,
      is_sliced: scopeInfo.isSliced,
      execution_scope: scopeInfo.executionScope,
      partial_reasons: scopeInfo.partialReasons,
      slice: scopeInfo.slice,
      ...(mod ? { module: mod } : {}),
      ...(outOfScopeBaseline ? { out_of_scope_baseline: outOfScopeBaseline } : {}),
      seconds: (Date.now() - started) / 1000,
      summary: {
        total: steps.length,
        passed: steps.filter((item) => item.status === "passed").length,
        failed: failed.length,
        skipped: steps.filter((item) => item.status === "skipped").length,
      },
      steps,
    },
  };
}
