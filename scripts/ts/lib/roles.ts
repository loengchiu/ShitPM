/**
 * 括号感知角色切分公共工具。
 *
 * 修复旧正则直接切分导致 `部门主管（审批人/主管）` 被拆出虚假角色 `主管` 的缺陷：
 * 仅在圆括号深度为 0 时按分隔符（`、，,/|；;` 及中文连词 `或`/`及`/`与`）切分。
 */

export const EMPTY_ROLE_TOKENS: ReadonlySet<string> = new Set([
  "",
  "无",
  "不适用",
  "-",
  "--",
  "—",
]);

export const NON_HUMAN_ROLE_TOKENS: ReadonlySet<string> = new Set([
  ...EMPTY_ROLE_TOKENS,
  "系统",
  "自动",
  "系统自动",
  "系统同步",
  "系统定时任务",
  "外部系统同步",
  "系统自动同步",
  "后台任务",
  "定时任务",
  "外部系统",
  "第三方系统",
  "接口",
  "回调",
]);

export const WILDCARD_ROLE_TOKENS: ReadonlySet<string> = new Set([
  "全部角色",
  "所有角色",
  "任意角色",
  "全部登录角色",
  "登录用户",
  "全部",
]);

const PARENTHETICAL_RE = /[（(][^）)]*[）)]/g;

const PUNCT_DELIMITERS: ReadonlySet<string> = new Set(["、", "，", ",", "/", "|", "；", ";"]);

const COMPOUND_WITH_YU = new Set(["参", "干", "授", "给", "赠", "施", "预"]);
const COMPOUND_WITH_JI_BEFORE = new Set(["涉", "普", "波", "提", "顾", "触", "危", "累", "埃"]);
const COMPOUND_WITH_JI_AFTER = new Set(["时", "早", "格", "第"]);

/** 在括号深度 0 处匹配分隔符宽度（返回 0 表示非分隔符，避免拆断 `参与方`/`涉及方`/`及时`）。 */
function delimiterLengthAt(text: string, index: number): number {
  const ch = text.charAt(index);
  if (PUNCT_DELIMITERS.has(ch)) {
    return 1;
  }
  // 优先按完整连词匹配，避免 `以及` 残留 `以`、`或者` 残留 `者`
  if (text.startsWith("以及", index) || text.startsWith("或者", index)) {
    return 2;
  }
  if (ch === "与") {
    const prev = index > 0 ? text.charAt(index - 1) : "";
    return COMPOUND_WITH_YU.has(prev) ? 0 : 1;
  }
  if (ch === "及") {
    const prev = index > 0 ? text.charAt(index - 1) : "";
    const next = index + 1 < text.length ? text.charAt(index + 1) : "";
    if (COMPOUND_WITH_JI_BEFORE.has(prev) || COMPOUND_WITH_JI_AFTER.has(next)) {
      return 0;
    }
    return 1;
  }
  if (ch === "或") {
    const next = index + 1 < text.length ? text.charAt(index + 1) : "";
    return next === "许" ? 0 : 1;
  }
  return 0;
}

/** 括号感知切分角色原文，保留每段原始内容（含括号说明）并去除首尾空白与空段。 */
export function splitRolesRaw(raw: string): string[] {
  if (typeof raw !== "string") {
    return [];
  }
  const text = raw.trim();
  if (!text) {
    return [];
  }
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charAt(i);
    if (ch === "(" || ch === "（") {
      depth += 1;
      continue;
    }
    if (ch === ")" || ch === "）") {
      if (depth > 0) {
        depth -= 1;
      }
      continue;
    }
    if (depth === 0) {
      const sepLen = delimiterLengthAt(text, i);
      if (sepLen > 0) {
        const segment = text.slice(start, i).trim();
        if (segment) {
          parts.push(segment);
        }
        start = i + sepLen;
        i += sepLen - 1;
      }
    }
  }
  const tail = text.slice(start).trim();
  if (tail) {
    parts.push(tail);
  }
  return parts;
}

export interface SplitRolesOptions {
  /** 是否剔除括号说明（如 `审批人（含代审）` -> `审批人`），默认 true。 */
  readonly stripParenthetical?: boolean;
  /** 是否过滤非人工/系统角色词（如 `系统`、`定时任务`），默认 false。 */
  readonly excludeNonHuman?: boolean;
}

/** 剥离角色名中的括号注释（安全处理嵌套/成对中英文圆括号）。 */
export function stripRoleParenthetical(role: string): string {
  let prev = role;
  let next = prev.replace(PARENTHETICAL_RE, "");
  while (next !== prev) {
    prev = next;
    next = prev.replace(PARENTHETICAL_RE, "");
  }
  return next.trim();
}

/**
 * 括号感知切分并归一化角色列表（按出现顺序去重）。
 *
 * 默认剥离括号注释并过滤空占位词（无/不适用/-/-/—）。
 */
export function splitRoles(raw: string, options: SplitRolesOptions = {}): string[] {
  const stripParens = options.stripParenthetical ?? true;
  const excludeNonHuman = options.excludeNonHuman ?? false;
  const blocked = excludeNonHuman ? NON_HUMAN_ROLE_TOKENS : EMPTY_ROLE_TOKENS;

  const result: string[] = [];
  const seen = new Set<string>();
  for (const part of splitRolesRaw(raw)) {
    const cleaned = stripParens ? stripRoleParenthetical(part) : part.trim();
    if (!cleaned || blocked.has(cleaned) || seen.has(cleaned)) {
      continue;
    }
    seen.add(cleaned);
    result.push(cleaned);
  }
  return result;
}
