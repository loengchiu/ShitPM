/**
 * DesignSet 业主/对接系统极简确认清单确定性导出核心（4.2.6 T-4）。
 *
 * 默认只读导出全部 `status=pending` 的高危决策与外部权威系统边界项，
 * 按确认人分组，纯中文业务口径，便于一键复制发给业主或对接人。
 */

import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  hasControlChars,
  isDirPath,
  isPlainRecord,
  isWindowsDriveRelative,
  writeUtf8,
} from "../../lib/index.ts";
import { loadManifestRaw } from "./types-core.ts";

export interface ChecklistItem {
  readonly kind: "decision" | "external_system";
  readonly id: string;
  readonly title: string;
  readonly scope: string;
  readonly owner: string;
  readonly question: string;
  readonly options_or_impact: string;
  readonly conservative_assumption: string;
}

export interface ChecklistGroup {
  readonly owner: string;
  readonly items: readonly ChecklistItem[];
}

export interface ExportChecklistOptions {
  readonly owner?: string | null;
  readonly out?: string | null;
  readonly format?: "md" | "json";
}

export interface ExportChecklistResult {
  readonly exitCode: 0 | 2;
  readonly ok: boolean;
  readonly item_count: number;
  readonly groups: readonly ChecklistGroup[];
  readonly markdown: string;
  readonly error?: string;
}

function strVal(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

function resolveScopeLabel(
  dec: Readonly<Record<string, unknown>>,
  fileIdToLabel: ReadonlyMap<string, string>,
): string {
  const ownerId = strVal(dec["owner_file_id"]);
  const baseLabel = ownerId ? (fileIdToLabel.get(ownerId) ?? ownerId) : "全局";
  const blocked = Array.isArray(dec["blocked_pages"])
    ? dec["blocked_pages"].map(strVal).filter(Boolean)
    : [];
  return blocked.length > 0 ? `${baseLabel}（涉及：${blocked.join("、")}）` : baseLabel;
}

function renderChecklistMarkdown(
  groups: readonly ChecklistGroup[],
  ownerFilter: string | null,
): string {
  const total = groups.reduce((acc, g) => acc + g.items.length, 0);
  if (total === 0) {
    return ownerFilter
      ? `# 待确认清单\n\n未找到对接人包含“${ownerFilter}”的待确认项。\n`
      : "# 待确认清单\n\n当前无待确认的高危决策或外部权威系统边界项。\n";
  }

  const lines: string[] = [
    "# 待确认清单",
    "",
    `共 **${total}** 项待确认（涉及 **${groups.length}** 组对接人）。请直接在“回复/勾选”处填写确认意见。`,
    "",
  ];

  for (const group of groups) {
    lines.push(`## 对接人：${group.owner}（${group.items.length} 项）`);
    lines.push("");
    for (const item of group.items) {
      const kindLabel = item.kind === "external_system" ? "外部权威系统边界" : "待拍板业务决策";
      lines.push(`### ${item.id}｜${item.title}（${kindLabel}）`);
      lines.push(`- **归属系统/模块**：${item.scope}`);
      lines.push(`- **待确认问题**：${item.question}`);
      lines.push(`- **备选方案与后果**：${item.options_or_impact}`);
      lines.push(`- **当前保守兜底做法**：${item.conservative_assumption}`);
      lines.push("- **请勾选/回复**：[ ] 同意上述保守做法 / [ ] 另有结论（请补充：________________）");
      lines.push("");
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}

export function runDesignSetExportChecklist(
  projectRoot: string,
  options: ExportChecklistOptions = {},
): ExportChecklistResult {
  const root = resolve(projectRoot);
  const loaded = loadManifestRaw(root);
  if (!loaded.ok) {
    return {
      exitCode: 2,
      ok: false,
      item_count: 0,
      groups: [],
      markdown: "",
      error: loaded.message,
    };
  }

  const data = loaded.data;
  const files = (Array.isArray(data["files"]) ? data["files"] : []).filter(isPlainRecord);
  const fileIdToLabel = new Map<string, string>();
  for (const f of files) {
    const id = strVal(f["id"]);
    if (!id) continue;
    const mod = strVal(f["module"]);
    const ftype = strVal(f["type"]);
    const label = mod || (ftype === "system" ? "系统级基线" : ftype === "contract" ? "跨模块契约" : ftype === "map" ? "设计地图" : id);
    fileIdToLabel.set(id, label);
  }

  const ownerFilter = options.owner?.trim() || null;
  const ownerFilterLow = ownerFilter ? ownerFilter.toLowerCase() : null;
  const items: ChecklistItem[] = [];

  const decisions = (Array.isArray(data["decisions"]) ? data["decisions"] : []).filter(isPlainRecord);
  for (const dec of decisions) {
    if (strVal(dec["status"]) !== "pending") continue;
    const owner = strVal(dec["confirmer"]) || strVal(dec["decision_maker"]) || "未指定确认人";
    if (ownerFilterLow && !owner.toLowerCase().includes(ownerFilterLow)) continue;

    const id = strVal(dec["id"]) || "未编号";
    const title = strVal(dec["title"]) || "未命名决策";
    const question = strVal(dec["question"]) || title;
    const optList = Array.isArray(dec["options"]) ? dec["options"].map(strVal).filter(Boolean) : [];
    const impact = strVal(dec["impact"]);
    const optParts: string[] = [];
    if (optList.length > 0) optParts.push(`备选：${optList.join("；")}`);
    if (impact) optParts.push(`影响：${impact}`);
    const proposed = strVal(dec["proposed"]);
    if (optParts.length === 0 && proposed) optParts.push(`当前建议：${proposed}`);

    items.push({
      kind: "decision",
      id,
      title,
      scope: resolveScopeLabel(dec, fileIdToLabel),
      owner,
      question,
      options_or_impact: optParts.length > 0 ? optParts.join("｜") : "待业务方明确方案及影响范围",
      conservative_assumption: strVal(dec["conservative_assumption"]) || "暂按最小影响面保守处理，待确认后更新",
    });
  }

  const externalSystems = (Array.isArray(data["external_systems"]) ? data["external_systems"] : []).filter(isPlainRecord);
  for (const ext of externalSystems) {
    if (strVal(ext["status"]) !== "pending") continue;
    const owner = strVal(ext["confirmer"]) || "未指定确认人";
    if (ownerFilterLow && !owner.toLowerCase().includes(ownerFilterLow)) continue;

    const id = strVal(ext["id"]) || "未编号";
    const name = strVal(ext["name"]) || "未命名外部系统";
    const scopeText = strVal(ext["authority_scope"]) || "待确认权威规则范围";
    const dataOwner = strVal(ext["data_owner"]) || "未指定数据主人";
    const notes = strVal(ext["notes"]);

    items.push({
      kind: "external_system",
      id,
      title: name,
      scope: `外部系统（数据主人：${dataOwner}）`,
      owner,
      question: `请确认与外部系统“${name}”的规则归属与对接边界：${scopeText}`,
      options_or_impact: notes || "边界未确认前，跨系统字段与流程按待定风险追踪",
      conservative_assumption: "未确认前不锁死对方内部字段或同步机制",
    });
  }

  const groupMap = new Map<string, ChecklistItem[]>();
  for (const item of items) {
    let list = groupMap.get(item.owner);
    if (!list) {
      list = [];
      groupMap.set(item.owner, list);
    }
    list.push(item);
  }
  const groups: ChecklistGroup[] = [...groupMap.entries()].map(([owner, list]) => ({
    owner,
    items: list,
  }));
  const markdown = renderChecklistMarkdown(groups, ownerFilter);

  if (options.out) {
    if (hasControlChars(options.out) || isWindowsDriveRelative(options.out.trim())) {
      return {
        exitCode: 2,
        ok: false,
        item_count: items.length,
        groups,
        markdown,
        error: `输出路径非法（包含控制字符或盘符相对路径）：${JSON.stringify(options.out)}`,
      };
    }
    const outPath = resolve(options.out);
    if (isDirPath(outPath)) {
      return {
        exitCode: 2,
        ok: false,
        item_count: items.length,
        groups,
        markdown,
        error: `输出路径是已存在目录，无法写入文件：${outPath}`,
      };
    }
    try {
      mkdirSync(dirname(outPath), { recursive: true });
      writeUtf8(outPath, markdown);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        exitCode: 2,
        ok: false,
        item_count: items.length,
        groups,
        markdown,
        error: `写入确认清单失败：${outPath}（${msg}）`,
      };
    }
  }

  return {
    exitCode: 0,
    ok: true,
    item_count: items.length,
    groups,
    markdown,
  };
}
