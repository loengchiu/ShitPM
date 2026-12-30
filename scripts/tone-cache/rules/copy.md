# Tone UI Rules — Copy Diet, Adjective Translation & Realistic Data

> P0 Axioms: `P0-01` Occam's Razor · `P0-03` Essential First, Advanced on Demand · `P0-06` Intuition First · `P0-07` Recognition Over Recall & Clear Copy. Rules: `TONE-009`, `TONE-013`. Run a dedicated subtraction pass after building every screen.

## 1. Clear Copy & Occam's Razor (`P0-01` · `P0-03` · `P0-06` · `P0-07` `MUST NOT`)
- **Self-Explanatory Means Zero Subtitle**: When a heading or control is already clear, emit **zero subtitles, zero explanatory sentences, and zero synonymous repetition** (e.g. if the title says "Workspace mode", never add a "Mode" label or *"Choose how you work and give it a name…"*). Keep helper copy strictly for real constraints, risks, or irreversible effects.
- **Delete AI-Slop Chrome**: **NEVER** stack ALL-CAPS wide-tracked eyebrows (`uppercase tracking-wider/widest`, `01 · OVERVIEW`), `<p className="text-xs">`, filler subtitles (*"Manage your workspace preferences here"*, *"在这里管理您的…"*), or informational rows announcing auto-inferred defaults (timezone, currency).
- **Actions & Errors**: Use concrete `<Verb> <Object>` (`Save changes`, `Delete site`, `保存变更`) — never vague `OK`/`Submit`. Errors state **what happened + why + how to fix**. Empty states pair 1 factual line + 1 primary action. Format numbers via `formatToneNumber` (`−`, `—`).

## 2. Ambiguous Adjective Translation (`MUST`)
Never justify a design choice with vague adjectives — translate to observable Tone decisions or delete from rationale:
| Vague Term | Concrete Tone UI Decision |
| :--- | :--- |
| **高级 / Premium** | Pure Architectural Neutral luminance ladder (`--tone-bg` -> `--tone-bg-surface` + `--tone-shadow-card` / Dark `--tone-specular-top`), `400/500/600` weights, `90/9/1` space |
| **简洁 / Clean** | Lock 1 `[data-tone-density]` tier and list the exact panels, eyebrows, badges, or duplicate fields deleted |
| **精致 / Refined** | 2–3 shared vertical anchor lines, concentric Apple G² radii, `1.5px` optical icon alignment, widow-free CJK line breaks |
| **克制 / Restrained** | `90/9/1` budget (`<=1%` accent), zero pastel status boxes/dots, UI motion `<=250ms` |
| **丝滑 / Smooth** | Name exact transition (`sibling 180ms/0px`, `forward 180ms/14px`, `ToneCollapse`, `90ms/230ms` press) — never generic `transition` |
| **科技感 / AI** | De-Purpled Engineering Calm: monochrome architectural neutral + `Cpu`/`Terminal` `1.5px` icons + inspectable traces & `ToneApprovalCard` |

## 3. Realistic Data & Single Coherent Scenario (`P0-07` · `P1-10`)
- **Ban**: round dummies (`1,000`, `+10%`, `$50,000`), clichés (`Acme`, `Lorem`, `张三/李四`, `name@company.com`), uniform `2h ago` timestamps, generic `Learn more`, or self-referential UI-library demos.
- **Prefer**: non-round metrics (`1,482`, `+1.83%`, `37 ms`), mixed timestamps (`Just now`, `Yesterday 16:42`, `Nov 28`), short + long names to stress truncation, and one coherent fictional universe across the page (reference: `ToneNote`, `tonenote.app`).
