# Tone UI Rules — Typography, Weights & Fonts

> Rules: `TONE-009`, `TONE-010`. Token values at `https://tonenote.chendahuang.com/r/tone/tokens/typography.md`.

## Hard `12px` Floor (`MUST`)
- **NEVER** render `< 12px` text (`8px–11.5px`, `text-[10px]`, `text-[11px]`, or deprecated `--tone-text-2xs`).
- Body & primary controls: `14px–15px`; forms, tables & secondary metadata: `13px–14px`; `12px` strictly for compact badges, `<kbd>`, and chart ticks (never paragraphs or labels).

## 3-Tier Weight Charter (`400 / 500 / 600` Only)
- `600` (`font-semibold`): Page, section, card headings and hero KPI figures only.
- `500` (`font-medium`): Form field labels (`--tone-ink-secondary`), buttons, active tabs, and compound options **with** a description.
- `400` (`font-normal`): All body copy, **single-line Switch / Checkbox / Radio options**, list rows, and table cells.
- **NEVER** use `font-bold` / `font-extrabold` / `font-black` (`700–900`) for body UI bloat.

## Mono vs Tabular, CJK Line-Breaking & Fonts
- Reserve `--tone-font-mono` (`IBM Plex Mono`) strictly for code, CLI commands, paths, hex, versions, `<kbd>`, OTP, and logs.
- Ordinary UI numbers (metrics, percentages, counters, table amounts) **MUST** use `font-sans tone-tabular`.
- Use `--tone-tracking-display` / `--tone-tracking-heading` / `--tone-tracking-body` so `:lang(zh)` stays at `0em` tracking without crowding CJK glyphs.
- **CJK Widow Prevention**: `text-wrap: pretty/balance` mitigates but does not eliminate Chinese orphan characters. Wrap numbers + units (`37 ms`, `38 秒`, `418.6 KB`) and indivisible short Chinese terms (`不会`, `已保存`, `未通过`) in `whitespace-nowrap`; shape short headlines, empty states, and dialog copy by semantic clauses so 1–2 trailing orphan chars or split two-char words never occur; keep multiline Chinese headings at `1.2–1.35` leading.
- Self-host fonts via `/r/tone/fonts.json` (or GitHub `fonts-v1` tarballs) — **NEVER** hotlink `tonenote.chendahuang.com/fonts/*`, and never use serif/Songti UI or `Cal Sans`.
