/**
 * `prototype-mark-notes` Markdown 渲染与待办渲染核心。
 */

import { relative } from "node:path";
import { formatRefsAttr } from "../../design/index.ts";
import { toPosixPath } from "../../lib/index.ts";
import { entryContentLines, normBodyLines } from "./merge-core.ts";
import { BOUND_BLOCK_SOURCE, MARK_CATEGORIES, type MarkEntry, type TodoExtra } from "./types-core.ts";

function sanitizeBoundToken(value: string): string {
  const cleaned = String(value || "")
    .trim()
    .replaceAll("-->", "")
    .replace(/[^A-Za-z0-9._\u4e00-\u9fff-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "item";
}

function arrayEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, idx) => v === b[idx]);
}

export function renderEntryBoundBlock(entry: MarkEntry): string {
  const lines: string[] = [];
  let boundId = "";
  if (entry.bound_refs.length > 0 && entry.bound_hash) {
    const safeP = sanitizeBoundToken(entry.page);
    const safeL = sanitizeBoundToken(entry.label);
    boundId = `mark:${safeP}:${entry.anchor}:${safeL}`;
    const refsStr = formatRefsAttr(entry.bound_refs);
    lines.push(`<!-- bound:begin id=${boundId} refs=${refsStr} hash=${entry.bound_hash} -->`);
  }
  for (const cat of MARK_CATEGORIES) {
    const items = entry.cats[cat];
    if (items.length === 0) continue;
    lines.push(`### ${cat}`);
    for (const item of items) lines.push(`- ${item}`);
    lines.push("");
  }
  if (boundId) lines.push(`<!-- bound:end id=${boundId} -->`);
  return lines.join("\n").replace(/\n+$/, "");
}

export function renderNotesMarkdown(
  entries: readonly MarkEntry[],
  sourceMode: "ir_v2" | "legacy_regex" = "legacy_regex",
): string {
  const pageOrder = new Map<string, number>();
  for (const e of entries) {
    if (!pageOrder.has(e.page)) pageOrder.set(e.page, pageOrder.size);
  }
  const sorted = [...entries].sort(
    (a, b) => (pageOrder.get(a.page) ?? 0) - (pageOrder.get(b.page) ?? 0) || a.id - b.id,
  );
  const out: string[] = [
    "<!-- 备注文字都在这个文件里改，保存后刷新原型即见。",
    "     格式：# 页面名 / ## 编号 控件名 锚点 [区块或弹窗名] / ### 类别 / - 一条内容",
    "     锚点取 field（字段与列）、input（表单控件）、action（按钮操作）、page（页面规则）。",
    "     类别只能取：口径、权限、流转、校验、结果。",
    "     由 scripts/ts/prototype-mark-notes.ts 从 Design 字段表与操作表抽取，可重新生成。 -->",
    "",
  ];
  let current: string | null = null;
  for (const e of sorted) {
    if (e.page !== current) {
      current = e.page;
      out.push(`# ${current}`, "");
    }
    const heading = `## ${e.id} ${e.label} ${e.anchor}${e.block ? ` ${e.block}` : ""}`;
    out.push(heading, "");
    if (e.frozen_body) {
      let bodyToWrite = e.frozen_body;
      const boundMatches = [...bodyToWrite.matchAll(new RegExp(BOUND_BLOCK_SOURCE, "g"))];
      const firstMatch = boundMatches[0];
      if (firstMatch && firstMatch.index !== undefined && sourceMode === "ir_v2" && !e.preserved_unmatched) {
        const start = firstMatch.index;
        const end = start + firstMatch[0].length;
        const oldHash = firstMatch[1] ?? "";
        const oldStatus = firstMatch[2] ?? "";
        if (e.bound_refs.length > 0 && e.bound_hash) {
          if (
            oldHash !== e.bound_hash ||
            oldStatus === "stale" ||
            !arrayEqual(normBodyLines(firstMatch[0]), entryContentLines(e))
          ) {
            const freshBound = renderEntryBoundBlock(e);
            bodyToWrite = `${bodyToWrite.slice(0, start)}${freshBound}${bodyToWrite.slice(end)}`;
          }
        } else if (MARK_CATEGORIES.some((cat) => e.cats[cat].length > 0)) {
          const freshUnbound = renderEntryBoundBlock(e);
          bodyToWrite = `${bodyToWrite.slice(0, start)}${freshUnbound}${bodyToWrite.slice(end)}`;
        } else {
          bodyToWrite = `${bodyToWrite.slice(0, start).replace(/\n+$/, "")}\n\n${bodyToWrite.slice(end).replace(/^\n+/, "")}`.replace(/^\n+|\n+$/g, "");
        }
      }
      out.push(bodyToWrite, "");
      continue;
    }
    out.push(renderEntryBoundBlock(e), "");
  }
  return `${out.join("\n").replace(/\s+$/, "")}\n`;
}

export function renderTodoMarkdown(
  missing: readonly MarkEntry[],
  pageFiles: ReadonlyMap<string, string>,
  root: string,
  extras: readonly TodoExtra[] = [],
): string {
  if (missing.length === 0 && extras.length === 0) return "";
  const out: string[] = [];
  if (missing.length > 0) {
    out.push(
      "<!-- 无法自动归属页面的 Design 备注条目（旁挂模式无需在原型源码添加属性）。",
      "     处理：在对应页面补齐页面标题后重跑脚本，或手动补入 output/prototype/mark/notes.md。 -->",
      "",
    );
    const sorted = [...missing].sort((a, b) => a.page.localeCompare(b.page) || a.label.localeCompare(b.label));
    let current: string | null = null;
    for (const e of sorted) {
      if (e.page !== current) {
        current = e.page;
        const src = pageFiles.get(current);
        let where = "";
        if (src) {
          const rel = toPosixPath(relative(root, src));
          where = rel.startsWith("..") ? src : rel;
        }
        out.push(`# ${current}${where ? `  （${where}）` : ""}`, "");
      }
      out.push(`## - ${e.label} ${e.anchor}   （${e.source}）`, "");
      let hasCat = false;
      for (const cat of MARK_CATEGORIES) {
        const items = e.cats[cat];
        if (items.length === 0) continue;
        hasCat = true;
        out.push(`### ${cat}`);
        for (const item of items) out.push(`- ${item}`);
        out.push("");
      }
      if (!hasCat && e.raw.length > 0) {
        out.push("<!-- 设计原文（抽取后无有效内容，判断是否需要补挂）：");
        for (const item of e.raw) out.push(`     ${item}`);
        out.push("-->", "");
      }
    }
  }
  const groups: ReadonlyArray<readonly [TodoExtra["kind"], string]> = [
    ["template", "未匹配或歧义导出模板"],
    ["merge", "待人工合并的备注条目"],
  ];
  for (const [kind, title] of groups) {
    const group = extras.filter((item) => item.kind === kind);
    if (group.length === 0) continue;
    if (out.length > 0) out.push("");
    out.push(`# ${title}`, "");
    for (const item of group) {
      out.push(`## - ${item.title}`, "");
      for (const line of item.lines) out.push(`- ${line}`);
      out.push("");
    }
  }
  return `${out.join("\n").replace(/\s+$/, "")}\n`;
}
