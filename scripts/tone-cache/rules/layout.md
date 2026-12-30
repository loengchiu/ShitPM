# Tone UI Rules — Layout, Geometry, Glass & Above-the-Fold Discipline

> P0 Axioms: `P0-01` Occam's Razor · `P0-02` Separation of Concerns · `P0-03` Essential First, Advanced on Demand · `P0-04` Space Over Chrome & Honest Surfaces · `P0-05` Single Focus. Rules: `TONE-007`, `TONE-018`, `TONE-020`–`TONE-024`. Token values at `https://tonenote.chendahuang.com/r/tone/tokens/elevation.md`.

## Separation of Concerns & Above-the-Fold Task Discipline (`P0-02` · `P0-03` · `P0-05`)
- **Product Workspaces (Tools / Admin / Lists)**: Give each view one clear concern and put the first row of real content directly above the fold (`1440×900`). Compress title, scope, status, and global filters into a compact header bar; **never** burn first-screen space on welcome banners, marketing slogans, or unrelated billing/admin panels. Keep showcase and daily workspace separate; show each metric once; keep **one primary CTA per view** and demote secondary actions.
- **Brand / Persuasion Pages**: Pick the hero skeleton before writing copy (avoid reflexive 50/50 left-text / right-box splits); keep title, real product slice (`input -> artifact`), and single primary CTA interlocked above the fold.

## Space Over Nested Borders (`P0-01` · `P0-04` `MUST NOT` Wireframe Nesting)
- Every container, icon box, badge, and divider must earn its place — delete anything removable without hurting comprehension or action.
- Separate sections with proximity, whitespace, typographic weight, and soft tonal fills (`--tone-bg-subtle` vs `--tone-bg-surface`).
- **NEVER** stack `background -> outer card -> inner card -> icon box + pill` nested bordered chrome. Inside `.tone-app`, nested `.tone-card .tone-card` auto-heals to borderless `--tone-bg-subtle`.

## Silent Defaults & On-Demand Disclosure (`P0-03`)
- Auto-inferred routine defaults (timezone, currency, locale, standard environment prefs) **MUST** apply silently and live in Settings — never take a hint banner or collapsed card row in primary onboarding or main workflows.
- Conditional fields and advanced controls stay neatly folded until triggered (`ToneCollapse`, `ToneSheet`, detail pane, or mode selection).

## Concentric Apple G² Squircle Geometry & Overlay-Only Glass (`P0-04`)
- Rectangular cards (`16px` `--tone-radius-lg`), inputs (`10px` `--tone-radius-md`), and overlays (`22px` `--tone-radius-xl`) inherit `--tone-corner-shape: superellipse(1.75)`; nested radii obey `R_inner = max(2px, R_outer - pad)`; horizontal pills/capsules use `rounded-[var(--tone-radius-pill)]` (`superellipse(1.06)`) while `rounded-full` (`corner-shape: round`) is reserved strictly for 1:1 circles (avatars, dots, thumbs, spinners, square circular buttons).
- Keep layout cards, sidebars, tables, forms, bars (`.tone-glass-bar`), overlays (`.tone-glass-floating`), and switcher pills (`.tone-glass-pill-active`) crisp opaque neutral; reserve `.tone-glass-media` (`<ToneGlass media />`) strictly for small controls over photos, maps, or video.

## Density, Z-Index, Scrollbars & CSS Floor
- At most one `[data-tone-density="compact"|"default"|"spacious"]` per view; use `--tone-z-base..tooltip` (`0..80`, never `z-[9999]`).
- Hide navigation rail scrollbars with `.tone-no-scrollbar`; style content scroll wells with `.tone-scrollbar` or `<ToneScrollArea>`.
- For rapid floor alignment, wrap root in `.tone-app` with `.tone-page`, `.tone-stack`, `.tone-settings-group`, `.tone-metric-grid`.
