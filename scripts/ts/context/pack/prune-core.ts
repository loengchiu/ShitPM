/**
 * context-pack 页面块切分与系统规则文档裁剪核心。
 *
 * 严格复用 `lib/markdown.ts` 的 CommonMark 围栏状态机、安全切行与表格切分，
 * 并通过 `design/index.ts` 复用页面标题与属性别名定义。
 */

import {
  PAGE_OPTIONAL_ATTRIBUTE_ALIASES,
  entityHeading,
  normalizeLabel,
} from "../../design/index.ts";
import {
  computeFenceFlags,
  isTableSeparatorCells,
  splitLines,
  splitTableRow,
} from "../../lib/index.ts";
import {
  RULE_BULLET_PREFIX_RE,
  isRuleMetaKey,
  type PageBlock,
} from "./types-core.ts";

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*$/;
const RULE_HEADING_RE = /^规则\s*[：:]\s*(.+?)\s*$/;
const RULE_BULLET_RE = /^\s*[-*]\s+(?:\*\*)?([^：:\n]{1,24}?)(?:\*\*)?\s*[：:]/;
const PAGE_ATTRIBUTE_RE = /^(?:[-*+]\s+)?(?:\*\*)?([^：:\n|]{1,32}?)(?:\*\*)?\s*[：:]\s*(.*)$/;
const RULE_HEADING_NUMBER_RE =
  /^(?:[0-9]+(?:[.．][0-9]+)+\s*|[一二三四五六七八九十0-9]+[、.．)]\s*)/;

function stripMarkdownDecorators(raw: string): string {
  return raw.trim().replace(/^[*_`]+|[*_`]+$/g, "").trim();
}

function buildLabelToKey(): Map<string, string> {
  const map = new Map<string, string>();
  for (const [key, aliases] of Object.entries(PAGE_OPTIONAL_ATTRIBUTE_ALIASES)) {
    for (const alias of aliases) {
      map.set(alias, key);
    }
  }
  return map;
}

/** 按页面标题切出页面块与页面属性，忽略围栏代码块内部内容。 */
export function pageBlocks(content: string): PageBlock[] {
  const labelToKey = buildLabelToKey();
  const lines = splitLines(content);
  const fences = computeFenceFlags(lines);
  const headings: Array<{ start: number; level: number; title: string }> = [];

  for (let i = 0; i < lines.length; i += 1) {
    if (fences[i]) {
      continue;
    }
    const match = HEADING_RE.exec(lines[i] ?? "");
    if (match && match[1] && match[2]) {
      headings.push({ start: i, level: match[1].length, title: match[2].trim() });
    }
  }

  const blocks: PageBlock[] = [];
  for (let pos = 0; pos < headings.length; pos += 1) {
    const current = headings[pos];
    if (!current) {
      continue;
    }
    const { entityType, name: pageName } = entityHeading(current.title);
    if (entityType !== "page" || !pageName) {
      continue;
    }
    let end = lines.length;
    for (let next = pos + 1; next < headings.length; next += 1) {
      const later = headings[next];
      if (later && later.level <= current.level) {
        end = later.start;
        break;
      }
    }
    let attributeEnd = end;
    for (let next = pos + 1; next < headings.length; next += 1) {
      const later = headings[next];
      if (!later || later.start >= end) {
        break;
      }
      if (later.level > current.level) {
        attributeEnd = later.start;
        break;
      }
    }
    const attributes: Record<string, string> = {};
    for (let i = current.start + 1; i < attributeEnd; i += 1) {
      if (fences[i]) {
        continue;
      }
      const stripped = (lines[i] ?? "").trim();
      if (!stripped) {
        continue;
      }
      if (stripped.startsWith("|") && stripped.split("|").length >= 3) {
        const cells = splitTableRow(stripped);
        if (cells.length >= 2 && !isTableSeparatorCells(cells)) {
          const label = normalizeLabel(cells[0] ?? "").replace(/[：:]$/, "").trim();
          const key = labelToKey.get(label);
          if (key && !(key in attributes)) {
            attributes[key] = stripMarkdownDecorators(cells.slice(1).join(" | "));
          }
          continue;
        }
      }
      const attr = PAGE_ATTRIBUTE_RE.exec(stripped);
      if (attr && attr[1] !== undefined && attr[2] !== undefined) {
        const label = normalizeLabel(attr[1]).replace(/[：:]$/, "").trim();
        const key = labelToKey.get(label);
        if (key && !(key in attributes)) {
          attributes[key] = stripMarkdownDecorators(attr[2]);
        }
      }
    }
    blocks.push({ name: pageName, start: current.start, end, attributes });
  }
  return blocks;
}

function candidateRuleName(title: string): string {
  const match = RULE_HEADING_RE.exec(title);
  return match && match[1] ? match[1].trim() : title;
}

/** 按规则名裁剪系统基线或契约文件，返回裁剪文本与命中的规则名集合。 */
export function pruneRuleDocument(
  text: string,
  declared: readonly string[],
): { pruned: string; found: Set<string> } {
  const declaredSet = new Set(declared);
  const hadTrailingNewline = text.endsWith("\n") || text.endsWith("\r");
  const lines = splitLines(text);
  if (hadTrailingNewline && lines[lines.length - 1] === "") {
    lines.pop();
  }
  const fences = computeFenceFlags(lines);

  const headings: Array<{ start: number; level: number; title: string }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (fences[i]) {
      continue;
    }
    const match = HEADING_RE.exec(lines[i] ?? "");
    if (match && match[1] && match[2]) {
      const strippedTitle = match[2].trim().replace(RULE_HEADING_NUMBER_RE, "").trim();
      headings.push({ start: i, level: match[1].length, title: strippedTitle });
    }
  }

  const headingEnds = new Map<number, number>();
  for (let pos = 0; pos < headings.length; pos += 1) {
    const h = headings[pos];
    if (!h) {
      continue;
    }
    let end = lines.length;
    for (let next = pos + 1; next < headings.length; next += 1) {
      const later = headings[next];
      if (later && later.level <= h.level) {
        end = later.start;
        break;
      }
    }
    headingEnds.set(h.start, end);
  }

  const found = new Set<string>();
  const dropped = new Set<number>();
  const containers: Array<{ start: number; level: number; end: number }> = [];

  for (const h of headings) {
    const ruleMatch = RULE_HEADING_RE.exec(h.title);
    if (declaredSet.has(h.title)) {
      found.add(h.title);
      continue;
    }
    if (ruleMatch && ruleMatch[1]) {
      const name = ruleMatch[1].trim();
      if (declaredSet.has(name)) {
        found.add(name);
      } else {
        const end = headingEnds.get(h.start) ?? lines.length;
        for (let i = h.start; i < end; i += 1) {
          dropped.add(i);
        }
      }
      continue;
    }
    if (h.title.includes("规则")) {
      containers.push({
        start: h.start,
        level: h.level,
        end: headingEnds.get(h.start) ?? lines.length,
      });
    }
  }

  for (const container of containers) {
    const children = headings.filter(
      (h) => h.start > container.start && h.start < container.end && h.level > container.level,
    );
    const matchedChildren = children.filter((c) => declaredSet.has(candidateRuleName(c.title)));
    if (matchedChildren.length > 0) {
      for (const m of matchedChildren) {
        found.add(candidateRuleName(m.title));
      }
      const keepHeadings = new Set<number>();
      for (const m of matchedChildren) {
        keepHeadings.add(m.start);
        const mEnd = Math.min(headingEnds.get(m.start) ?? container.end, container.end);
        // 保留命中规则标题下的全部更深层子章节
        for (const c of children) {
          if (c.start > m.start && c.start < mEnd) {
            keepHeadings.add(c.start);
          }
          // 保留嵌套在分组标题下的祖先分组标题链
          const cEnd = Math.min(headingEnds.get(c.start) ?? container.end, container.end);
          if (c.start < m.start && m.start < cEnd) {
            keepHeadings.add(c.start);
          }
        }
      }
      for (const c of children) {
        if (!keepHeadings.has(c.start)) {
          const cEnd = Math.min(headingEnds.get(c.start) ?? container.end, container.end);
          for (let i = c.start; i < cEnd; i += 1) {
            dropped.add(i);
          }
        }
      }
    }

    // 表格规则行裁剪
    let idx = container.start + 1;
    while (idx < container.end) {
      if (dropped.has(idx) || fences[idx] || !(lines[idx] ?? "").trim().startsWith("|")) {
        idx += 1;
        continue;
      }
      const tableStart = idx;
      const tableLines: Array<{ lineIndex: number; text: string }> = [];
      while (
        idx < container.end &&
        !dropped.has(idx) &&
        !fences[idx] &&
        (lines[idx] ?? "").trim().startsWith("|")
      ) {
        tableLines.push({ lineIndex: idx, text: lines[idx] ?? "" });
        idx += 1;
      }
      if (tableLines.length < 3) {
        continue;
      }
      const headerCells = splitTableRow(tableLines[0]?.text ?? "");
      if (headerCells.length === 0 || !(headerCells[0] ?? "").includes("规则")) {
        continue;
      }
      const bodyRows = tableLines.slice(2);
      const keptRows: Array<{ lineIndex: number; text: string }> = [];
      for (const row of bodyRows) {
        const cells = splitTableRow(row.text);
        const name = cells[0] ?? "";
        if (declaredSet.has(name)) {
          keptRows.push(row);
          found.add(name);
        }
      }
      if (keptRows.length === bodyRows.length) {
        continue;
      }
      if (keptRows.length === 0) {
        for (let i = tableStart; i < tableStart + tableLines.length; i += 1) {
          dropped.add(i);
        }
      } else {
        const keptSet = new Set(keptRows.map((r) => r.lineIndex));
        for (const row of bodyRows) {
          if (!keptSet.has(row.lineIndex)) {
            dropped.add(row.lineIndex);
          }
        }
      }
    }

    // 列表条目规则裁剪
    const bulletLines: Array<{ lineIndex: number; indent: number; name: string }> = [];
    for (let lineIndex = container.start + 1; lineIndex < container.end; lineIndex += 1) {
      if (dropped.has(lineIndex) || fences[lineIndex]) {
        continue;
      }
      const rawLine = lines[lineIndex] ?? "";
      const match = RULE_BULLET_RE.exec(rawLine);
      if (match && match[1]) {
        const indent = rawLine.length - rawLine.replace(/^[ \t]+/, "").length;
        bulletLines.push({ lineIndex, indent, name: match[1].trim() });
      }
    }

    const bulletBlockEnd = (bLine: number, bIndent: number): number => {
      let cont = bLine + 1;
      while (cont < container.end && !dropped.has(cont)) {
        const rawCont = lines[cont] ?? "";
        if (!rawCont.trim()) {
          break;
        }
        const contIndent = rawCont.length - rawCont.replace(/^[ \t]+/, "").length;
        if (contIndent > bIndent) {
          cont += 1;
        } else {
          break;
        }
      }
      return cont;
    };

    const matchedIndents = new Set(
      bulletLines.filter((b) => declaredSet.has(b.name)).map((b) => b.indent),
    );
    const hasPrefixedRule = bulletLines.some(
      (b) => !isRuleMetaKey(b.name) && RULE_BULLET_PREFIX_RE.test(b.name),
    );
    if (matchedIndents.size > 0 || hasPrefixedRule) {
      const bulletRanges = new Map<number, number>();
      for (const b of bulletLines) {
        bulletRanges.set(b.lineIndex, bulletBlockEnd(b.lineIndex, b.indent));
      }
      const protectedLines = new Set<number>();
      const matchedBulletLines = new Set(
        bulletLines.filter((b) => declaredSet.has(b.name)).map((b) => b.lineIndex),
      );
      for (const ml of matchedBulletLines) {
        protectedLines.add(ml);
        const rEnd = bulletRanges.get(ml) ?? ml + 1;
        for (let i = ml + 1; i < rEnd; i += 1) {
          protectedLines.add(i);
        }
      }
      for (const b of bulletLines) {
        if (matchedBulletLines.has(b.lineIndex)) {
          continue;
        }
        const rEnd = bulletRanges.get(b.lineIndex) ?? b.lineIndex + 1;
        for (const ml of matchedBulletLines) {
          if (ml > b.lineIndex && ml < rEnd) {
            protectedLines.add(b.lineIndex);
            break;
          }
        }
      }
      for (const b of bulletLines) {
        if (protectedLines.has(b.lineIndex) || isRuleMetaKey(b.name)) {
          continue;
        }
        if (RULE_BULLET_PREFIX_RE.test(b.name) || matchedIndents.has(b.indent)) {
          dropped.add(b.lineIndex);
          const rEnd = bulletRanges.get(b.lineIndex) ?? b.lineIndex + 1;
          for (let cont = b.lineIndex + 1; cont < rEnd; cont += 1) {
            if (!protectedLines.has(cont)) {
              dropped.add(cont);
            }
          }
        }
      }
      for (const b of bulletLines) {
        if (declaredSet.has(b.name) && !dropped.has(b.lineIndex)) {
          found.add(b.name);
        }
      }
    }
  }

  let pruned = lines.filter((_, index) => !dropped.has(index)).join("\n");
  if (hadTrailingNewline) {
    pruned += "\n";
  }
  return { pruned, found };
}

/** 保留模块公共章，仅保留目标页面子树，剔除兄弟页面。 */
export function sliceModulePage(content: string, page: PageBlock): string {
  const hadTrailingNewline = content.endsWith("\n") || content.endsWith("\r");
  const lines = splitLines(content);
  if (hadTrailingNewline && lines[lines.length - 1] === "") {
    lines.pop();
  }
  const drop = new Set<number>();
  for (const block of pageBlocks(content)) {
    if (block.name === page.name) {
      continue;
    }
    for (let i = block.start; i < block.end; i += 1) {
      drop.add(i);
    }
  }
  let sliced = lines.filter((_, index) => !drop.has(index)).join("\n");
  if (hadTrailingNewline) {
    sliced += "\n";
  }
  return sliced;
}
