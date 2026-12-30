/**
 * Design IR v2 只读最小事实闭包切片核心（迁自 scripts/python/ir_slice.py）。
 *
 * 闭环体检第 2 批缺陷：
 * 1. 模块作用域隔离：`state_machines`/`permissions`/`state_path_findings` 严格按 `source_file_id` 约束，防跨模块同名串脏；
 * 2. 术语读取显式报错：单 `contract` 文件非 UTF-8 记入 `glossary_errors` 并保留其余文件有效术语，绝不吞错清空。
 */

import { resolve } from "node:path";
import type { Result } from "../../ir/ir-v2.ts";
import {
  DESIGN_ROOT_REL_POSIX,
  isFilePath,
  isPlainRecord,
  readJsonFile,
  readUtf8Safe,
  resolveWithinRoot,
} from "../../lib/index.ts";
import { MANIFEST_RELATIVE_POSIX, SCHEMA_VERSION } from "../frontends/common.ts";
import { moduleKey } from "../frontends/contract-parser.ts";
import { checkDesignGlossary, collectProjectGlossary } from "../glossary-core.ts";
import { compileIndex } from "../passes/compile-pass.ts";
import { buildPrdPermissions, resolvePageProjection } from "../passes/prd-view-pass.ts";
import { loadIndex, validateIndex } from "../passes/validate-pass.ts";

export interface SliceErrorPayload {
  readonly code: string;
  readonly message: string;
  readonly exitCode: 1 | 2;
  readonly extra?: Readonly<Record<string, unknown>>;
}

function normKey(value: string): string {
  return value.replace(/\s+/g, "").toLowerCase();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractStateNamesFromPage(page: Readonly<Record<string, unknown>>): Set<string> {
  const names = new Set<string>();
  const attrs = isPlainRecord(page["attributes"]) ? page["attributes"] : {};
  for (const key of ["states", "state_names"]) {
    const raw = attrs[key];
    if (typeof raw !== "string") {
      continue;
    }
    for (const part of raw.split(/[、,，/／]/)) {
      const tok = part.trim();
      if (tok && !["无", "无状态机", "—", "-", "N/A"].includes(tok)) {
        names.add(tok);
      }
    }
  }
  return names;
}

function collectTextBlob(
  pages: readonly unknown[],
  blocks: readonly unknown[],
  fields: readonly unknown[],
  operations: readonly unknown[],
  journeys: readonly unknown[],
  rawModuleText?: string,
): string {
  const parts: string[] = [];
  if (rawModuleText) {
    parts.push(rawModuleText);
  }
  for (const item of [...pages, ...blocks, ...fields, ...operations, ...journeys]) {
    parts.push(JSON.stringify(item));
  }
  return parts.join("\n");
}

export function loadOrCompileIndexReadonly(
  projectRoot: string,
): Result<Record<string, unknown>, "fatal"> & { errorPayload?: SliceErrorPayload } {
  const root = resolve(projectRoot);
  const manifestCheck = resolveWithinRoot(root, MANIFEST_RELATIVE_POSIX);
  if (!manifestCheck.ok || !isFilePath(manifestCheck.data.absolute)) {
    return {
      ok: false,
      code: "fatal",
      message: `缺少设计集清单：${manifestCheck.ok ? manifestCheck.data.absolute : MANIFEST_RELATIVE_POSIX}`,
    };
  }
  const manifestRes = readJsonFile(manifestCheck.data.absolute);
  if (!manifestRes.ok || !isPlainRecord(manifestRes.data) || !Array.isArray(manifestRes.data["files"])) {
    return {
      ok: false,
      code: "fatal",
      message: manifestRes.ok
        ? "设计集清单格式非法：缺少 files 数组"
        : `设计集清单不可读或 JSON 损坏：${manifestRes.message}`,
    };
  }

  let indexData: Record<string, unknown> | null = null;
  const loadRes = loadIndex(root);
  if (loadRes.ok) {
    const val = validateIndex(root, loadRes.data);
    if (Object.keys(val.expected).length > 0) {
      indexData = val.expected;
    }
  } else if (loadRes.code === "invalid_index") {
    return {
      ok: false,
      code: "fatal",
      message: `已落盘索引损坏，无法解析：${loadRes.message}`,
    };
  }

  if (indexData === null) {
    const compRes = compileIndex(root);
    if (!compRes.ok) {
      return { ok: false, code: "fatal", message: `内存中只读编译 Design 索引失败：${compRes.message}` };
    }
    indexData = compRes.data;
  }

  const rawErrors = Array.isArray(indexData["errors"]) ? indexData["errors"].filter(isPlainRecord) : [];
  const fatal = rawErrors.find((e) => e["code"] === "unsupported_format" || e["code"] === "invalid_type");
  if (fatal) {
    return {
      ok: false,
      code: "fatal",
      message: `Design 索引存在致命错误（${String(fatal["code"])}），无法构造切片`,
    };
  }

  return { ok: true, data: indexData };
}

function extractGlossaryTermsReadonly(
  root: string,
  textBlob: string,
  fileId: string,
): { terms: Record<string, unknown>[]; errors: Record<string, unknown>[] } {
  const glossaryCheck = checkDesignGlossary(root);
  const glossaryErrors = glossaryCheck.errors.map((e) => ({ ...e }));
  const glossary = collectProjectGlossary(root);

  const termsHit: Record<string, unknown>[] = [];
  const seenCanonicals = new Set<string>();
  for (const term of glossary.terms) {
    // 严格模块隔离：只收录 system / contract / 当前 module 的术语
    if (term.scope === "module" && term.file_id !== fileId) {
      continue;
    }
    const canonical = term.canonical.trim();
    if (!canonical || seenCanonicals.has(canonical)) {
      continue;
    }
    const aliases = term.avoid.map((a) => a.trim()).filter(Boolean);
    if (textBlob.includes(canonical) || aliases.some((alias) => textBlob.includes(alias))) {
      seenCanonicals.add(canonical);
      termsHit.push({
        canonical,
        definition: term.definition,
        aliases,
        scope: term.scope,
        file_id: term.file_id,
      });
    }
  }
  return { terms: termsHit, errors: glossaryErrors };
}

export function sliceIndex(
  projectRoot: string,
  moduleArg: string,
  pageArg?: string | null,
): { ok: true; data: Record<string, unknown> } | { ok: false; error: SliceErrorPayload } {
  const root = resolve(projectRoot);
  const indexRes = loadOrCompileIndexReadonly(root);
  if (!indexRes.ok) {
    return {
      ok: false,
      error: {
        code: "slice_fatal",
        message: indexRes.message,
        exitCode: 2,
      },
    };
  }
  const index = indexRes.data;

  const manifestCheck = resolveWithinRoot(root, MANIFEST_RELATIVE_POSIX);
  if (!manifestCheck.ok) {
    return { ok: false, error: { code: "corrupt_manifest", message: manifestCheck.message, exitCode: 2 } };
  }
  const manifestRes = readJsonFile(manifestCheck.data.absolute);
  if (!manifestRes.ok || !isPlainRecord(manifestRes.data) || !Array.isArray(manifestRes.data["files"])) {
    return { ok: false, error: { code: "corrupt_manifest", message: "设计集清单不可读", exitCode: 2 } };
  }
  const modEntries = manifestRes.data["files"].filter(
    (e): e is Record<string, unknown> => isPlainRecord(e) && e["type"] === "module",
  );
  const availableModules = modEntries.map((e) => ({
    id: String(e["id"] ?? ""),
    module: String(moduleKey(e) ?? e["title"] ?? e["id"] ?? ""),
  }));

  const wantedMod = normKey(moduleArg);
  const matchedModules = modEntries.filter((e) => {
    const cands = [
      normKey(String(e["id"] ?? "")),
      normKey(String(moduleKey(e) ?? "")),
      normKey(String(e["title"] ?? "")),
    ].filter(Boolean);
    return cands.includes(wantedMod);
  });

  if (matchedModules.length === 0) {
    return {
      ok: false,
      error: {
        code: "module_not_found",
        message: `设计集清单中未找到模块：${moduleArg}`,
        exitCode: 1,
        extra: { module: moduleArg, available_modules: availableModules },
      },
    };
  }
  if (matchedModules.length > 1) {
    return {
      ok: false,
      error: {
        code: "module_ambiguous",
        message: `模块名称存在重名冲突：${moduleArg}，请改用精确模块 ID`,
        exitCode: 1,
        extra: { module: moduleArg, available_modules: availableModules },
      },
    };
  }

  const matchedMod = matchedModules[0];
  if (!matchedMod) {
    return {
      ok: false,
      error: {
        code: "module_not_found",
        message: `设计集清单中未找到模块：${moduleArg}`,
        exitCode: 1,
        extra: { module: moduleArg, available_modules: availableModules },
      },
    };
  }
  const fileId = String(matchedMod["id"] ?? "");
  const moduleName = String(moduleKey(matchedMod) ?? matchedMod["title"] ?? fileId);
  if (matchedMod["status"] === "planned") {
    return {
      ok: false,
      error: {
        code: "module_planned",
        message: `模块 “${moduleArg}” 当前为规划中占位（status=planned），尚未落盘，无法生成切片`,
        exitCode: 1,
        extra: { module: moduleArg, id: fileId, status: "planned" },
      },
    };
  }

  const rawPages = Array.isArray(index["pages"]) ? index["pages"].filter(isPlainRecord) : [];
  const modulePages = rawPages.filter((p) => String(p["source_file_id"] ?? "") === fileId);
  const availablePages = modulePages.map((p) => ({
    id: String(p["id"] ?? ""),
    name: String(p["name"] ?? ""),
  }));

  let selectedPages = modulePages;
  let selectedPageName: string | null = null;
  if (pageArg !== undefined && pageArg !== null) {
    const wantedPage = normKey(pageArg);
    const wantedNoSuffix = wantedPage.endsWith("页") ? wantedPage.slice(0, -1) : wantedPage;
    const matchedPages = modulePages.filter((cand) => {
      const cname = String(cand["name"] ?? "").trim();
      const cnorm = normKey(cname);
      const cnormNoSuffix = cnorm.endsWith("页") ? cnorm.slice(0, -1) : cnorm;
      const proj = resolvePageProjection(cand, fileId);
      const keys = [
        normKey(String(cand["id"] ?? "")),
        cnorm,
        cnormNoSuffix,
        normKey(proj.page_key),
        normKey(proj.route_path),
      ].filter(Boolean);
      return keys.includes(wantedPage) || (wantedNoSuffix.length > 0 && keys.includes(wantedNoSuffix));
    });
    if (matchedPages.length === 0) {
      return {
        ok: false,
        error: {
          code: "page_not_found",
          message: `模块“${moduleName}”中未找到页面：${pageArg}`,
          exitCode: 1,
          extra: { module: moduleName, page: pageArg, available_pages: availablePages },
        },
      };
    }
    if (matchedPages.length > 1) {
      return {
        ok: false,
        error: {
          code: "page_ambiguous",
          message: `模块“${moduleName}”中页面“${pageArg}”存在重名冲突，请改用精确页面 ID`,
          exitCode: 1,
          extra: { module: moduleName, page: pageArg, available_pages: availablePages },
        },
      };
    }
    selectedPages = matchedPages;
    selectedPageName = String(matchedPages[0]?.["name"] ?? "");
  }

  const pageIds = new Set(selectedPages.map((p) => String(p["id"] ?? "")));
  const pageNames = new Set(selectedPages.map((p) => String(p["name"] ?? "")));

  const isSinglePage = selectedPageName !== null;
  const blocks = (Array.isArray(index["blocks"]) ? index["blocks"].filter(isPlainRecord) : []).filter(
    (b) => String(b["source_file_id"] ?? "") === fileId && (!isSinglePage || pageIds.has(String(b["page_id"] ?? ""))),
  );
  const fields = (Array.isArray(index["fields"]) ? index["fields"].filter(isPlainRecord) : []).filter(
    (f) => String(f["source_file_id"] ?? "") === fileId && (!isSinglePage || pageIds.has(String(f["page_id"] ?? ""))),
  );
  const operations = (Array.isArray(index["operations"]) ? index["operations"].filter(isPlainRecord) : []).filter(
    (op) => String(op["source_file_id"] ?? "") === fileId && (!isSinglePage || pageIds.has(String(op["page_id"] ?? ""))),
  );

  const rawPerms = buildPrdPermissions(index);
  const permissions = rawPerms.filter(
    (perm) =>
      perm.source_file_id === fileId &&
      (!isSinglePage || pageNames.has(perm.page)),
  );

  const allJourneys = (Array.isArray(index["journeys"]) ? index["journeys"].filter(isPlainRecord) : []).filter(
    (j) => String(j["file_id"] ?? j["source_file_id"] ?? "") === fileId,
  );
  const journeys = !isSinglePage
    ? allJourneys
    : allJourneys.filter((j) => {
        const refs = Array.isArray(j["refs"]) ? j["refs"].filter(isPlainRecord) : [];
        if (refs.some((r) => pageNames.has(String(r["page"] ?? "")))) {
          return true;
        }
        return [...pageNames].some(
          (pn) =>
            pn.length > 0 &&
            (String(j["before_view"] ?? "").includes(pn) ||
              String(j["input_action"] ?? "").includes(pn) ||
              String(j["outcome_fallback"] ?? "").includes(pn)),
        );
      });

  let rawModuleText = "";
  const relPath = matchedMod["path"];
  if (typeof relPath === "string" && relPath.trim()) {
    const check = resolveWithinRoot(root, `${DESIGN_ROOT_REL_POSIX}/${relPath}`);
    if (check.ok && isFilePath(check.data.absolute)) {
      const readRes = readUtf8Safe(check.data.absolute);
      if (readRes.ok) {
        rawModuleText = readRes.data;
      }
    }
  }

  const textBlob = collectTextBlob(
    selectedPages,
    blocks,
    fields,
    operations,
    journeys,
    !isSinglePage ? rawModuleText : undefined,
  );

  const referencedStateNames = new Set<string>();
  for (const p of selectedPages) {
    for (const s of extractStateNamesFromPage(p)) {
      referencedStateNames.add(s);
    }
  }

  // 严格作用域隔离：状态机优先仅收录本模块或系统/契约级（禁止串入其他 module 的同名状态机）
  const moduleFileIds = new Set(modEntries.map((e) => String(e["id"] ?? "")));
  const rawSms = Array.isArray(index["state_machines"]) ? index["state_machines"].filter(isPlainRecord) : [];
  const stateMachines = rawSms.filter((sm) => {
    const smSrc = String(sm["source_file_id"] ?? "");
    const isOtherModule = smSrc !== "" && smSrc !== fileId && moduleFileIds.has(smSrc);
    if (isOtherModule) {
      return false;
    }
    const smEntity = String(sm["entity"] ?? "");
    const smStates = (Array.isArray(sm["states"]) ? sm["states"].filter(isPlainRecord) : [])
      .map((s) => String(s["name"] ?? ""));
    const overlapsState = smStates.some((n) => referencedStateNames.has(n));
    if (!isSinglePage) {
      return smSrc === fileId || overlapsState || (smEntity.length > 0 && textBlob.includes(smEntity));
    }
    return overlapsState || (smEntity.length > 0 && textBlob.includes(smEntity));
  });

  const slicedSmEntities = new Set(
    stateMachines.map((sm) => String(sm["entity"] ?? sm["title"] ?? "")).filter(Boolean),
  );
  const slicedSmFileIds = new Set(
    stateMachines.map((sm) => String(sm["source_file_id"] ?? "")).filter(Boolean),
  );
  const rawSpf = Array.isArray(index["state_path_findings"]) ? index["state_path_findings"].filter(isPlainRecord) : [];
  const statePathFindings = rawSpf.filter((f) => {
    const fFid = String(f["file_id"] ?? f["source_file_id"] ?? "");
    const fObj = String(f["object"] ?? f["entity"] ?? "");
    if (fFid && fFid !== fileId && moduleFileIds.has(fFid)) {
      return false;
    }
    return (
      (fObj.length > 0 && slicedSmEntities.has(fObj) && (!fFid || fFid === fileId || slicedSmFileIds.has(fFid))) ||
      (!isSinglePage && fFid === fileId)
    );
  });

  const rules: Record<string, unknown>[] = [];
  const seenRuleIds = new Set<string>();
  const rawRules = Array.isArray(index["rules"]) ? index["rules"].filter(isPlainRecord) : [];
  for (const r of rawRules) {
    const rid = String(r["id"] ?? "");
    if (!rid || seenRuleIds.has(rid)) {
      continue;
    }
    const rSrc = String(r["file_id"] ?? r["source_file_id"] ?? "");
    const isLocal = rSrc === fileId;
    const isReferenced = new RegExp(`(?<![A-Za-z0-9_-])${escapeRegExp(rid)}(?![A-Za-z0-9_-])`).test(textBlob);
    if (!isSinglePage) {
      if (isLocal || isReferenced) {
        seenRuleIds.add(rid);
        rules.push(r);
      }
    } else if (isReferenced || (isLocal && [...pageNames].some((pn) => pn && JSON.stringify(r).includes(pn)))) {
      seenRuleIds.add(rid);
      rules.push(r);
    }
  }

  const { terms: glossaryTerms, errors: glossaryErrors } = extractGlossaryTermsReadonly(root, textBlob, fileId);

  const fileShaMap = isPlainRecord(index["file_sha256"]) ? index["file_sha256"] : {};
  const fileSemMap = isPlainRecord(index["file_semantic_sha256"]) ? index["file_semantic_sha256"] : {};

  const result: Record<string, unknown> = {
    ok: true,
    command: "slice",
    schema_version: String(index["schema_version"] ?? SCHEMA_VERSION),
    module: moduleName,
    file_id: fileId,
    file_sha256: String(fileShaMap[fileId] ?? ""),
    semantic_sha256: String(fileSemMap[fileId] ?? ""),
    pages: selectedPages,
    blocks,
    fields,
    operations,
    permissions,
    state_machines: stateMachines,
    state_path_findings: statePathFindings,
    rules,
    journeys,
    glossary_terms: glossaryTerms,
  };
  if (selectedPageName !== null) {
    result["page"] = selectedPageName;
  }
  const indexErrors = Array.isArray(index["errors"]) ? index["errors"] : [];
  if (indexErrors.length > 0) {
    result["index_errors"] = indexErrors;
  }
  if (glossaryErrors.length > 0) {
    result["glossary_errors"] = glossaryErrors;
  }
  return { ok: true, data: result };
}
