/**
 * 统一上下文体量估算（与 shared_md.py 的 estimate_tokens 100% 数值等价）。
 *
 * 仅用于预算与门禁，不替代目标模型 tokenizer。
 * 按 Unicode 码点遍历（`for...of`），确保与 Python `len(text)` 统计口径一致。
 */

/** 估算文本 token 数，严格匹配 Python `shared_md.estimate_tokens`。 */
export function estimateTokens(text: string): number {
  if (!text) {
    return 0;
  }
  let cjk = 0;
  let total = 0;
  for (const ch of text) {
    total += 1;
    const code = ch.codePointAt(0);
    if (code === undefined) {
      continue;
    }
    if (
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    ) {
      cjk += 1;
    }
  }
  return Math.max(1, Math.trunc(cjk * 0.6 + (total - cjk) * 0.25 + 0.999999));
}
