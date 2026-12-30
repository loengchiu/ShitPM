/**
 * `prototype-mark-notes` Design IR v2 抽取核心（保真 `sm:` 实体指纹、`page_perm_lines` 与错误阻断）。
 */

import { basename, extname, join } from "node:path";
import {
  MANIFEST_RELATIVE_POSIX,
  buildPrdPermissions,
  checkDesignGlossary,
  computeEntityFingerprints,
  type EntityFingerprintsResult,
} from "../../design/index.ts";
import { isFilePath, isPlainRecord, readJsonFile, readUtf8Safe } from "../../lib/index.ts";
import { parseDesignForMark } from "./extract-core.ts";
import {
  ANCHOR_ACTION,
  ANCHOR_PAGE,
  GENERIC_MATCH_STOPWORDS,
  cleanRefToken,
  tableRowAnchor,
  type MarkDesignData,
  type MarkTable,
} from "./types-core.ts";

function irAttr(attrs: Readonly<Record<string, unknown>>, ...keys: string[]): string {
  for (const k of keys) {
    const val = attrs[k];
    if (typeof val === "string" && val.trim()) return val.trim();
    if (Array.isArray(val) && val.length > 0) {
      const joined = val.map((x) => String(x).trim()).filter(Boolean).join("、");
      if (joined) return joined;
    }
  }
  return "";
}

function entryRefKey(page: string, label: string, anchor: string): string {
  return `${page}\0${label}\0${anchor}`;
}

export interface IrV2ExtractResult {
  readonly design: MarkDesignData | null;
  readonly fpBundle: EntityFingerprintsResult;
  readonly entryRefs: Map<string, string[]>;
  readonly pagePermLines: Map<string, string[]>;
  readonly allowedPageNames: ReadonlySet<string>;
  readonly targetModuleKeys: ReadonlySet<string>;
  readonly pageToFileId: ReadonlyMap<string, string>;
  readonly error: string | null;
}

export function extractDesignFromIrV2(
  root: string,
  moduleFilter: string | null = null,
): IrV2ExtractResult {
  const fpBundle = computeEntityFingerprints(root);
  const emptyRefs = new Map<string, string[]>();
  const emptyPerms = new Map<string, string[]>();
  const emptySet = new Set<string>();
  const emptyMap = new Map<string, string>();
  const fail = (error: string): IrV2ExtractResult => ({
    design: null,
    fpBundle,
    entryRefs: emptyRefs,
    pagePermLines: emptyPerms,
    allowedPageNames: emptySet,
    targetModuleKeys: emptySet,
    pageToFileId: emptyMap,
    error,
  });

  if (fpBundle.index_error) return fail(`Design 索引加载失败：${fpBundle.index_error}`);
  const index = fpBundle.index;
  if (!fpBundle.index_available || !index) return fail("Design 索引不可用");
  const indexErrors = Array.isArray(index["errors"]) ? index["errors"].filter(Boolean) : [];
  if (indexErrors.length > 0) {
    const first = indexErrors[0];
    const msg = isPlainRecord(first) ? String(first["message"] ?? "") : String(first);
    return fail(`Design 索引存在 ${indexErrors.length} 项结构/术语错误（首条：${msg}），已阻断写入`);
  }
  let glossary;
  try {
    glossary = checkDesignGlossary(root);
  } catch (err) {
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return fail(`Design 术语表校验异常：${detail}，已阻断写入`);
  }
  if (glossary.errors.length > 0) {
    const first = glossary.errors[0];
    return fail(`Design 术语表存在 ${glossary.errors.length} 项错误（首条：${first?.message ?? ""}），已阻断写入`);
  }

  const manifestRes = readJsonFile(join(root, MANIFEST_RELATIVE_POSIX));
  if (!manifestRes.ok || !isPlainRecord(manifestRes.data)) return fail("设计集清单无法解析");
  const files = Array.isArray(manifestRes.data["files"])
    ? manifestRes.data["files"].filter(isPlainRecord)
    : [];
  let allowedFileIds: Set<string> | null = null;
  const targetModuleKeys = new Set<string>();
  if (moduleFilter) {
    const matchedIds = new Set<string>();
    for (const f of files) {
      if (f["type"] !== "module") continue;
      const fid = String(f["id"] ?? "");
      const mod = String(f["module"] ?? "");
      const stem = basename(String(f["path"] ?? ""), extname(String(f["path"] ?? "")));
      if (moduleFilter === fid || moduleFilter === mod || moduleFilter === stem) {
        matchedIds.add(fid);
        if (fid) targetModuleKeys.add(fid);
        if (mod) targetModuleKeys.add(mod);
        if (stem) targetModuleKeys.add(stem);
      }
    }
    if (matchedIds.size === 0) return fail(`未在设计集清单中找到指定模块「${moduleFilter}」`);
    targetModuleKeys.add(moduleFilter);
    allowedFileIds = matchedIds;
  }

  const allPages = Array.isArray(index["pages"]) ? index["pages"].filter(isPlainRecord) : [];
  const pageToFileId = new Map<string, string>();
  for (const p of allPages) {
    const pname = String(p["name"] ?? "").trim();
    const sfid = String(p["source_file_id"] ?? "").trim();
    if (pname && sfid) pageToFileId.set(pname, sfid);
  }
  const pages = allPages.filter((p) => allowedFileIds === null || allowedFileIds.has(String(p["source_file_id"] ?? "")));
  if (pages.length === 0) return fail(`目标范围（${moduleFilter ?? "全项目"}）在 Design 索引中未包含任何页面`);
  const allowedPageNames = new Set(pages.map((p) => String(p["name"] ?? "").trim()).filter(Boolean));
  const rawRules = Array.isArray(index["rules"]) ? index["rules"].filter(isPlainRecord) : [];
  const rulesList = rawRules.filter((r) => {
    const rfid = String(r["file_id"] ?? "");
    return allowedFileIds === null || !rfid.startsWith("MOD-") || allowedFileIds.has(rfid);
  });
  const rawMachines = Array.isArray(index["state_machines"]) ? index["state_machines"].filter(isPlainRecord) : [];
  const machines = rawMachines.filter((m) => {
    const mfid = String(m["source_file_id"] ?? "");
    return allowedFileIds === null || !mfid.startsWith("MOD-") || allowedFileIds.has(mfid);
  });
  const perms = buildPrdPermissions(index).filter(
    (perm) => allowedFileIds === null || allowedPageNames.has(perm.page.trim()),
  );

  // 状态机触发动作前置条件（按所属模块隔离，保留 sm: 实体指纹）
  const opHintsScoped = new Map<string, Array<readonly [string, string]>>();
  const opHintsGlobal = new Map<string, Array<readonly [string, string]>>();
  for (const sm of machines) {
    let smId = "";
    for (const k of ["id", "entity", "title", "name"] as const) {
      const tok = cleanRefToken(sm[k]);
      if (tok) {
        smId = tok;
        break;
      }
    }
    const smRefVal = smId ? `sm:${smId}` : "";
    const smMod = String(sm["source_file_id"] ?? "");
    const transitions = Array.isArray(sm["transitions"]) ? sm["transitions"].filter(isPlainRecord) : [];
    for (const tr of transitions) {
      const trigger = String(tr["trigger"] ?? tr["action"] ?? "").trim();
      const frm = String(tr["from"] ?? tr["from_state"] ?? "").trim();
      const to = String(tr["to"] ?? tr["to_state"] ?? "").trim();
      if (!trigger || !frm || !to) continue;
      const hint = `前置状态：${frm}，执行后变为 ${to}`;
      if (smMod) {
        const sk = `${smMod}\0${trigger}`;
        let list = opHintsScoped.get(sk);
        if (!list) { list = []; opHintsScoped.set(sk, list); }
        list.push([hint, smRefVal]);
      }
      let gList = opHintsGlobal.get(trigger);
      if (!gList) { gList = []; opHintsGlobal.set(trigger, gList); }
      gList.push([hint, smRefVal]);
    }
  }

  const tables: MarkTable[] = [];
  const entryRefs = new Map<string, string[]>();
  const pagePermLines = new Map<string, string[]>();
  const pushRefs = (k: string, refs: readonly string[]): void => {
    let bucket = entryRefs.get(k);
    if (!bucket) { bucket = []; entryRefs.set(k, bucket); }
    bucket.push(...refs);
  };

  for (const perm of perms) {
    const pname = perm.page.trim();
    const role = perm.role.trim();
    if (!pname || !role) continue;
    if (perm.actions.length > 0) {
      let pl = pagePermLines.get(pname);
      if (!pl) { pl = []; pagePermLines.set(pname, pl); }
      pl.push(`角色「${role}」可执行：${perm.actions.join("、")}`);
    }
    pushRefs(entryRefKey(pname, pname, ANCHOR_PAGE), [`perm:${cleanRefToken(pname)}:${cleanRefToken(role)}`]);
  }

  const allBlocks = Array.isArray(index["blocks"]) ? index["blocks"].filter(isPlainRecord) : [];
  const allFields = Array.isArray(index["fields"]) ? index["fields"].filter(isPlainRecord) : [];
  const allOps = Array.isArray(index["operations"]) ? index["operations"].filter(isPlainRecord) : [];

  for (const page of pages) {
    const pname = String(page["name"] ?? "").trim();
    const pid = String(page["id"] ?? "");
    const pageMod = String(page["source_file_id"] ?? "");
    if (pname) {
      const pRefs: string[] = [];
      for (const rule of rulesList) {
        const rfid = String(rule["file_id"] ?? "");
        if (rfid.startsWith("MOD-") && pageMod && rfid !== pageMod) continue;
        if (String(rule["targets"] ?? "").includes(pname)) {
          const rid = cleanRefToken(rule["id"]);
          if (rid) pRefs.push(`rule:${rid}`);
        }
      }
      if (pRefs.length > 0) pushRefs(entryRefKey(pname, pname, ANCHOR_PAGE), pRefs);
    }

    const pblocks = allBlocks.filter((b) => String(b["page_id"] ?? "") === pid);
    for (const block of pblocks) {
      const bid = String(block["id"] ?? "");
      const bname = String(block["name"] ?? "").trim();
      const bline = Number(block["line"] ?? 0) || 0;
      const bfields = allFields.filter((f) => String(f["block_id"] ?? "") === bid);
      if (bfields.length > 0) {
        const frows: Record<string, string>[] = [];
        for (const f of bfields) {
          const fname = String(f["name"] ?? "").trim();
          if (!fname) continue;
          const attrs = isPlainRecord(f["attributes"]) ? f["attributes"] : {};
          const row: Record<string, string> = {
            字段名称: fname,
            业务含义: irAttr(attrs, "business_meaning", "meaning", "业务含义"),
            取值与默认规则: irAttr(attrs, "value_default", "value_rule", "default_rule", "取值与默认规则"),
            展示条件: irAttr(attrs, "visibility", "display_condition", "展示条件"),
            输入与编辑规则: irAttr(attrs, "input_edit", "edit_rule", "input_rule", "输入与编辑规则"),
            交互方式: irAttr(attrs, "interaction", "widget", "交互方式"),
            校验与反馈: irAttr(attrs, "validation_feedback", "validation", "校验与反馈"),
          };
          frows.push(row);
          const draftTable: MarkTable = { kind: "field", header: Object.keys(row), rows: [row], page: pname, block: bname, line: bline };
          const anchorGuess = tableRowAnchor(draftTable, row);
          const refs: string[] = [`field:${cleanRefToken(pname)}:${cleanRefToken(bname)}:${cleanRefToken(fname)}`];
          if (fname.length >= 2 && !GENERIC_MATCH_STOPWORDS.has(fname)) {
            for (const rule of rulesList) {
              const rfid = String(rule["file_id"] ?? "");
              if (rfid.startsWith("MOD-") && pageMod && rfid !== pageMod) continue;
              if (String(rule["targets"] ?? "").includes(fname)) {
                const rid = cleanRefToken(rule["id"]);
                if (rid) refs.push(`rule:${rid}`);
              }
            }
          }
          pushRefs(entryRefKey(pname, fname, anchorGuess), refs);
        }
        if (frows.length > 0 && frows[0]) {
          tables.push({ kind: "field", header: Object.keys(frows[0]), rows: frows, page: pname, block: bname, line: bline });
        }
      }

      const bops = allOps.filter((o) => String(o["block_id"] ?? "") === bid);
      if (bops.length > 0) {
        const orows: Record<string, string>[] = [];
        for (const op of bops) {
          const oname = String(op["name"] ?? "").trim();
          if (!oname) continue;
          const attrs = isPlainRecord(op["attributes"]) ? op["attributes"] : {};
          let stateChange = irAttr(attrs, "state_change", "数据与状态变化");
          const refs: string[] = [`op:${cleanRefToken(pname)}:${cleanRefToken(bname)}:${cleanRefToken(oname)}`];
          let matchedHints = opHintsScoped.get(`${pageMod}\0${oname}`) ?? [];
          if (matchedHints.length === 0) {
            const globalCands = opHintsGlobal.get(oname) ?? [];
            const candRefs = new Set(globalCands.map((h) => h[1]));
            if (candRefs.size === 1 && Boolean([...candRefs][0])) matchedHints = globalCands;
          }
          for (const [hint, smRef] of matchedHints) {
            if (!stateChange.includes(hint)) {
              stateChange = stateChange ? `${stateChange}；${hint}` : hint;
            }
            if (smRef) refs.push(smRef);
          }
          if (oname.length >= 2 && !GENERIC_MATCH_STOPWORDS.has(oname)) {
            for (const rule of rulesList) {
              const rfid = String(rule["file_id"] ?? "");
              if (rfid.startsWith("MOD-") && pageMod && rfid !== pageMod) continue;
              if (String(rule["targets"] ?? "").includes(oname)) {
                const rid = cleanRefToken(rule["id"]);
                if (rid) refs.push(`rule:${rid}`);
              }
            }
          }
          const row: Record<string, string> = {
            操作: oname,
            适用角色: irAttr(attrs, "roles", "适用角色"),
            展示与可用条件: irAttr(attrs, "availability", "display_condition", "展示与可用条件"),
            是否二次确认: irAttr(attrs, "confirmation", "是否二次确认"),
            成功结果: irAttr(attrs, "success_result", "成功结果"),
            数据与状态变化: stateChange,
            后续去向: irAttr(attrs, "destination", "next_step", "后续去向"),
            失败与恢复: irAttr(attrs, "failure_recovery", "失败与恢复"),
          };
          orows.push(row);
          pushRefs(entryRefKey(pname, oname, ANCHOR_ACTION), refs);
        }
        if (orows.length > 0 && orows[0]) {
          tables.push({ kind: "op", header: Object.keys(orows[0]), rows: orows, page: pname, block: bname, line: bline });
        }
      }
    }
  }

  const moduleMatchTokens = new Set<string>(allowedPageNames);
  for (const t of tables) {
    for (const row of t.rows) {
      for (const k of ["字段名称", "操作"] as const) {
        const tok = (row[k] ?? "").trim();
        if (tok.length >= 2 && !GENERIC_MATCH_STOPWORDS.has(tok)) moduleMatchTokens.add(tok);
      }
    }
  }
  const irRules: Array<readonly [string, string, number]> = [];
  for (const r of rulesList) {
    const rid = String(r["id"] ?? "").trim();
    const stmt = String(r["statement"] ?? "").trim();
    const targets = String(r["targets"] ?? "").trim();
    const rfid = String(r["file_id"] ?? "");
    if (allowedFileIds !== null && !rfid.startsWith("MOD-")) {
      if (!targets || ![...moduleMatchTokens].some((tok) => targets.includes(tok))) continue;
    }
    if (rid && stmt) {
      const body = `- ${stmt}${targets ? `（涉及：${targets}）` : ""}`;
      irRules.push([`规则：${targets || "通用业务规则"}`, body, Number(r["line"] ?? 0) || 0]);
    }
  }

  const exportCommon: string[] = [];
  const templates: Record<string, Record<string, string[]>> = {};
  const display: Record<string, string[]> = {};
  for (const f of files) {
    if (f["type"] !== "module") continue;
    if (allowedFileIds !== null && !allowedFileIds.has(String(f["id"] ?? ""))) continue;
    const fpath = join(root, "output", "design", String(f["path"] ?? ""));
    if (!isFilePath(fpath)) continue;
    const readRes = readUtf8Safe(fpath);
    if (!readRes.ok) continue;
    const parsedMod = parseDesignForMark(readRes.data);
    exportCommon.push(...parsedMod.export_common);
    for (const [tName, tSecs] of Object.entries(parsedMod.templates)) {
      const copy: Record<string, string[]> = {};
      for (const [sKey, sVals] of Object.entries(tSecs)) copy[sKey] = [...sVals];
      templates[tName] = copy;
    }
    for (const [k, v] of Object.entries(parsedMod.display)) {
      (display[k] ??= []).push(...v);
    }
  }

  return {
    design: { tables, rules: irRules, display, export_common: exportCommon, templates },
    fpBundle,
    entryRefs,
    pagePermLines,
    allowedPageNames,
    targetModuleKeys,
    pageToFileId,
    error: null,
  };
}
