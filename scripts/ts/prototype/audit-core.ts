/**
 * ShitPM Prototype 专属只读审计核心（10 条规则，迁自 scripts/spm-prototype-audit.mjs）。
 *
 * 绝对只读：不写文件、不提供自动修复、不复制官方 tone.mjs 规则。
 * 0 文件扫描时返回 ok: false 并退出 2（fail-closed）。
 */

import { existsSync, readdirSync, statSync } from "node:fs";
import { join, posix, relative, resolve } from "node:path";
import { isDirPath, isFilePath, readUtf8Safe, splitLines, toPosixPath } from "../lib/index.ts";

export const PROTOTYPE_AUDIT_RULES: Readonly<Record<string, string>> = {
  "SPM-RAW-001": "禁止用原生标签仿造 Tone 组件",
  "SPM-STATE-001": "禁止业务写 data-state，请用 data-spm-state",
  "SPM-FONT-001": "禁止外部字体",
  "SPM-CDN-001": "禁止 CDN 外链",
  "SPM-ICON-001": "禁止外部图标库",
  "SPM-OVERRIDE-001": "禁止绕过设计变量的硬编码色值",
  "SPM-CARD-001": "禁止卡片包表或嵌套卡片边框",
  "SPM-JSX-001": "禁止 @/ 导入与零构建原型里的非法 JSX",
  "SPM-FAKE-TONE-001": "禁止仅引入 Tone 底座或 React 而不调用 Tone UI 组件（假 Tone）",
  "SPM-MOBILE-BASE-001": "检测到移动端业务信号但 index.html 未加载 vendor/tone/tone-mobile.js",
};

export interface PrototypeAuditFinding {
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly message: string;
  readonly snippet: string;
}

export interface PrototypeAuditPayload {
  readonly ok: boolean;
  readonly error?: string;
  readonly project_root: string;
  readonly scanned_files: readonly string[];
  readonly rules: Readonly<Record<string, string>>;
  readonly findings: readonly PrototypeAuditFinding[];
}

export interface PrototypeAuditResult {
  readonly exitCode: 0 | 1 | 2;
  readonly payload: PrototypeAuditPayload;
}

const GLUE_FILES: readonly string[] = [
  "routes.js",
  "app.js",
  "workflow.js",
  "role.js",
  "project.config.js",
  "charts.js",
];

const NON_UI_TONE_SYMBOLS: ReadonlySet<string> = new Set([
  "React", "ReactDOM", "ReactDOMClient", "h", "mount",
  "ToneTheme", "ToneDomState", "applyToneProjectConfig",
  "getPrimaryButtonVariant", "spmAttrs",
]);

const TONE_NS_SOURCE = "\\b(?:Tone|ToneCore|ToneWorkbench|ToneMobile|ToneDashboard|TonePortal)\\.(Tone[A-Z]\\w*)\\b";
const RAW_TAGS = "button|input|select|textarea|table|thead|tbody|tr|td|th|dialog";
const EXTERNAL_ICON_SOURCE = "(lucide-react|@iconify|iconify|font-?awesome|@fortawesome|heroicons|feather-icons|react-icons)";
const COLOR_SOURCE = "#[0-9a-fA-F]{3,8}\\b|\\brgba?\\(|\\bhsla?\\(";

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function lineOf(text: string, index: number): number {
  return splitLines(text.slice(0, index)).length;
}

function snippetOf(text: string, index: number): string {
  const start = text.lastIndexOf("\n", index) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end === -1 ? text.length : end).trim().slice(0, 160);
}

function stripJsComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, "");
}

function stripHtmlComments(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, (match) => match.replace(/[^\n]/g, " "));
}

function stripCssComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "));
}

interface HCallRange {
  readonly start: number;
  readonly end: number;
  readonly name: string;
}

function hCallRanges(text: string): HCallRange[] {
  const ranges: HCallRange[] = [];
  const re = /\bh\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const open = text.indexOf("(", match.index + match[0].length - 1);
    if (open === -1) continue;
    let depth = 0;
    for (let index = open; index < text.length; index += 1) {
      const ch = text[index];
      if (ch === "(") depth += 1;
      else if (ch === ")") {
        depth -= 1;
        if (depth === 0) {
          const head = /^\s*([A-Za-z_$][\w$.]*)/.exec(text.slice(open + 1, index));
          ranges.push({ start: match.index, end: index, name: head?.[1] ?? "" });
          break;
        }
      }
    }
  }
  return ranges;
}

function checkCardNesting(text: string): number[] {
  const calls = hCallRanges(text);
  const cards = calls.filter((call) => /^(?:Tone\.)?ToneCard$/.test(call.name));
  const inner = calls.filter((call) => /^(?:Tone\.)?(?:ToneCard|ToneTable)$/.test(call.name));
  const hits: number[] = [];
  for (const card of cards) {
    const offender = inner.find((call) => call.start > card.start && call.end < card.end);
    if (offender) hits.push(card.start);
  }
  return hits;
}

function collectToneLocalUiNames(code: string): Set<string> {
  const localNames = new Set<string>();
  const destructureRe = /(?:const|let|var)\s*\{([^}]+)\}\s*=\s*(?:window\.)?(?:Tone|ToneCore|ToneWorkbench|ToneMobile|ToneDashboard|TonePortal)\b/g;
  const objAssignDestrRe = /(?:const|let|var)\s*\{([^}]+)\}\s*=\s*Object\.assign\s*\([^)]*\b(?:Tone|ToneCore|ToneWorkbench|ToneMobile|ToneDashboard|TonePortal)\b[^)]*\)/g;
  for (const re of [destructureRe, objAssignDestrRe]) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(code)) !== null) {
      const body = match[1];
      if (!body) continue;
      for (const rawPart of body.split(",")) {
        const part = rawPart.trim();
        if (!part) continue;
        const aliasMatch = /^([A-Za-z_$][\w$]*)\s*:\s*([A-Za-z_$][\w$]*)(?:\s*=.*)?$/.exec(part);
        const identMatch = /^([A-Za-z_$][\w$]*)(?:\s*=.*)?$/.exec(part);
        const orig = aliasMatch?.[1] ?? identMatch?.[1] ?? "";
        const local = aliasMatch?.[2] ?? orig;
        if (/^Tone[A-Z]\w*$/.test(orig) && !NON_UI_TONE_SYMBOLS.has(orig) && local) {
          localNames.add(local);
        }
      }
    }
  }
  return localNames;
}

function hasFakeToneViolation(rel: string, code: string): boolean {
  if (!/^src\/(?:pages|lib)\/.+\.(?:js|jsx|mjs)$/i.test(rel)) return false;
  if (GLUE_FILES.some((name) => rel === `src/${name}`)) return false;

  const importedRuntime = new Set<string>();
  const importedComponents = new Set<string>();
  const relDir = posix.dirname(rel);
  const importRe = /\bimport\s+([^;"']+)\s+from\s+["']([^"']+)["']/g;
  let im: RegExpExecArray | null;
  while ((im = importRe.exec(code)) !== null) {
    const clause = (im[1] ?? "").trim();
    const spec = (im[2] ?? "").trim();
    const isRuntime = /(?:^|\/)runtime\/tone-page-engine(?:\.js|\.mjs)?$/.test(spec);
    let isLocalComponent = false;
    if (spec.startsWith("./") || spec.startsWith("../")) {
      const resolvedPosix = posix.normalize(posix.join(relDir, spec));
      isLocalComponent = /^src\/(?:lib|runtime|pages)\//.test(resolvedPosix);
    }
    if (!isRuntime && !isLocalComponent) continue;
    const named = /\{([^}]+)\}/.exec(clause);
    if (named?.[1]) {
      for (const rawPart of named[1].split(",")) {
        const part = rawPart.trim();
        const aliasMatch = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(part);
        const orig = aliasMatch?.[1] ?? part;
        const local = aliasMatch?.[2] ?? part;
        if (isRuntime && orig === "mountStandardPage" && local) importedRuntime.add(local);
        if (isLocalComponent && /^[A-Z][A-Za-z0-9_$]*$/.test(orig) && local) importedComponents.add(local);
      }
    }
    const defaultMatch = /^([A-Za-z_$][\w$]*)/.exec(clause);
    const defaultLocal = defaultMatch?.[1];
    if (defaultLocal && defaultLocal !== "{" && defaultLocal !== "*") {
      if (isLocalComponent && /^[A-Z][A-Za-z0-9_$]*$/.test(defaultLocal)) {
        importedComponents.add(defaultLocal);
      }
    }
  }
  for (const fn of importedRuntime) {
    if (new RegExp(`\\b${escapeRegExp(fn)}\\s*\\(`).test(code)) return false;
  }

  for (const m of code.matchAll(new RegExp(TONE_NS_SOURCE, "g"))) {
    const sym = m[1];
    if (sym && !NON_UI_TONE_SYMBOLS.has(sym)) return false;
  }
  for (const m of code.matchAll(/\b(?:h|createElement)\s*\(\s*(Tone[A-Z]\w*)\b/g)) {
    const sym = m[1];
    if (sym && !NON_UI_TONE_SYMBOLS.has(sym)) return false;
  }
  const localToneUi = collectToneLocalUiNames(code);
  for (const local of localToneUi) {
    if (new RegExp(`\\b(?:h|createElement)\\s*\\(\\s*${escapeRegExp(local)}\\b`).test(code)) return false;
  }
  for (const comp of importedComponents) {
    if (new RegExp(`\\b(?:h|createElement)\\s*\\(\\s*${escapeRegExp(comp)}\\b`).test(code)) return false;
  }

  const hCount = hCallRanges(code).length;
  const ceCount = (code.match(/\bReact\.createElement\s*\(/g) ?? []).length;
  const hasCreateRoot = /\bReactDOMClient\.createRoot\b/.test(code);
  return hasCreateRoot || hCount + ceCount >= 3;
}

export function collectAuditTargetFiles(root: string): string[] {
  const files: string[] = [];
  const add = (rel: string): void => {
    const abs = join(root, rel);
    if (existsSync(abs) && statSync(abs).isFile()) {
      files.push(toPosixPath(rel));
    }
  };
  const walkDir = (subRel: string, extRe: RegExp): void => {
    const startDir = join(root, subRel);
    if (!isDirPath(startDir)) return;
    const walk = (dir: string): void => {
      const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        const abs = join(dir, entry.name);
        const rel = toPosixPath(relative(root, abs));
        if (entry.isDirectory()) {
          if (entry.name === "node_modules" || entry.name === ".git") continue;
          if (rel === "vendor/tone" || rel.startsWith("vendor/tone/")) continue;
          if (rel === "src/generated" || rel.startsWith("src/generated/")) continue;
          walk(abs);
        } else if (entry.isFile() && extRe.test(entry.name)) {
          files.push(rel);
        }
      }
    };
    walk(startDir);
  };
  add("index.html");
  add("tokens.css");
  for (const name of GLUE_FILES) add(join("src", name));
  walkDir(join("src", "pages"), /\.(js|jsx|mjs|html|css)$/i);
  walkDir(join("src", "lib"), /\.(js|jsx|mjs|css)$/i);
  walkDir(join("src", "styles"), /\.css$/i);
  walkDir("src", /\.css$/i);
  return [...new Set(files)];
}

export function checkPrototypeFileContent(rel: string, rawText: string): PrototypeAuditFinding[] {
  const findings: PrototypeAuditFinding[] = [];
  const add = (rule: string, index: number, message: string): void => {
    const line = lineOf(rawText, index);
    if (findings.some((item) => item.rule === rule && item.line === line)) return;
    findings.push({ rule, file: rel, line, message, snippet: snippetOf(rawText, index) });
  };
  const isCss = rel.endsWith(".css");
  const isHtml = rel.endsWith(".html");
  const code = isCss ? stripCssComments(rawText) : isHtml ? stripHtmlComments(rawText) : stripJsComments(rawText);

  for (const match of code.matchAll(new RegExp(`\\bh\\(\\s*["'](?:${RAW_TAGS})["']|<\\s*(?:${RAW_TAGS})\\b`, "gi"))) {
    add("SPM-RAW-001", match.index ?? 0, "原生标签不能冒充 Tone 组件，请改用 Tone 组件");
  }
  for (const match of code.matchAll(/\bdata-state\b/g)) {
    add("SPM-STATE-001", match.index ?? 0, "业务状态锚点写 data-spm-state，不写 data-state");
  }
  for (const match of code.matchAll(/https?:\/\/[^\s"'`)]+/g)) {
    const url = match[0];
    if (/^https?:\/\/www\.w3\.org\//.test(url)) continue;
    if (/font|woff2?|typekit|googleapis|gstatic/i.test(url)) {
      add("SPM-FONT-001", match.index ?? 0, `外部字体地址：${url}`);
    } else {
      add("SPM-CDN-001", match.index ?? 0, `外部 CDN 或网络地址：${url}`);
    }
  }
  if (/@import\s+url\(\s*["']?https?:/i.test(code)) {
    add("SPM-FONT-001", code.search(/@import\s+url\(\s*["']?https?:/i), "CSS 不得从外部地址导入字体或样式");
  }
  for (const match of code.matchAll(new RegExp(EXTERNAL_ICON_SOURCE, "gi"))) {
    add("SPM-ICON-001", match.index ?? 0, `外部图标库：${match[1] ?? match[0]}`);
  }

  if (rel !== "tokens.css") {
    let colorSource = code;
    if (rel.endsWith("src/charts.js")) {
      colorSource = colorSource
        .replace(/const\s+FALLBACK_CHART_COLORS\s*=\s*\[[\s\S]*?\]/, "const FALLBACK_CHART_COLORS = [];")
        .replace(/(token\([^)]*?),\s*(["'])(?:#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\))\2\s*\)/g, "$1)");
    }
    for (const match of colorSource.matchAll(new RegExp(COLOR_SOURCE, "g"))) {
      add("SPM-OVERRIDE-001", match.index ?? 0, `硬编码色值 ${match[0]} 应改用 --tone-* 设计变量`);
    }
  }

  if (rel.includes("/pages/") || rel.includes("/lib/") || rel.endsWith(".jsx")) {
    for (const index of checkCardNesting(code)) {
      add("SPM-CARD-001", index, "卡片内不要再包表格或另一张卡片");
    }
  }

  if (!isCss && !isHtml && hasFakeToneViolation(rel, code)) {
    add(
      "SPM-FAKE-TONE-001",
      0,
      "检测到大量 h()/createRoot 渲染但未调用任何 Tone UI 组件（假 Tone），请改用 Tone 组件或复用 runtime/tone-page-engine",
    );
  }

  if (!rel.endsWith(".jsx")) {
    for (const match of code.matchAll(/import\s+[^;]*?from\s+["']@\//g)) {
      add("SPM-JSX-001", match.index ?? 0, '禁止 "@/..." 别名导入');
    }
    for (const match of code.matchAll(/(?:return|=>)\s*\(\s*<(?!\/)/g)) {
      add("SPM-JSX-001", match.index ?? 0, "零构建原型不能在 .js 里写 JSX，请用 ToneCore.h");
    }
  }
  return findings;
}

function detectMobileSignal(root: string, files: readonly string[]): { file: string; signal: string } | null {
  const candidates = files.filter(
    (rel) => rel === "src/routes.js" || /^src\/(?:pages|lib)\/.+\.(?:js|jsx|mjs)$/i.test(rel),
  );
  const checks: readonly { label: string; re: RegExp }[] = [
    { label: "ToneMobile", re: /\bToneMobile\b/ },
    { label: 'shell: "mobile"', re: /\bshell\s*(?::|===?)\s*["']mobile["']/ },
    { label: "mobile: true", re: /\bmobile\s*:\s*true\b/ },
    { label: "移动端路由路径", re: /["'`]\/(?:[\w-]+\/)*mobile(?:\/|["'`])|["'`](?:\/|\.\.?\/)[^"'`\s]*-mobile(?:\/|["'`])/ },
  ];
  for (const rel of candidates) {
    const readRes = readUtf8Safe(join(root, rel));
    if (!readRes.ok) continue;
    const code = stripJsComments(readRes.data);
    for (const item of checks) {
      if (item.re.test(code)) return { file: rel, signal: item.label };
    }
  }
  return null;
}

function checkMobileBase(root: string, files: readonly string[]): PrototypeAuditFinding[] {
  const hit = detectMobileSignal(root, files);
  if (!hit) return [];
  const indexPath = join(root, "index.html");
  if (!isFilePath(indexPath)) {
    return [{
      rule: "SPM-MOBILE-BASE-001",
      file: "index.html",
      line: 1,
      message: `检测到移动端业务信号（${hit.file}: ${hit.signal}），但缺少 index.html 无法校验 vendor/tone/tone-mobile.js 加载`,
      snippet: "",
    }];
  }
  const readRes = readUtf8Safe(indexPath);
  if (!readRes.ok) {
    return [{
      rule: "SPM-MOBILE-BASE-001",
      file: "index.html",
      line: 1,
      message: `无法读取 index.html：${readRes.message}`,
      snippet: "",
    }];
  }
  const cleanHtml = stripHtmlComments(readRes.data);
  const hasScript = /<script\b[^>]*\bsrc\s*=\s*["'](?:\.\/)?vendor\/tone\/tone-mobile\.js(?:\?[^"']*)?["']/i.test(cleanHtml);
  if (hasScript) return [];
  return [{
    rule: "SPM-MOBILE-BASE-001",
    file: "index.html",
    line: 1,
    message: `检测到移动端业务信号（${hit.file}: ${hit.signal}），但 index.html 未加载 vendor/tone/tone-mobile.js`,
    snippet: "",
  }];
}

export function runSpmPrototypeAudit(projectRoot: string): PrototypeAuditResult {
  const root = resolve(projectRoot);
  if (!isDirPath(root)) {
    return {
      exitCode: 2,
      payload: {
        ok: false,
        error: `原型目录不存在: ${root}`,
        project_root: root,
        scanned_files: [],
        rules: PROTOTYPE_AUDIT_RULES,
        findings: [],
      },
    };
  }
  const files = collectAuditTargetFiles(root);
  if (files.length === 0) {
    return {
      exitCode: 2,
      payload: {
        ok: false,
        error: `未扫描到任何原型业务文件: ${root}`,
        project_root: root,
        scanned_files: [],
        rules: PROTOTYPE_AUDIT_RULES,
        findings: [],
      },
    };
  }
  const findings: PrototypeAuditFinding[] = [];
  for (const rel of files) {
    const readRes = readUtf8Safe(join(root, rel));
    if (!readRes.ok) {
      return {
        exitCode: 2,
        payload: {
          ok: false,
          error: `读取原型文件失败（${rel}）: ${readRes.message}`,
          project_root: root,
          scanned_files: files,
          rules: PROTOTYPE_AUDIT_RULES,
          findings: [],
        },
      };
    }
    findings.push(...checkPrototypeFileContent(rel, readRes.data));
  }
  findings.push(...checkMobileBase(root, files));
  return {
    exitCode: findings.length === 0 ? 0 : 1,
    payload: {
      ok: findings.length === 0,
      project_root: root,
      scanned_files: files,
      rules: PROTOTYPE_AUDIT_RULES,
      findings,
    },
  };
}
