/**
 * context-pack manifest 加载、章节读取、角色白名单校验与 pack 选择解析。
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  isFilePath,
  isPlainRecord,
  readJsonFile,
  readUtf8Safe,
  resolveWithinRoot,
  sha256Text,
} from "../../lib/index.ts";
import {
  MANIFEST_REL_POSIX,
  countLines,
  makeContextError,
  toStringArray,
  toStringArrayRecord,
  type BuiltSection,
  type ContextManifest,
  type ContextPackSpec,
  type ContextSectionSpec,
  type ContextStageSpec,
  type SubagentRoleSpec,
} from "./types-core.ts";

export function manifestPath(bundleRoot: string): string {
  return join(bundleRoot, "contracts", "context-loading.manifest.json");
}

function parseSectionSpec(raw: unknown, id: string): ContextSectionSpec {
  if (!isPlainRecord(raw)) {
    throw makeContextError(`上下文装载清单章节格式错误: ${id}`, true);
  }
  const stage = typeof raw["stage"] === "string" ? raw["stage"] : "";
  const source = typeof raw["source"] === "string" ? raw["source"] : "";
  const selector = typeof raw["selector"] === "string" ? raw["selector"] : undefined;
  const shared = typeof raw["shared"] === "boolean" ? raw["shared"] : undefined;
  const reuse_note = typeof raw["reuse_note"] === "string" ? raw["reuse_note"] : undefined;
  return { stage, source, selector, shared, reuse_note };
}

function parsePackSpec(raw: unknown): ContextPackSpec {
  if (!isPlainRecord(raw)) {
    return {};
  }
  const out: {
    purpose?: string;
    sections?: string[];
    mode_sections?: Record<string, string[]>;
    card_sections?: Record<string, string[]>;
    example_sections?: Record<string, string[]>;
  } = {};
  if (typeof raw["purpose"] === "string") {
    out.purpose = raw["purpose"];
  }
  if ("sections" in raw) {
    out.sections = toStringArray(raw["sections"]);
  }
  if ("mode_sections" in raw) {
    out.mode_sections = toStringArrayRecord(raw["mode_sections"]);
  }
  if ("card_sections" in raw) {
    out.card_sections = toStringArrayRecord(raw["card_sections"]);
  }
  if ("example_sections" in raw) {
    out.example_sections = toStringArrayRecord(raw["example_sections"]);
  }
  return out;
}

function parseStageSpec(raw: unknown): ContextStageSpec {
  if (!isPlainRecord(raw)) {
    return {};
  }
  const passes = isPlainRecord(raw["passes"]) ? toStringArrayRecord(raw["passes"]) : {};
  const packs: Record<string, ContextPackSpec> = {};
  if (isPlainRecord(raw["packs"])) {
    for (const [k, v] of Object.entries(raw["packs"])) {
      packs[k] = parsePackSpec(v);
    }
  }
  return { passes, packs };
}

function parseSubagentRoles(raw: unknown): Record<string, SubagentRoleSpec> {
  const roles: Record<string, SubagentRoleSpec> = {};
  if (!isPlainRecord(raw)) {
    return roles;
  }
  for (const [roleName, roleRaw] of Object.entries(raw)) {
    if (!isPlainRecord(roleRaw)) {
      continue;
    }
    const allowed: Record<string, { passes: string[]; packs: string[] }> = {};
    if (isPlainRecord(roleRaw["allowed"])) {
      for (const [stageName, stageRaw] of Object.entries(roleRaw["allowed"])) {
        if (!isPlainRecord(stageRaw)) {
          continue;
        }
        allowed[stageName] = {
          passes: toStringArray(stageRaw["passes"]),
          packs: toStringArray(stageRaw["packs"]),
        };
      }
    }
    roles[roleName] = { allowed };
  }
  return roles;
}

export function loadContextManifest(bundleRoot: string): ContextManifest {
  const path = manifestPath(bundleRoot);
  if (!isFilePath(path)) {
    throw makeContextError(`上下文装载清单不存在: ${path}`, true);
  }
  const res = readJsonFile(path);
  if (!res.ok) {
    throw makeContextError(`上下文装载清单格式错误: ${path}: ${res.message}`, true);
  }
  if (!isPlainRecord(res.data)) {
    throw makeContextError(`上下文装载清单格式错误: ${path}: 根节点必须是对象`, true);
  }
  const version = res.data["version"];
  if (version !== 1) {
    throw makeContextError(`不支持的上下文装载清单版本: ${String(version)}`, true);
  }
  const stages: Record<string, ContextStageSpec> = {};
  if (isPlainRecord(res.data["stages"])) {
    for (const [stageName, stageRaw] of Object.entries(res.data["stages"])) {
      stages[stageName] = parseStageSpec(stageRaw);
    }
  }
  const sections: Record<string, ContextSectionSpec> = {};
  if (isPlainRecord(res.data["sections"])) {
    for (const [secId, secRaw] of Object.entries(res.data["sections"])) {
      sections[secId] = parseSectionSpec(secRaw, secId);
    }
  }
  const subagent_roles = parseSubagentRoles(res.data["subagent_roles"]);
  return { version: 1, stages, sections, subagent_roles };
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let offset = 0;
  while (true) {
    const idx = haystack.indexOf(needle, offset);
    if (idx === -1) {
      return count;
    }
    count += 1;
    offset = idx + needle.length;
  }
}

export function readSection(
  bundleRoot: string,
  sectionId: string,
  spec: ContextSectionSpec,
): BuiltSection {
  const sourceCheck = resolveWithinRoot(bundleRoot, spec.source, {
    allowRoot: false,
    checkRealpath: existsSync(bundleRoot),
    rejectTraversal: true,
  });
  if (!sourceCheck.ok) {
    throw makeContextError(`上下文来源路径越界或非法: ${sectionId} -> ${spec.source}`, true);
  }
  const source = sourceCheck.data.absolute;
  if (!isFilePath(source)) {
    throw makeContextError(`上下文来源不可读: ${sectionId} -> ${source}`, true);
  }
  const readRes = readUtf8Safe(source);
  if (!readRes.ok) {
    throw makeContextError(`上下文来源不可读: ${sectionId} -> ${readRes.message}`, true);
  }
  const text = readRes.data;
  const selector = spec.selector ?? "marker";
  let content: string;
  if (selector === "whole") {
    content = text.trim();
  } else if (selector === "marker") {
    const start = `<!-- context:${sectionId}:start -->`;
    const end = `<!-- context:${sectionId}:end -->`;
    if (countOccurrences(text, start) !== 1 || countOccurrences(text, end) !== 1) {
      throw makeContextError(`上下文章节标记不完整: ${sectionId} -> ${source}`);
    }
    const begin = text.indexOf(start) + start.length;
    const finish = text.indexOf(end);
    if (finish < begin) {
      throw makeContextError(`上下文章节标记顺序反转: ${sectionId} -> ${source}`);
    }
    content = text.slice(begin, finish).trim();
  } else {
    throw makeContextError(`不支持的上下文选择器: ${sectionId}: ${selector}`, true);
  }
  if (!content) {
    throw makeContextError(`上下文章节为空: ${sectionId} -> ${source}`);
  }
  return {
    id: sectionId,
    source: spec.source,
    source_hash: sha256Text(text),
    content_hash: sha256Text(content),
    selector,
    content,
    characters: content.length,
    lines: countLines(content),
  };
}

function sectionIdsForPack(
  pack: ContextPackSpec,
  mode: string | undefined,
  cards: readonly string[],
  examples: readonly string[],
  packName: string,
): string[] {
  const ids = [...(pack.sections ?? [])];
  if (pack.mode_sections) {
    if (!mode) {
      throw makeContextError(`pack ${packName} 需要 --mode simple 或 full`);
    }
    const modeIds = pack.mode_sections[mode];
    if (!modeIds) {
      throw makeContextError(`不支持的模式: ${mode}`);
    }
    ids.push(...modeIds);
  }
  if (pack.card_sections) {
    for (const card of cards) {
      const cardIds = pack.card_sections[card];
      if (!cardIds) {
        throw makeContextError(`未定义的场景卡: ${card}`);
      }
      ids.push(...cardIds);
    }
  }
  if (pack.example_sections) {
    for (const example of examples) {
      const exampleIds = pack.example_sections[example];
      if (!exampleIds) {
        throw makeContextError(`未定义的 PRD 示例键: ${example}`);
      }
      ids.push(...exampleIds);
    }
  }
  return ids;
}

export function validateRoleSelection(
  manifest: ContextManifest,
  stage: string,
  passName: string | undefined,
  selectedPacks: readonly string[],
  role: string | undefined,
): void {
  if (role === undefined) {
    return;
  }
  const roles = manifest.subagent_roles ?? {};
  const roleSpec = roles[role];
  if (!roleSpec) {
    throw makeContextError(`未定义的 Sub-agent 角色: ${role}`);
  }
  const stageRules = roleSpec.allowed?.[stage];
  if (!stageRules) {
    throw makeContextError(`Sub-agent 角色 ${role} 不允许执行阶段: ${stage}`);
  }
  const allowedPasses = new Set(stageRules.passes ?? []);
  if (!passName || !allowedPasses.has(passName)) {
    const expected = [...allowedPasses].sort().join("、") || "无";
    throw makeContextError(
      `Sub-agent 角色 ${role} 不允许执行 ${stage}.${passName ?? "<explicit-pack>"}，允许 pass: ${expected}`,
    );
  }
  const allowedPacks = new Set(stageRules.packs ?? []);
  const unauthorized = selectedPacks.filter((pack) => !allowedPacks.has(pack));
  if (unauthorized.length > 0) {
    throw makeContextError(
      `Sub-agent 角色 ${role} 不允许装载 pack: ${unauthorized.join("、")}`,
    );
  }
}

export function resolvePackSections(
  manifest: ContextManifest,
  stage: string,
  mode: string | undefined,
  passName: string | undefined,
  packNames: readonly string[],
  cards: readonly string[],
  examples: readonly string[],
  applicability: Readonly<Record<string, string>> | null,
  role?: string,
): { selectedPacks: string[]; packSections: Record<string, string[]> } {
  const stageSpec = manifest.stages[stage];
  if (!stageSpec) {
    throw makeContextError(`不支持的阶段: ${stage}`);
  }
  const passes = stageSpec.passes ?? {};
  if (passName && !(passName in passes)) {
    throw makeContextError(`阶段 ${stage} 不存在 pass: ${passName}`);
  }
  const rawSelected: string[] = [];
  if (passName) {
    rawSelected.push(...(passes[passName] ?? []));
  }
  rawSelected.push(...packNames);
  const selectedPacks = [...new Set(rawSelected)];
  if (selectedPacks.length === 0) {
    throw makeContextError("至少指定 --pass 或 --pack");
  }
  validateRoleSelection(manifest, stage, passName, selectedPacks, role);

  let effectiveCards = [...cards];
  if (applicability !== null) {
    const derivedCards: string[] = [];
    for (const [key, status] of Object.entries(applicability)) {
      if (status === "applicable") {
        derivedCards.push(key);
      } else if (status === "unknown") {
        // unknown 不自动装载完整专项规则，也不等同于不适用
      } else if (status !== "not_applicable") {
        throw makeContextError(`未知适用性状态: ${key}=${status}`);
      }
    }
    effectiveCards = [...new Set([...effectiveCards, ...derivedCards])];
  }

  const packs = stageSpec.packs ?? {};
  const result: Record<string, string[]> = {};
  const seen = new Set<string>();
  for (const packName of selectedPacks) {
    const pack = packs[packName];
    if (!pack) {
      throw makeContextError(`阶段 ${stage} 不存在 pack: ${packName}`);
    }
    const rawIds = sectionIdsForPack(pack, mode, effectiveCards, examples, packName);
    const ids: string[] = [];
    for (const sectionId of rawIds) {
      if (seen.has(sectionId)) {
        continue;
      }
      ids.push(sectionId);
      seen.add(sectionId);
    }
    result[packName] = ids;
  }

  for (const sectionId of seen) {
    const sec = manifest.sections[sectionId];
    if (!sec) {
      throw makeContextError(`pack 引用未定义章节: ${sectionId}`);
    }
    if (sec.stage !== stage) {
      throw makeContextError(`章节阶段不匹配: ${sectionId} -> ${sec.stage}`);
    }
  }
  return { selectedPacks, packSections: result };
}

export function resolveSelection(
  manifest: ContextManifest,
  stage: string,
  mode: string | undefined,
  passName: string | undefined,
  packNames: readonly string[],
  cards: readonly string[],
  examples: readonly string[],
  applicability: Readonly<Record<string, string>> | null,
  role?: string,
): { selectedPacks: string[]; sectionIds: string[] } {
  const { selectedPacks, packSections } = resolvePackSections(
    manifest, stage, mode, passName, packNames, cards, examples, applicability, role,
  );
  const sectionIds = Object.values(packSections).flat();
  return { selectedPacks, sectionIds };
}

export function buildSections(
  bundleRoot: string,
  manifest: ContextManifest,
  sectionIds: readonly string[],
): BuiltSection[] {
  return sectionIds.map((id) => {
    const spec = manifest.sections[id];
    if (!spec) {
      throw makeContextError(`pack 引用未定义章节: ${id}`);
    }
    return readSection(bundleRoot, id, spec);
  });
}

export { MANIFEST_REL_POSIX };
