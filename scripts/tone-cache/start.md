# Tone UI (v1.3) — L0 Start Router

> https://tonenote.chendahuang.com · **NEVER** dump `tokens.css`/`DESIGN.md`/`docs/*`/47KB `/r/tone/llms.txt`. Web: `/r/tone/retrieval-map.json`.

## P0 Conflict Precedence (Veto)
1. **P0-01 Occam's Razor**: Cut non-essentials.
2. **P0-02 Separation of Concerns**: 1 concern/screen.
3. **P0-03 Essential First, Advanced on Demand**: Work first; silent defaults.
4. **P0-04 Space Over Chrome & Honest Surfaces**: Space>borders; overlay glass; G² (`superellipse(1.75)` rects, `--tone-radius-pill` `1.06` pills, `rounded-full` 1:1).
5. **P0-05 Single Focus & 90/9/1**: 1 CTA; 90/9/1; no glow.
6. **P0-06 Intuition First**: Icons/form first.
7. **P0-07 Recognition Over Recall & Clear Copy**: No filler/`01 ·`/`Acme`; `<Verb> <Obj>`.
- **P1-08** `⌘K`/`Esc`/`Delete`≠`Remove` · **P1-09** `<=250ms` top-align `tabular-nums` · **P1-10** No `alert`/`confirm`, Undo · **P1-11** AA `>=12px` `.tone-focus` `44px` `16px` IME

## Task Triage
- **Micro-edit**: Edit (+ `api/<slug>.md`); skip critic.
- **New screen**: `tone.mjs plan "<goal>"` (<=6KB) + `tone.mjs scaffold <archetype>` (0-err starter) or `/r/tone/recipes/index.md` + `api/<slug>.md` (<=4) -> `audit --fix --write` -> `/r/tone/guides/review-dispatch.md` (small: `/r/tone/lite.md`).
- **Align**: `/r/tone/guides/align.md` + `/r/tone/guides/workdir.md` + `stacks/<id>.md`.
- **Audit/Team**: `/r/tone/guides/review-dispatch.md` (`--role reviewer`) · `/r/tone/guides/multi-agent.md`.
- **Internals**: `/r/tone/docs/<slug>.md` (`--internals`) + `/packs/tone/DESIGN.md`.

## Endpoints
- **L1/Slices**: `/r/tone/index/intents.md` · `/r/tone/tokens/{core,typography,elevation,motion}.md` · `/packs/tone/{tokens,styles}/index.json` · `stacks/*` · `rules/*` · `guides/genui.md`
- **L2/Gate**: `/r/tone/api/<slug>.md` · `/r/tone/principles.json` · `https://tonenote.chendahuang.com/packs/tone/tone-inspector.js` · `tone.mjs plan|scaffold|tokens --slice|css --slice|api|recipe|audit --fix --align|verify --motion|handoff`
