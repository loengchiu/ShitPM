/**
 * Design Index 体验指南（DESIGN.md）非阻断摘要汇总（迁自 design-index.py）。
 */

import { basename } from "node:path";
import { DESIGN_ROOT_REL_POSIX, isFilePath, readUtf8Safe, resolveWithinRoot, splitLines } from "../../lib/index.ts";

const STYLE_SOURCE_PRESET_RE = /风格来源\s*[：:]\s*Tone\s*预设\s+([^\s；;，,。]+)/;
const FRONTMATTER_RE = /^[ \t]*---[ \t]*\n[\s\S]*?\n[ \t]*---[ \t]*(?:\n|$)/;
const HTML_COMMENT_RE = /^[ \t]*<!--[\s\S]*?-->[ \t]*(?:\n|$)/;
const LAYOUT_HEADING_RE = /^###\s*页面布局[：:]\s*(.+?)\s*$/gm;

function stripLeadingNoise(content: string): string {
  let text = content.replace(/\r\n?/g, "\n");
  while (true) {
    const fm = FRONTMATTER_RE.exec(text);
    if (fm) {
      text = text.slice(fm[0].length);
      continue;
    }
    const cm = HTML_COMMENT_RE.exec(text);
    if (cm) {
      text = text.slice(cm[0].length);
      continue;
    }
    return text;
  }
}

function leadingQuoteBlock(content: string): string {
  const lines = splitLines(stripLeadingNoise(content));
  let idx = 0;
  while (idx < lines.length && !(lines[idx] ?? "").trim()) {
    idx += 1;
  }
  const first = lines[idx] ?? "";
  if (/^\s{0,3}#\s+/.test(first)) {
    idx += 1;
  }
  const quote: string[] = [];
  while (idx < lines.length) {
    const stripped = (lines[idx] ?? "").trim();
    if (!stripped) {
      idx += 1;
      continue;
    }
    if (!stripped.startsWith(">")) {
      break;
    }
    quote.push(stripped);
    idx += 1;
  }
  return quote.join("\n");
}

export function compileExperience(
  projectRoot: string,
  guideEntries: readonly Record<string, unknown>[],
  pages: readonly Record<string, unknown>[],
): Record<string, unknown> {
  let hasDesignMd = false;
  let presetId: string | null = null;
  const layoutPages: string[] = [];

  for (const entry of guideEntries) {
    const rel = entry["path"];
    if (typeof rel !== "string") {
      continue;
    }
    const check = resolveWithinRoot(projectRoot, `${DESIGN_ROOT_REL_POSIX}/${rel}`);
    if (!check.ok || !isFilePath(check.data.absolute)) {
      continue;
    }
    const fileName = basename(check.data.absolute);
    if (fileName === "DESIGN.md") {
      hasDesignMd = true;
    }
    const readRes = readUtf8Safe(check.data.absolute);
    if (!readRes.ok) {
      continue;
    }
    if (fileName === "DESIGN.md" && presetId === null) {
      const m = STYLE_SOURCE_PRESET_RE.exec(leadingQuoteBlock(readRes.data));
      if (m && m[1]) {
        presetId = m[1].trim();
      }
    }
    const re = new RegExp(LAYOUT_HEADING_RE.source, "gm");
    let lm: RegExpExecArray | null;
    while ((lm = re.exec(readRes.data)) !== null) {
      const name = (lm[1] ?? "").trim();
      if (name && !layoutPages.includes(name)) {
        layoutPages.push(name);
      }
    }
  }

  const designPages = pages
    .map((p) => (typeof p["name"] === "string" ? p["name"].trim() : ""))
    .filter(Boolean);
  const missingPages = designPages.filter((name) => !layoutPages.includes(name));
  const orphanPages = layoutPages.filter((name) => !designPages.includes(name));

  const experience: Record<string, unknown> = {
    has_design_md: hasDesignMd,
    layout_pages: layoutPages,
    missing_pages: missingPages,
    orphan_pages: orphanPages,
  };
  if (presetId) {
    experience["preset"] = presetId;
  }
  return experience;
}
