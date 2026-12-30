/**
 * Design 6 合 1 只读聚合检查：0-token 高危上下文硬门禁与 2 分钟高危假设速览。
 * 纯进程内只读检查（零 LLM、零子进程），遵循 4.2.6 D-3（分层门禁）与 D-4（表头 opt-in，零存量误杀）。
 */

import { basename, extname, resolve } from "node:path";
import {
  DESIGN_ROOT_REL_POSIX, computeFenceFlags, isFilePath, isPlainRecord,
  isTableSeparatorCells, readJsonFile, readUtf8Safe, resolveWithinRoot, splitLines, splitTableRow, toPosixPath,
} from "../../lib/index.ts";
import { MANIFEST_RELATIVE_POSIX } from "../frontends/common.ts";
import { makeFinding, type ReviewFinding } from "./collect-core.ts";

const PLACEHOLDER_WORDING_RE = /(临时按|暂定为|暂定按|口头约定|按评审定|评审时再定|会后补|先拍脑袋|先随便|待后续随便)/;
const WHITELIST_NOUNS_RE = /(临时凭证|临时车牌|临时账户|临时保存|临时文件|临时编号|临时授权|临时工|临时停放|临时通道|暂存草稿)/g;
const HISTORY_OR_QUOTE_RE = /(?:来源\s*[:：]|原话|作废)/;
const EMPTY_CELLS: ReadonlySet<string> = new Set(["", "-", "—", "--", "无", "待定", "待补", "tbd", "todo", "?", "？"]);
const RULE_CLAUSE_RE = /^\s*(?:[-*+]\s+|\d+[.)、]\s+|(?:BR|R|RULE)-[A-Z0-9-]+|\*\*规则)/i;
const SEVERITY_RANK: Readonly<Record<string, number>> = { high: 0, medium: 1, low: 2 };

export interface TargetModuleScope {
  readonly fileId: string;
  readonly moduleName: string;
  readonly path: string;
}

export interface RiskGuardOptions {
  readonly requireCurrentFormat?: boolean;
  readonly strictPending?: boolean;
  readonly targetScope?: TargetModuleScope | null;
  readonly indexData?: Readonly<Record<string, unknown>> | null;
}

export interface HighRiskSummary {
  readonly top_pending_decisions: readonly Readonly<Record<string, unknown>>[];
  readonly pending_external_systems: readonly Readonly<Record<string, unknown>>[];
  readonly planned_dependencies: readonly Readonly<Record<string, unknown>>[];
}

export interface RiskGuardResult {
  readonly check: Record<string, unknown>;
  readonly findings: ReviewFinding[];
  readonly highRiskSummary: HighRiskSummary;
}

interface DetectedTable {
  readonly kind: "external_systems" | "pending_decisions";
  readonly headers: string[];
  readonly rows: Array<{ line: number; cells: string[] }>;
}

const nonBlankStr = (val: unknown): string => (typeof val === "string" ? val.trim() : "");
const isBlankCell = (val: string): boolean => {
  const s = val.trim();
  return s.length === 0 || EMPTY_CELLS.has(s.toLowerCase());
};

function findPlaceholderHit(text: string): string | null {
  if (!text || HISTORY_OR_QUOTE_RE.test(text)) return null;
  const cleaned = text.replace(WHITELIST_NOUNS_RE, "");
  const m = PLACEHOLDER_WORDING_RE.exec(cleaned);
  return m && m[1] ? m[1] : null;
}

function classifyGuardTableHeader(headers: readonly string[]): "external_systems" | "pending_decisions" | null {
  const joined = headers.map((h) => h.trim());
  const hasAny = (keys: readonly string[]) => joined.some((h) => keys.some((k) => h.includes(k)));
  if (
    hasAny(["规则来源", "权威范围", "authority_scope"]) &&
    hasAny(["数据主人", "data_owner"]) &&
    hasAny(["确认人", "confirmer"])
  ) {
    return "external_systems";
  }
  if (
    (hasAny(["待确认问题", "待拍板"]) || hasAny(["编号"])) &&
    hasAny(["保守边界", "保守假设"]) &&
    hasAny(["确认人", "拍板人", "决策人"])
  ) {
    return "pending_decisions";
  }
  return null;
}

function scanMarkdownForGuard(
  content: string,
  relPath: string,
  findings: ReviewFinding[],
): { hasExtTable: boolean; hasPendingTable: boolean; tables: DetectedTable[] } {
  const lines = splitLines(content);
  const fences = computeFenceFlags(lines);
  let hasExtTable = false;
  let hasPendingTable = false;
  const tables: DetectedTable[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    if (fences[i]) continue;
    const line = lines[i] ?? "";
    const nextLine = lines[i + 1] ?? "";
    const sepTrimmed = nextLine.trim();
    const candidateHeaders =
      line.includes("|") && i + 1 < lines.length && !fences[i + 1] && sepTrimmed.startsWith("|")
        ? splitTableRow(line)
        : [];
    const sepCells = candidateHeaders.length > 0 ? splitTableRow(sepTrimmed) : [];
    if (candidateHeaders.length > 0 && sepCells.length === candidateHeaders.length && isTableSeparatorCells(sepCells)) {
      const headers = candidateHeaders;
      const kind = classifyGuardTableHeader(headers);
      if (kind === "external_systems") hasExtTable = true;
      if (kind === "pending_decisions") hasPendingTable = true;
      const rows: Array<{ line: number; cells: string[] }> = [];
      let r = i + 2;
      while (r < lines.length && !fences[r]) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.trim() || !rowLine.includes("|")) break;
        const cells = splitTableRow(rowLine);
        rows.push({ line: r + 1, cells });
        for (let c = 0; c < cells.length; c += 1) {
          const hdr = headers[c] ?? "";
          if (hdr.includes("保守假设") || hdr.includes("保守边界")) continue;
          const hit = findPlaceholderHit(cells[c] ?? "");
          if (hit) {
            findings.push(makeFinding("red", "risk_guard", "placeholder_decision_wording", `${relPath}:${r + 1}`, `结构化表格命中占位拍板词“${hit}”，请改为明确业务规则或登记为 status=pending 决策并填写保守边界`));
            break;
          }
        }
        r += 1;
      }
      if (kind) tables.push({ kind, headers, rows });
      i = r - 1;
      continue;
    }
    if (RULE_CLAUSE_RE.test(line)) {
      const hit = findPlaceholderHit(line);
      if (hit) {
        findings.push(makeFinding("red", "risk_guard", "placeholder_decision_wording", `${relPath}:${i + 1}`, `规则条款命中占位拍板词“${hit}”，请改为明确业务规则或登记为 status=pending 决策并填写保守边界`));
      }
    }
  }
  return { hasExtTable, hasPendingTable, tables };
}

function collectModulePagesForMatch(
  indexData: Readonly<Record<string, unknown>> | null | undefined,
  fileId: string,
): { exactNames: Set<string>; legacyCodes: Set<string> } {
  const exactNames = new Set<string>();
  const legacyCodes = new Set<string>();
  if (!indexData || !Array.isArray(indexData["pages"])) return { exactNames, legacyCodes };
  for (const p of indexData["pages"]) {
    if (!isPlainRecord(p) || (p["source_file_id"] !== fileId && p["file_id"] !== fileId)) continue;
    for (const k of ["name", "page_key"] as const) {
      const val = nonBlankStr(p[k]);
      if (val) exactNames.add(val.toLowerCase());
    }
    const pageIdAttr = isPlainRecord(p["attributes"]) ? nonBlankStr(p["attributes"]["page_id"]) : "";
    if (pageIdAttr) {
      legacyCodes.add(pageIdAttr.toLowerCase());
      exactNames.add(pageIdAttr.toLowerCase());
    }
    const idVal = nonBlankStr(p["id"]);
    if (idVal) legacyCodes.add(idVal.toLowerCase());
  }
  return { exactNames, legacyCodes };
}

function matchesLegacyCodeBoundary(code: string, token: string): boolean {
  if (code === token) return true;
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(code);
}

function matchBlockedPage(
  blockedPages: readonly unknown[],
  pageMatch: { exactNames: Set<string>; legacyCodes: Set<string> },
): boolean {
  for (const raw of blockedPages) {
    const token = nonBlankStr(raw).toLowerCase();
    if (!token) continue;
    if (pageMatch.exactNames.has(token) || pageMatch.legacyCodes.has(token)) return true;
    if (/^p-[a-z0-9]+-\d+$/i.test(token)) {
      for (const code of pageMatch.legacyCodes) {
        if (matchesLegacyCodeBoundary(code, token)) return true;
      }
    }
  }
  return false;
}

function classifyDecisionScope(
  dec: Readonly<Record<string, unknown>>,
  target: TargetModuleScope | null,
  pageMatch: { exactNames: Set<string>; legacyCodes: Set<string> },
): "target" | "other" | "global" {
  if (!target) return "target";
  const owner = nonBlankStr(dec["owner_file_id"]);
  const affects = Array.isArray(dec["affects"]) ? dec["affects"].map(nonBlankStr).filter(Boolean) : [];
  const blocked = Array.isArray(dec["blocked_pages"]) ? dec["blocked_pages"] : [];
  if (owner === target.fileId || affects.includes(target.fileId) || matchBlockedPage(blocked, pageMatch)) return "target";
  if (!owner && affects.length === 0 && blocked.length === 0) return "global";
  return "other";
}

function targetMatchesContractLine(line: string, target: TargetModuleScope): boolean {
  const targetStem = target.path ? basename(target.path, extname(target.path)) : "";
  return (
    line.includes(target.moduleName) ||
    line.includes(target.fileId) ||
    (targetStem.length > 0 && line.includes(targetStem))
  );
}

function collectReferencedExtKeysInTarget(
  projectRoot: string,
  files: readonly Record<string, unknown>[],
  decisions: readonly Record<string, unknown>[],
  target: TargetModuleScope,
  pageMatch: { exactNames: Set<string>; legacyCodes: Set<string> },
  extEntries: readonly Record<string, unknown>[],
): Set<string> {
  const keys = new Set<string>();
  const extTokens = extEntries.flatMap((e) => [nonBlankStr(e["id"]), nonBlankStr(e["name"])]).filter(Boolean);
  if (extTokens.length === 0) return keys;
  for (const dec of decisions) {
    if (classifyDecisionScope(dec, target, pageMatch) !== "target") continue;
    const blob = `${nonBlankStr(dec["title"])} ${nonBlankStr(dec["proposed"])} ${nonBlankStr(dec["question"])}`;
    for (const tok of extTokens) if (blob.includes(tok)) keys.add(tok);
  }
  for (const f of files) {
    if (f["type"] !== "contract" || f["status"] === "planned") continue;
    const rel = nonBlankStr(f["path"]);
    const res = rel ? resolveWithinRoot(projectRoot, `${DESIGN_ROOT_REL_POSIX}/${rel}`) : null;
    if (!res || !res.ok || !isFilePath(res.data.absolute)) continue;
    const rd = readUtf8Safe(res.data.absolute);
    if (!rd.ok) continue;
    for (const line of splitLines(rd.data)) {
      if (!targetMatchesContractLine(line, target)) continue;
      for (const tok of extTokens) if (line.includes(tok)) keys.add(tok);
    }
  }
  return keys;
}

function collectScopedPlannedIds(
  projectRoot: string,
  files: readonly Record<string, unknown>[],
  plannedFiles: readonly Record<string, unknown>[],
  target: TargetModuleScope,
): Set<string> {
  const ids = new Set<string>();
  const targetEntry = files.find((f) => nonBlankStr(f["id"]) === target.fileId);
  if (targetEntry && Array.isArray(targetEntry["depends_on"])) {
    for (const dep of targetEntry["depends_on"]) {
      const id = nonBlankStr(dep);
      if (id) ids.add(id);
    }
  }
  for (const f of files) {
    if (f["type"] !== "contract" || f["status"] === "planned") continue;
    const rel = nonBlankStr(f["path"]);
    const res = rel ? resolveWithinRoot(projectRoot, `${DESIGN_ROOT_REL_POSIX}/${rel}`) : null;
    if (!res || !res.ok || !isFilePath(res.data.absolute)) continue;
    const rd = readUtf8Safe(res.data.absolute);
    if (!rd.ok) continue;
    for (const line of splitLines(rd.data)) {
      if (!targetMatchesContractLine(line, target)) continue;
      for (const pf of plannedFiles) {
        const pid = nonBlankStr(pf["id"]);
        const pmod = nonBlankStr(pf["module"]);
        if ((pid && line.includes(pid)) || (pmod && line.includes(pmod))) ids.add(pid);
      }
    }
  }
  return ids;
}

function validateDetectedTables(tables: readonly DetectedTable[], rel: string, findings: ReviewFinding[]): void {
  for (const tbl of tables) {
    if (tbl.kind === "external_systems") {
      const iScope = tbl.headers.findIndex((h) => h.includes("规则来源") || h.includes("权威范围") || h.includes("authority_scope"));
      const iOwner = tbl.headers.findIndex((h) => h.includes("数据主人") || h.includes("data_owner"));
      const iConf = tbl.headers.findIndex((h) => h.includes("确认人") || h.includes("confirmer"));
      for (const row of tbl.rows) {
        const miss: string[] = [];
        if (iScope >= 0 && isBlankCell(row.cells[iScope] ?? "")) miss.push("规则来源/权威范围");
        if (iOwner >= 0 && isBlankCell(row.cells[iOwner] ?? "")) miss.push("数据主人");
        if (iConf >= 0 && isBlankCell(row.cells[iConf] ?? "")) miss.push("确认人");
        if (miss.length > 0) {
          findings.push(makeFinding("red", "risk_guard", "external_system_missing_fields", `${rel}:${row.line}`, `外部权威系统边界表缺少必填项：${miss.join("、")}`));
        }
      }
    } else {
      const iBound = tbl.headers.findIndex((h) => h.includes("保守边界") || h.includes("保守假设"));
      const iConf = tbl.headers.findIndex((h) => h.includes("确认人") || h.includes("拍板人") || h.includes("决策人"));
      for (const row of tbl.rows) {
        const miss: string[] = [];
        if (iBound >= 0 && isBlankCell(row.cells[iBound] ?? "")) miss.push("保守边界");
        if (iConf >= 0 && isBlankCell(row.cells[iConf] ?? "")) miss.push("确认人/拍板人");
        if (miss.length > 0) {
          findings.push(makeFinding("red", "risk_guard", "pending_decision_missing_guardrail", `${rel}:${row.line}`, `高影响待拍板清单缺少必填项：${miss.join("、")}`));
        }
      }
    }
  }
}

export function runRiskGuardCheck(projectRoot: string, options: RiskGuardOptions = {}): RiskGuardResult {
  const root = resolve(projectRoot);
  const emptySummary: HighRiskSummary = { top_pending_decisions: [], pending_external_systems: [], planned_dependencies: [] };
  const manifestRes = resolveWithinRoot(root, MANIFEST_RELATIVE_POSIX);
  if (!manifestRes.ok || !isFilePath(manifestRes.data.absolute)) {
    return { check: { status: "skipped", reason: "缺少设计集清单，跳过高危上下文检查", error_count: 0, risk_count: 0 }, findings: [], highRiskSummary: emptySummary };
  }
  const jsonRes = readJsonFile(manifestRes.data.absolute);
  if (!jsonRes.ok || !isPlainRecord(jsonRes.data)) {
    return { check: { status: "skipped", reason: "设计集清单不可解析，跳过高危上下文检查", error_count: 0, risk_count: 0 }, findings: [], highRiskSummary: emptySummary };
  }
  const manifest = jsonRes.data;
  const files = (Array.isArray(manifest["files"]) ? manifest["files"] : []).filter(isPlainRecord);
  const decisions = (Array.isArray(manifest["decisions"]) ? manifest["decisions"] : []).filter(isPlainRecord);
  const externalSystems = (Array.isArray(manifest["external_systems"]) ? manifest["external_systems"] : []).filter(isPlainRecord);
  const plannedFiles = files.filter((f) => f["status"] === "planned");

  const findings: ReviewFinding[] = [];
  let hasExtTableHeader = false;
  let hasPendingTableHeader = false;
  const target = options.targetScope ?? null;
  const pageMatch = target ? collectModulePagesForMatch(options.indexData, target.fileId) : { exactNames: new Set<string>(), legacyCodes: new Set<string>() };

  for (const f of files) {
    if (f["status"] === "planned") continue;
    const ftype = nonBlankStr(f["type"]);
    if (ftype !== "map" && ftype !== "system" && ftype !== "contract" && ftype !== "module") continue;
    if (target && ftype === "module" && f["id"] !== target.fileId) continue;
    const rel = toPosixPath(nonBlankStr(f["path"]));
    const pathCheck = rel ? resolveWithinRoot(root, `${DESIGN_ROOT_REL_POSIX}/${rel}`) : null;
    if (!pathCheck || !pathCheck.ok || !isFilePath(pathCheck.data.absolute)) continue;
    const readRes = readUtf8Safe(pathCheck.data.absolute);
    if (!readRes.ok) continue;
    const scan = scanMarkdownForGuard(readRes.data, rel, findings);
    if (scan.hasExtTable) hasExtTableHeader = true;
    if (scan.hasPendingTable) hasPendingTableHeader = true;
    validateDetectedTables(scan.tables, rel, findings);
  }

  const newFormatActive = Boolean(options.requireCurrentFormat) || externalSystems.length > 0 || plannedFiles.length > 0 || hasPendingTableHeader;
  const refExtKeys = target ? collectReferencedExtKeysInTarget(root, files, decisions, target, pageMatch, externalSystems) : null;
  const scopedExtEntries = externalSystems.filter((ext) => !refExtKeys || refExtKeys.has(nonBlankStr(ext["id"])) || refExtKeys.has(nonBlankStr(ext["name"])));

  if (externalSystems.length > 0 || hasExtTableHeader) {
    for (const ext of scopedExtEntries) {
      const extId = nonBlankStr(ext["id"]) || "EXT-?";
      const extName = nonBlankStr(ext["name"]);
      const miss: string[] = [];
      if (isBlankCell(nonBlankStr(ext["authority_scope"]))) miss.push("authority_scope");
      if (isBlankCell(nonBlankStr(ext["data_owner"]))) miss.push("data_owner");
      if (isBlankCell(nonBlankStr(ext["confirmer"]))) miss.push("confirmer");
      if (miss.length > 0) {
        findings.push(makeFinding("red", "risk_guard", "external_system_missing_fields", `${MANIFEST_RELATIVE_POSIX} | ${extId}`, `外部权威系统 ${extId}${extName ? `（${extName}）` : ""} 缺少必填项：${miss.join("、")}`));
      }
      if (ext["status"] === "pending") {
        if (options.strictPending) {
          findings.push(makeFinding("red", "risk_guard", "strict_pending_blocker", `${MANIFEST_RELATIVE_POSIX} | ${extId}`, `--strict-pending 阻断：外部权威系统 ${extId}${extName ? `（${extName}）` : ""} 仍处于 pending 状态`));
        } else {
          findings.push(makeFinding("risk", "risk_guard", "external_system_pending", `${MANIFEST_RELATIVE_POSIX} | ${extId}`, `外部权威系统 ${extId}${extName ? `（${extName}）` : ""} 仍处于 pending 状态，进下游前请完成确认`));
        }
      }
    }
  }

  for (const dec of decisions) {
    const decId = nonBlankStr(dec["id"]) || "DEC-?";
    const decStatus = nonBlankStr(dec["status"]);
    if (decStatus === "excluded") continue;
    const scope = classifyDecisionScope(dec, target, pageMatch);
    if (scope === "other") continue;
    const loc = `${MANIFEST_RELATIVE_POSIX} | ${decId}${scope === "global" ? " [全局]" : ""}`;
    for (const fieldKey of ["title", "proposed"] as const) {
      const hit = findPlaceholderHit(nonBlankStr(dec[fieldKey]));
      if (hit) findings.push(makeFinding("red", "risk_guard", "placeholder_decision_wording", loc, `决策 ${decId} 的 ${fieldKey} 命中占位拍板词“${hit}”`));
    }
    if (decStatus !== "pending") continue;
    if (newFormatActive) {
      const miss: string[] = [];
      if (!nonBlankStr(dec["decision_maker"]) && !nonBlankStr(dec["confirmer"])) miss.push("decision_maker/confirmer");
      if (!nonBlankStr(dec["conservative_assumption"])) miss.push("conservative_assumption");
      if (miss.length > 0) {
        findings.push(makeFinding("red", "risk_guard", "pending_decision_missing_guardrail", loc, `待拍板决策 ${decId} 缺少必填护栏字段：${miss.join("、")}`));
      } else if (!options.strictPending) {
        findings.push(makeFinding("risk", "risk_guard", "pending_decision_open", loc, `待拍板决策 ${decId}（${nonBlankStr(dec["title"])}）已具备兜底边界，默认 Design 阶段按风险放行，进下游前请拍板确认`));
      }
    }
    if (options.strictPending) {
      if (scope === "global") {
        findings.push(makeFinding("risk", "risk_guard", "strict_pending_global", loc, `[全局] 存在待拍板全局决策 ${decId}（不阻断无关单模块，进入下游前请统一确认）`));
      } else {
        findings.push(makeFinding("red", "risk_guard", "strict_pending_blocker", loc, `--strict-pending 阻断：决策 ${decId} 仍处于 pending 状态（${nonBlankStr(dec["title"])}）`));
      }
    }
  }

  const topPending = decisions
    .filter((d) => nonBlankStr(d["status"]) === "pending")
    .map((d) => ({ dec: d, scope: classifyDecisionScope(d, target, pageMatch) }))
    .filter((item) => item.scope !== "other")
    .sort((a, b) => {
      const ra = SEVERITY_RANK[nonBlankStr(a.dec["severity"])] ?? 3;
      const rb = SEVERITY_RANK[nonBlankStr(b.dec["severity"])] ?? 3;
      return ra !== rb ? ra - rb : nonBlankStr(a.dec["id"]).localeCompare(nonBlankStr(b.dec["id"]));
    })
    .slice(0, 5)
    .map(({ dec: d, scope }) => ({
      id: nonBlankStr(d["id"]),
      title: `${scope === "global" ? "[全局] " : ""}${nonBlankStr(d["title"])}`,
      owner: nonBlankStr(d["confirmer"]) || nonBlankStr(d["decision_maker"]) || "未指定",
      conservative_assumption: nonBlankStr(d["conservative_assumption"]) || "未填写",
      ...(scope === "global" ? { scope: "global" } : {}),
      ...(nonBlankStr(d["severity"]) ? { severity: nonBlankStr(d["severity"]) } : {}),
    }));

  const scopedPlannedIds = target ? collectScopedPlannedIds(root, files, plannedFiles, target) : null;
  const scopedPlanned = scopedPlannedIds
    ? plannedFiles.filter((f) => scopedPlannedIds.has(nonBlankStr(f["id"])))
    : plannedFiles;

  const redCount = findings.filter((f) => f.severity === "red").length;
  const riskCount = findings.filter((f) => f.severity === "risk").length;
  return {
    check: { status: redCount > 0 ? "failed" : "ok", opt_in_active: newFormatActive, strict_pending: Boolean(options.strictPending), error_count: redCount, risk_count: riskCount },
    findings,
    highRiskSummary: {
      top_pending_decisions: topPending,
      pending_external_systems: scopedExtEntries.filter((e) => nonBlankStr(e["status"]) === "pending").map((e) => ({ id: nonBlankStr(e["id"]), name: nonBlankStr(e["name"]), confirmer: nonBlankStr(e["confirmer"]) || "未指定" })),
      planned_dependencies: scopedPlanned.map((f) => ({ id: nonBlankStr(f["id"]), module: nonBlankStr(f["module"]), wave: nonBlankStr(f["wave"]) || "待排期" })),
    },
  };
}
