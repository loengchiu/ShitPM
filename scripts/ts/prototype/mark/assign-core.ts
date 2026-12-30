/**
 * `prototype-mark-notes` 导出模板与设计规则归属分配辅助核心。
 */

import { splitLines } from "../../lib/index.ts";
import {
  EXPORT_TEMPLATE_PRIORITY,
  classifyRuleLine,
  matchExportTemplate,
  pickRulePage,
  type OpMatchRow,
} from "./extract-core.ts";
import {
  ANCHOR_ACTION,
  EXAMPLE_HEAD,
  EXPORT_COMMON_ALLOW_RE,
  EXPORT_COMMON_SKIP_RE,
  TEMPLATE_KEYS,
  TEMPLATE_SKIP,
  addEntryItem,
  entryIsEmpty,
  entryOnlyGeneric,
  type MarkDesignData,
  type MarkEntry,
  type TodoExtra,
} from "./types-core.ts";

export function applyExportTemplates(
  design: MarkDesignData,
  entryFor: (page: string, label: string, anchor: "action", source: string) => MarkEntry,
  warnings: string[],
  todoExtras: TodoExtra[],
): void {
  const opRows: OpMatchRow[] = [];
  for (const table of design.tables) {
    if (table.kind !== "op") continue;
    for (const row of table.rows) {
      const op = (row["操作"] ?? "").trim();
      if (!op) continue;
      opRows.push({
        op,
        page: table.page,
        success: row["成功结果"] ?? "",
        data: row["数据与状态变化"] ?? "",
      });
    }
  }
  for (const [name, sections] of Object.entries(design.templates)) {
    const [matched, priority, cands] = matchExportTemplate(name, opRows);
    if (!matched) {
      if (cands.length === 0) {
        warnings.push(`导出模板「${name}」未匹配到任何操作（0 命中），未写入`);
        todoExtras.push({
          kind: "template",
          title: name,
          lines: ["0 命中：操作表里没有操作名、成功结果或数据与状态变化提到它，请人工确认挂点。"],
        });
      } else {
        const where = cands.map((r) => `${r.page} / ${r.op}`).join("、");
        const pLabel = priority !== null ? (EXPORT_TEMPLATE_PRIORITY[priority] ?? "") : "";
        warnings.push(`导出模板「${name}」匹配到 ${cands.length} 个操作（${pLabel}），存在歧义，未写入`);
        todoExtras.push({
          kind: "template",
          title: name,
          lines: [`${cands.length} 命中（${pLabel}）：${where}`, "请人工确认挂到哪个操作上。"],
        });
      }
      continue;
    }
    const entry = entryFor(matched.page, matched.op, ANCHOR_ACTION, `导出模板：${name}`);
    for (const body of design.export_common) {
      const parts = body.split(/[；;]/).map((p) => p.replace(/^[，,。 ]+|[，,。 ]+$/g, "")).filter(Boolean);
      const kept = parts.filter((p) => EXPORT_COMMON_ALLOW_RE.test(p) && !EXPORT_COMMON_SKIP_RE.test(p));
      if (kept[0]) {
        const first = kept[0].split(/[，,]/, 1)[0]?.trim();
        if (first) addEntryItem(entry, "口径", first);
      }
    }
    for (const [section, items] of Object.entries(sections)) {
      if (TEMPLATE_SKIP.has(section)) continue;
      const cat = TEMPLATE_KEYS[section] ?? "口径";
      for (const item of items) addEntryItem(entry, cat, item);
    }
  }
}

export function applyDesignRules(
  design: MarkDesignData,
  pageNames: readonly string[],
  pageWords: ReadonlyMap<string, ReadonlySet<string>>,
  opOwner: ReadonlyMap<string, string>,
  pageEntries: ReadonlyMap<string, MarkEntry>,
  byTarget: ReadonlyMap<string, MarkEntry>,
  merged: ReadonlyMap<string, MarkEntry>,
  warnings: string[],
): void {
  for (const [title, body, line] of design.rules) {
    const [target, score] = pickRulePage(title, body, [...pageNames], new Map([...pageWords].map(([k, v]) => [k, new Set(v)])), new Map(opOwner));
    if (!target || score === 0) {
      warnings.push(`${title}（L${line}）：无法判断归属页面，未写入`);
      continue;
    }
    const pageEntry = pageEntries.get(target);
    if (!pageEntry) {
      warnings.push(`${title}（L${line}）：归属页面「${target}」没有可用编号，未写入`);
      continue;
    }
    const titleClean = title.replace(/^规则\s*[\dA-Za-z]+\s*[：:]\s*/, "").trim();
    let actionEntry: MarkEntry | null = null;
    for (const [op, opPage] of opOwner) {
      if (opPage !== target || op.length < 3) continue;
      const opClean = op.replace(/^(?:导出|生成|新增|删除|提交|导入)/, "");
      if (opClean.length < 2) continue;
      if (titleClean.includes(opClean) || opClean.includes(titleClean)) {
        const found = byTarget.get(`${target}\0${op}\0${ANCHOR_ACTION}`);
        if (found && !entryOnlyGeneric(found) && !entryIsEmpty(found)) {
          actionEntry = found;
          break;
        }
      }
    }
    const rawPageHits = pageNames.filter((name) => name && titleClean.includes(name));
    const pageHits = rawPageHits.filter((h) => !rawPageHits.some((o) => o !== h && o.includes(h)));
    if (!actionEntry && pageHits.length > 1) {
      warnings.push(`${title}（L${line}）：页面归属不确定，规则正文未写入`);
      continue;
    }
    const labelSet = new Set<string>();
    for (const table of design.tables) {
      if (table.page !== target) continue;
      for (const row of table.rows) {
        const lbl = (row["字段名称"] ?? row["操作"] ?? "").trim();
        if (lbl) labelSet.add(lbl);
      }
    }
    const pageLabels = [...labelSet].sort((a, b) => b.length - a.length);
    for (const raw of splitLines(body)) {
      const text = raw.trim().replace(/^[-*]\s*/, "").trim();
      if (!text) continue;
      if (EXAMPLE_HEAD.test(text)) break;
      const cat = classifyRuleLine(text);
      if (actionEntry) {
        addEntryItem(actionEntry, cat, text);
        continue;
      }
      const rawHits = pageLabels.filter((label) => label.length >= 4 && text.includes(label));
      const hits = rawHits.filter((h) => !rawHits.some((o) => o !== h && o.includes(h)));
      const firstHit = hits[0];
      const targets = firstHit
        ? [...merged.values()].filter((e) => e.page === target && e.label === firstHit && !entryIsEmpty(e))
        : [];
      if (hits.length === 1 && firstHit && targets[0] && text.indexOf(firstHit) <= 12) {
        addEntryItem(targets[0], cat, text);
        continue;
      }
      addEntryItem(pageEntry, cat, text);
    }
  }
}
