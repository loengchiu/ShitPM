/**
 * `stage-bootstrap` 一键启动编排核心（4.3.0 T-3）。
 *
 * 100% 进程内合并 `collectContext` + `sliceIndex`（可选 `--module`）+ `compileContextPack`。
 * 传 `--module` 时先切片校验（未知/重名/planned 均 fail-closed 零写盘），
 * 再以 `skipDesignFragment: true` 编译上下文包并保留 `closure_source_hashes` 以兼容 `--verify-run`。
 */

import { resolve } from "node:path";
import { sliceIndex } from "../design/index.ts";
import { isDirPath, type ExitCode } from "../lib/index.ts";
import { compileContextPack } from "./pack/compile-core.ts";
import type { ContextMode, ContextStage } from "./pack/types-core.ts";
import { collectContext } from "./stage-context-core.ts";

export interface StageBootstrapOptions {
  readonly projectRoot: string;
  readonly bundleRoot: string;
  readonly stage: ContextStage;
  readonly mode?: ContextMode;
  readonly pass?: string;
  readonly role?: string;
  readonly packs?: readonly string[];
  readonly cards?: readonly string[];
  readonly examples?: readonly string[];
  readonly module?: string;
  readonly page?: string;
  readonly applicabilityJson?: string;
  readonly outputDir?: string;
  readonly maxTokens?: number;
  readonly failOnBudget?: boolean;
  readonly dryRun?: boolean;
}

export interface StageBootstrapResult {
  readonly ok: boolean;
  readonly exit_code: ExitCode;
  readonly payload: Record<string, unknown>;
}

export function runStageBootstrap(options: StageBootstrapOptions): StageBootstrapResult {
  const projectRoot = resolve(options.projectRoot);
  const bundleRoot = resolve(options.bundleRoot);
  if (!isDirPath(projectRoot)) {
    return {
      ok: false,
      exit_code: 2,
      payload: { ok: false, aborted_at: "project-root", error: `项目根目录不存在: ${projectRoot}` },
    };
  }

  let stageContext: Record<string, unknown>;
  try {
    stageContext = collectContext(projectRoot, { bundleRoot });
  } catch (err) {
    return {
      ok: false,
      exit_code: 2,
      payload: {
        ok: false,
        aborted_at: "stage-context",
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }

  // 先切片校验，遇未知/重名/planned 模块立即 fail-closed 零写盘
  let sliceData: Record<string, unknown> | null = null;
  if (options.module) {
    const sliceRes = sliceIndex(projectRoot, options.module, options.page ?? null);
    if (!sliceRes.ok) {
      return {
        ok: false,
        exit_code: sliceRes.error.exitCode,
        payload: {
          ok: false,
          aborted_at: "slice",
          error: {
            code: sliceRes.error.code,
            message: sliceRes.error.message,
            ...(sliceRes.error.extra ?? {}),
          },
        },
      };
    }
    sliceData = sliceRes.data;
  }

  const packRes = compileContextPack({
    projectRoot,
    bundleRoot,
    stage: options.stage,
    mode: options.mode,
    pass: options.pass,
    role: options.role,
    packs: options.packs,
    cards: options.cards,
    examples: options.examples,
    module: options.module,
    page: options.page,
    skipDesignFragment: Boolean(options.module),
    applicabilityJson: options.applicabilityJson,
    outputDir: options.outputDir,
    dryRun: options.dryRun,
    maxTokens: options.maxTokens,
    failOnBudget: options.failOnBudget,
  });

  if (!packRes.ok) {
    return {
      ok: false,
      exit_code: packRes.exitCode,
      payload: {
        ok: false,
        aborted_at: "context-pack",
        error: packRes.error,
      },
    };
  }

  return {
    ok: true,
    exit_code: 0,
    payload: {
      ok: true,
      dry_run: Boolean(options.dryRun),
      stage_context: stageContext,
      slice: sliceData,
      context_pack: packRes.payload,
    },
  };
}
