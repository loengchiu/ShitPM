/**
 * 材料索引分段关键词与 Markdown 渲染辅助（自 source-index-core.ts 拆分）。
 */

import { estimateTokens, splitLines } from "../lib/index.ts";
import type { SourceIndex, SourceSegment } from "./source-index-types.ts";

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*$/;
const WORD_RE = /[A-Za-z][A-Za-z0-9_-]{2,}|[\u4e00-\u9fff]{2,8}/g;
const STOPWORDS: ReadonlySet<string> = new Set([
  "以及", "然后", "可以", "需要", "进行", "相关", "内容", "信息", "系统", "用户", "这个", "当前",
]);

export function extractKeywords(text: string, limit = 12): string[] {
  const counts = new Map<string, number>();
  for (const raw of text.match(WORD_RE) ?? []) {
    if (STOPWORDS.has(raw)) continue;
    const word = raw.toLowerCase();
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, limit)
    .map(([word]) => word);
}

export function buildSegments(text: string): SourceSegment[] {
  const lines = splitLines(text);
  const headings: Array<{ line: number; level: number; title: string }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = HEADING_RE.exec(lines[i] ?? "");
    if (m && m[1] && m[2]) {
      headings.push({ line: i + 1, level: m[1].length, title: m[2].trim() });
    }
  }
  const result: SourceSegment[] = [];
  if (headings.length > 0) {
    for (let pos = 0; pos < headings.length; pos += 1) {
      const current = headings[pos];
      if (!current) continue;
      const next = headings[pos + 1];
      const end = next ? next.line - 1 : lines.length;
      const body = lines.slice(current.line - 1, end).join("\n").trim();
      result.push({
        title: current.title,
        topic: current.title,
        line_start: current.line,
        line_end: end,
        heading_level: current.level,
        keywords: extractKeywords(body),
        characters: body.length,
        tokens: estimateTokens(body),
      });
    }
    return result;
  }
  const windowSize = 80;
  for (let start = 1; start <= lines.length; start += windowSize) {
    const end = Math.min(lines.length, start + windowSize - 1);
    const body = lines.slice(start - 1, end).join("\n").trim();
    if (body) {
      result.push({
        title: `材料片段 ${start}-${end}`,
        topic: "未分节材料",
        line_start: start,
        line_end: end,
        heading_level: null,
        keywords: extractKeywords(body),
        characters: body.length,
        tokens: estimateTokens(body),
      });
    }
  }
  return result;
}

export function renderSourceIndexMarkdown(index: SourceIndex): string {
  const lines: string[] = [
    "# 项目级材料索引",
    "",
    "> 该索引只用于定位材料；事实资产必须带材料版本和来源行范围。",
    "",
  ];
  for (const item of index.files) {
    lines.push(
      `## ${item.path}`,
      "",
      `- 来源 ID：\`${item.source_id}\``,
      `- SHA-256：\`${item.sha256}\``,
      `- 规模：${item.lines} 行，约 ${item.tokens} token`,
      "",
      "| 主题 | 行范围 | 关键词 | 体量 |",
      "|---|---:|---|---:|",
    );
    for (const seg of item.segments) {
      const words = seg.keywords.length > 0 ? seg.keywords.join("、") : "—";
      lines.push(`| ${seg.title.replaceAll("|", "／")} | ${seg.line_start}-${seg.line_end} | ${words} | ${seg.tokens} |`);
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}
