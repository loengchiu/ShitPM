/**
 * prd-style-lint 编排入口核心。
 */

import { collectProjectGlossary } from "../../design/index.ts";
import { splitLines } from "../../lib/index.ts";
import {
  checkAvoidAliases,
  checkCrossSectionRefs,
  checkDuplicatePageIds,
  checkEmptySections,
  checkHeadingLevelJumps,
  checkModuleHeadingLevel,
  checkPlaceholders,
  checkStableIdLeak,
} from "./rules-basic-core.ts";
import {
  checkPageCodeLeaks,
  checkPrototypePixelLeaks,
  checkVersionLogProcessWords,
} from "./rules-hygiene-core.ts";
import {
  checkAcceptanceTraceLeaks,
  checkCompoundNaming,
  checkFailureRetentionContract,
  checkListPageElements,
  checkStateTransitionContract,
} from "./rules-contract-core.ts";
import { collectOfficialNames } from "./scanner-core.ts";
import {
  loadPrdWritingProfile,
  type PrdWritingProfile,
  type StyleIssue,
} from "./types-core.ts";

export interface StyleLintRunResult {
  readonly issues: StyleIssue[];
  readonly warnings: readonly string[];
}

export function runStyleLint(
  content: string,
  profile?: PrdWritingProfile,
): StyleIssue[] {
  const effectiveProfile = profile ?? loadPrdWritingProfile();
  const lines = splitLines(content);
  return [
    ...checkDuplicatePageIds(lines),
    ...checkCrossSectionRefs(lines),
    ...checkStableIdLeak(lines),
    ...checkPlaceholders(lines, effectiveProfile.placeholderPatterns),
    ...checkModuleHeadingLevel(lines, effectiveProfile.funcReqKeywords),
    ...checkHeadingLevelJumps(lines, effectiveProfile.funcReqKeywords),
    ...checkListPageElements(lines, effectiveProfile.funcReqKeywords),
    ...checkStateTransitionContract(lines),
    ...checkFailureRetentionContract(lines),
    ...checkAcceptanceTraceLeaks(lines),
    ...checkEmptySections(lines, effectiveProfile.funcReqKeywords),
    ...checkPrototypePixelLeaks(lines),
    ...checkVersionLogProcessWords(lines, effectiveProfile.funcReqKeywords),
    ...checkPageCodeLeaks(lines),
  ];
}

export function runStyleLintWithProject(
  content: string,
  projectRoot?: string | null,
  profile?: PrdWritingProfile,
): StyleIssue[] {
  return runStyleLintWithDiagnostics(content, projectRoot, profile).issues;
}

export function runStyleLintWithDiagnostics(
  content: string,
  projectRoot?: string | null,
  profile?: PrdWritingProfile,
): StyleLintRunResult {
  const issues = runStyleLint(content, profile);
  const glossary = collectProjectGlossary(projectRoot ?? "");
  issues.push(...checkAvoidAliases(content, glossary));
  const official = collectOfficialNames(projectRoot, glossary);
  issues.push(...checkCompoundNaming(splitLines(content), official.names));
  return { issues, warnings: official.warnings };
}
