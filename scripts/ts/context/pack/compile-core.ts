/**
 * context-pack 编译核心纯函数（从 context-pack.ts 抽离，4.3.0 T-3）。
 *
 * 零 `process.exit()`、零 `stdout` 副作用；当 `skipDesignFragment: true` 时仍计算并
 * 落盘 `closure_source_hashes`（或 `page_slice_meta`），确保 `--verify-run` 兼容。
 */

import { isAbsolute, join, resolve } from "node:path";
import { estimateTokens, sha256FileText, writeUtf8 } from "../../lib/index.ts";
import { buildSections, loadContextManifest, manifestPath, resolvePackSections } from "./manifest-core.ts";
import { extractDesignFragment } from "./slice-core.ts";
import {
  DESIGN_FRAGMENT_PACK,
  expectedContextRoot,
  parseJsonMapping,
  validateOutputDir,
  type BudgetInfo,
  type ContextError,
  type ContextMode,
  type ContextStage,
  type PageSliceMeta,
} from "./types-core.ts";
import { writeRun } from "./verify-core.ts";

export interface CompileContextPackOptions {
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
  readonly skipDesignFragment?: boolean;
  readonly applicabilityJson?: string;
  readonly outputDir?: string;
  readonly dryRun?: boolean;
  readonly maxTokens?: number;
  readonly failOnBudget?: boolean;
}

export type CompileContextPackResult =
  | { readonly ok: true; readonly exitCode: 0; readonly payload: Record<string, unknown> }
  | { readonly ok: false; readonly exitCode: 1 | 2; readonly error: string };

export function compileContextPack(options: CompileContextPackOptions): CompileContextPackResult {
  const projectRoot = resolve(options.projectRoot);
  const bundleRoot = resolve(options.bundleRoot);
  const stage = options.stage;
  const started = performance.now();

  try {
    const manifest = loadContextManifest(bundleRoot);
    const appRaw = options.applicabilityJson;
    const applicability = parseJsonMapping(
      appRaw ? (isAbsolute(appRaw) ? appRaw : join(projectRoot, appRaw)) : undefined,
    );
    const { selectedPacks: initialPacks, packSections } = resolvePackSections(
      manifest,
      stage,
      options.mode,
      options.pass,
      options.packs ?? [],
      options.cards ?? [],
      options.examples ?? [],
      applicability,
      options.role,
    );
    const sectionData = buildSections(bundleRoot, manifest, Object.values(packSections).flat());
    let selectedPacks = initialPacks;
    let pageSliceMeta: PageSliceMeta | null = null;
    let closureSourceHashes: Readonly<Record<string, string>> | undefined;

    if (options.module) {
      const fragment = extractDesignFragment(projectRoot, options.module, options.page);
      pageSliceMeta = fragment.page_slice_meta ?? null;
      closureSourceHashes = fragment.closure_source_hashes;
      if (!options.skipDesignFragment) {
        sectionData.push(fragment);
        selectedPacks = [...new Set([...selectedPacks, DESIGN_FRAGMENT_PACK])];
        packSections[DESIGN_FRAGMENT_PACK] = [fragment.id];
      }
    }

    const tokens = estimateTokens(sectionData.map((s) => s.content).join("\n"));
    const maxTokens = options.maxTokens;
    const budget: BudgetInfo = maxTokens !== undefined
      ? {
          max_tokens: maxTokens,
          tokens,
          within_budget: tokens <= maxTokens,
          method: "heuristic-cjk-0.6-non-cjk-0.25",
          ...(tokens > maxTokens ? { warning: `上下文估算约 ${tokens} token，超过预算 ${maxTokens} token` } : {}),
        }
      : {};
    if (maxTokens !== undefined && tokens > maxTokens && options.failOnBudget) {
      return { ok: false, exitCode: 1, error: budget.warning ?? "超出上下文预算" };
    }

    if (options.dryRun) {
      const sources = [...new Set(sectionData.map((s) => s.source))].sort();
      return {
        ok: true,
        exitCode: 0,
        payload: {
          stage,
          mode: options.mode ?? null,
          pass: options.pass ?? null,
          role: options.role ?? null,
          module: options.module ?? null,
          bundle_root: bundleRoot,
          requested_packs: selectedPacks,
          sections: sectionData.map((s) => s.id),
          sources,
          source_file_count: sources.length,
          section_count: sectionData.length,
          characters: sectionData.reduce((a, s) => a + s.characters, 0),
          lines: sectionData.reduce((a, s) => a + s.lines, 0),
          tokens,
          budget,
          ...(pageSliceMeta ? { page: pageSliceMeta.page_key, page_slice_meta: pageSliceMeta } : {}),
        },
      };
    }

    let outputDir = options.outputDir
      ? (isAbsolute(options.outputDir) ? options.outputDir : join(projectRoot, options.outputDir))
      : undefined;
    if (pageSliceMeta) {
      const expectedPageDir = join(expectedContextRoot(projectRoot, stage), "pages", pageSliceMeta.page_key);
      if (outputDir && resolve(outputDir) !== resolve(expectedPageDir)) {
        return {
          ok: false,
          exitCode: 2,
          error: `带 --page 时输出目录固定为: ${expectedPageDir}；收到: ${outputDir}`,
        };
      }
      outputDir = expectedPageDir;
    } else if (!outputDir) {
      outputDir = expectedContextRoot(projectRoot, stage);
    }
    outputDir = validateOutputDir(projectRoot, stage, outputDir);

    const record = writeRun(
      stage,
      options.mode ?? null,
      options.pass ?? null,
      selectedPacks,
      packSections,
      sectionData,
      outputDir,
      applicability,
      {
        bundleRoot,
        manifestHash: sha256FileText(manifestPath(bundleRoot)),
        role: options.role ?? null,
        budget,
        durationMs: Math.round(performance.now() - started),
        module: options.module ?? null,
        pageSliceMeta,
      },
    );

    if (
      options.skipDesignFragment &&
      !pageSliceMeta &&
      closureSourceHashes &&
      Object.keys(closureSourceHashes).length > 0
    ) {
      const patched = { ...record, closure_source_hashes: closureSourceHashes };
      writeUtf8(join(outputDir, "run.json"), `${JSON.stringify(patched, null, 2)}\n`);
      return { ok: true, exitCode: 0, payload: patched };
    }
    return { ok: true, exitCode: 0, payload: { ...record } };
  } catch (err) {
    const cErr: ContextError = err instanceof Error ? err : new Error(String(err));
    return { ok: false, exitCode: cErr.isToolError ? 2 : 1, error: cErr.message };
  }
}
