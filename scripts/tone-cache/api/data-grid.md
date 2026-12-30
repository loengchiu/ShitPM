# Tone UI Virtualized Data Grid (`data-grid`)

> 2,000+ row virtualized data grid powered by @tanstack/react-table v9 and @tanstack/react-virtual with row selection…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/data-grid.json`
- **Import**: `@/components/tone/data-grid`
- **Layer**: L3 · **Category**: `data` · **Hash**: `9fe8c8befb601248`
- **npm**: `@tanstack/react-table`, `@tanstack/react-virtual`, `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`badge`](/r/tone/api/badge.md), [`button`](/r/tone/api/button.md), [`checkbox`](/r/tone/api/checkbox.md), [`empty-state`](/r/tone/api/empty-state.md), [`floating-bar`](/r/tone/api/floating-bar.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`input`](/r/tone/api/input.md), [`motion`](/r/tone/api/motion.md), [`popover`](/r/tone/api/popover.md), [`presence`](/r/tone/api/presence.md), [`runtime`](/r/tone/api/runtime.md), [`skeleton`](/r/tone/api/skeleton.md), [`utils`](/r/tone/api/utils.md)
## Minimal Usage

```tsx
// Installed via /r/tone/data-grid.json (see L3 doc for full exports)
```

## Guardrails
- Format UI numbers with `font-sans tone-tabular` (`tabular-nums`) and `formatToneNumber` (`−` / `—`), never `font-mono`.
- Dual-encode status/series (color + 1.5px icon/label/pattern, zero status dots) and keep gridlines faint (`--tone-border-subtle`).

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/data-grid.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/data-grid.tsx
- **Next**: `tone.mjs add data-grid` (internals: `tone.mjs doc data-grid --internals`)
