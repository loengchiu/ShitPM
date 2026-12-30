/**
 * `prototype-mark-notes` 4 键合并与 `bound` 块保护核心（保真 4.2.4 契约）。
 */

import { splitLines } from "../../lib/index.ts";
import {
  BOUND_BLOCK_SOURCE,
  MARK_CATEGORIES,
  createMarkEntry,
  type ExistingNote,
  type MarkEntry,
  type TodoExtra,
} from "./types-core.ts";

export function normBodyLines(text: string): string[] {
  const out: string[] = [];
  for (const line of splitLines(text)) {
    const s = line.trim();
    if (!s || /^<!--\s*(?:bound|prose):[^\n]*?-->$/.test(s)) continue;
    out.push(s);
  }
  return out;
}

export function entryContentLines(entry: MarkEntry): string[] {
  const out: string[] = [];
  for (const cat of MARK_CATEGORIES) {
    const items = entry.cats[cat];
    if (items.length > 0) {
      out.push(`### ${cat}`);
      for (const item of items) out.push(`- ${item}`);
    }
  }
  return out;
}

function arrayEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((v, idx) => v === b[idx]);
}

function blockSimilarity(a: string, b: string): number {
  let sa = a.replace(/\s+/g, "");
  let sb = b.replace(/\s+/g, "");
  if (!sa || !sb) return 0;
  if (sa.length > sb.length) [sa, sb] = [sb, sa];
  let prev = new Array<number>(sa.length + 1).fill(0);
  let best = 0;
  for (const ch of sb) {
    const cur = new Array<number>(sa.length + 1).fill(0);
    for (let i = 1; i <= sa.length; i += 1) {
      if (sa[i - 1] === ch) {
        const val = (prev[i - 1] ?? 0) + 1;
        cur[i] = val;
        if (val > best) best = val;
      }
    }
    prev = cur;
  }
  return best / sb.length;
}

function key4(page: string, label: string, anchor: string, block: string): string {
  return `${page}\0${label}\0${anchor}\0${block}`;
}

function key3(page: string, label: string, anchor: string): string {
  return `${page}\0${label}\0${anchor}`;
}

export function mergeExistingIds(
  entries: MarkEntry[],
  existing: readonly ExistingNote[],
  overwriteReset: boolean,
  sourceMode: "ir_v2" | "legacy_regex" = "legacy_regex",
  reservedIds?: ReadonlySet<number>,
): { readonly entries: MarkEntry[]; readonly warnings: string[]; readonly extras: TodoExtra[] } {
  const warnings: string[] = [];
  const extras: TodoExtra[] = [];
  if (overwriteReset || existing.length === 0) {
    const taken = new Set<number>(reservedIds ?? []);
    let nextId = 1;
    for (const entry of entries) {
      while (taken.has(nextId)) nextId += 1;
      entry.id = nextId;
      taken.add(nextId);
      nextId += 1;
    }
    return { entries, warnings, extras };
  }

  const orderedExisting = [...existing].sort((a, b) => a.order - b.order);
  const claimedNew = new Set<MarkEntry>();
  const matchedOld = new Set<number>();
  const byKey4 = new Map<string, ExistingNote>();
  for (const note of orderedExisting) {
    const k = key4(note.page, note.label, note.anchor, note.block);
    if (!byKey4.has(k)) byKey4.set(k, note);
  }

  const keep = (entry: MarkEntry, old: ExistingNote, how: string): void => {
    entry.id = old.id;
    entry.frozen_body = old.body;
    claimedNew.add(entry);
    matchedOld.add(old.id);
    const newLines = entryContentLines(entry);
    const boundMatches = [...old.body.matchAll(new RegExp(BOUND_BLOCK_SOURCE, "g"))];
    if (sourceMode === "ir_v2" && boundMatches.length > 0) {
      if (boundMatches.length > 1) {
        warnings.push(
          `备注条目 ${old.id} ${entry.label}：检测到 ${boundMatches.length} 个 bound 块，仅按首个绑定块同步，其余重复块已保留待人工核查`,
        );
      }
      const mBound = boundMatches[0];
      if (!mBound) return;
      const oldBoundHash = mBound[1] ?? "";
      const oldBoundStatus = mBound[2] ?? "";
      const oldBoundLines = normBodyLines(mBound[0]);
      if (
        oldBoundHash === entry.bound_hash &&
        arrayEqual(oldBoundLines, newLines) &&
        oldBoundStatus !== "stale"
      ) {
        return;
      }
      if (entry.bound_refs.length > 0 && entry.bound_hash) {
        if (
          oldBoundStatus === "stale" &&
          oldBoundHash === entry.bound_hash &&
          arrayEqual(oldBoundLines, newLines)
        ) {
          warnings.push(
            `备注条目 ${old.id} ${entry.label}：IR v2 绑定块已与最新 Design 一致，已自动清除过期 status=stale 标记`,
          );
        } else {
          warnings.push(
            `备注条目 ${old.id} ${entry.label}：IR v2 绑定块与最新 Design 存在差异，已自动刷新绑定块并保留块外人工正文`,
          );
        }
      } else if (MARK_CATEGORIES.some((cat) => entry.cats[cat].length > 0)) {
        warnings.push(
          `备注条目 ${old.id} ${entry.label}：IR v2 绑定引用已清空但存在新派生正文，已移除过期绑定包裹并保留新派生正文与块外人工正文`,
        );
      } else {
        warnings.push(
          `备注条目 ${old.id} ${entry.label}：IR v2 绑定引用已清空，已清理绑定块并保留块外人工正文`,
        );
      }
      return;
    }

    const oldLines = normBodyLines(old.body);
    if (arrayEqual(oldLines, newLines)) return;
    const oldOnly = oldLines.filter((line) => !newLines.includes(line));
    const newOnly = newLines.filter((line) => !oldLines.includes(line));
    extras.push({
      kind: "merge",
      title: `${old.id} ${entry.label} ${entry.anchor}${entry.block ? ` ${entry.block}` : ""}`,
      lines: [
        `承接方式：${how}`,
        "Design 已变，待人工合并（也可能是人工修订）：notes.md 保留旧正文，请对照下面的差异人工修订。",
        ...oldOnly.slice(0, 10).map((line) => `旧正文：${line}`),
        ...newOnly.slice(0, 10).map((line) => `新正文：${line}`),
      ],
    });
    warnings.push(
      `备注条目 ${old.id} ${entry.label}：旧正文与本次 Design 派生正文不一致（Design 已变或有人工修订），已保留旧正文，待人工合并`,
    );
  };

  // ① 四段键精确命中
  for (const entry of entries) {
    const old = byKey4.get(key4(entry.page, entry.label, entry.anchor, entry.block));
    if (old && !matchedOld.has(old.id)) keep(entry, old, "四段键精确命中");
  }

  // ② 旧三段键迁移到同名同锚点的新条目
  for (const old of orderedExisting) {
    if (old.block || matchedOld.has(old.id)) continue;
    const oldK3 = key3(old.page, old.label, old.anchor);
    const cands = entries.filter((e) => key3(e.page, e.label, e.anchor) === oldK3 && !claimedNew.has(e));
    if (cands.length === 0) continue;
    if (cands.length === 1 && cands[0]) {
      keep(cands[0], old, "三段键唯一承接");
      continue;
    }
    const scored = cands
      .map((e, idx) => ({
        blockSim: blockSimilarity(old.block, e.block),
        bodySim: blockSimilarity(old.body, entryContentLines(e).join("\n")),
        idx,
        entry: e,
      }))
      .sort((a, b) => b.blockSim - a.blockSim || b.bodySim - a.bodySim || a.idx - b.idx);
    const best = scored[0];
    if (!best) continue;
    const tie =
      scored.filter(
        (item) => Math.abs(item.blockSim - best.blockSim) < 1e-9 && Math.abs(item.bodySim - best.bodySim) < 1e-9,
      ).length > 1;
    keep(best.entry, old, `多候选按区块相似度选「${best.entry.block || "无区块"}」`);
    extras.push({
      kind: "merge",
      title: `${old.id} ${old.label} ${old.anchor}`,
      lines: [
        "三段旧键有多个四段候选，按区块名最长公共子串相似度排序（旧条目无区块时该值恒为 0，再比正文相似度）：" +
          scored.map((s) => `「${s.entry.block || "无区块"}」区块 ${s.blockSim.toFixed(2)} / 正文 ${s.bodySim.toFixed(2)}`).join("、"),
        "仍并列时按 Design 中候选出现顺序取第一个" + (tie ? "；本次存在并列，请人工复核。" : "。"),
      ],
    });
    if (tie) {
      warnings.push(
        `备注条目 ${old.id} ${old.label}：多个四段候选的区块与正文相似度均并列，已按出现顺序承接，请人工复核`,
      );
    }
  }

  // ③ 本次未命中的旧条目原样保留（保真 4.2.4 preserved_unmatched 保护）
  for (const old of orderedExisting) {
    if (matchedOld.has(old.id)) continue;
    entries.push(
      createMarkEntry({
        id: old.id,
        label: old.label,
        anchor: old.anchor,
        page: old.page,
        block: old.block,
        frozen_body: old.body,
        preserved_unmatched: true,
      }),
    );
    warnings.push(
      `既有备注条目 ${old.id} ${old.label} ${old.anchor}${old.block ? ` ${old.block}` : ""} 本次未命中，已原样保留；确认不再需要后可手动删除，或加 --overwrite-reset 全量重建`,
    );
  }

  const taken = new Set<number>([
    ...orderedExisting.map((n) => n.id),
    ...entries.filter((e) => e.id > 0).map((e) => e.id),
    ...(reservedIds ?? []),
  ]);
  let nextId = taken.size > 0 ? Math.max(...taken) + 1 : 1;
  for (const entry of entries) {
    if (entry.id > 0) continue;
    while (taken.has(nextId)) nextId += 1;
    entry.id = nextId;
    taken.add(nextId);
    nextId += 1;
  }
  return { entries, warnings, extras };
}
