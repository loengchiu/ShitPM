# Tone UI Page Layout Shells (`shells`)

> Responsive desktop/mobile application shells (ToneAppShell with inspector slot and mobile sheet drawer…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/shells.json`
- **Import**: `@/components/tone/shells`
- **Layer**: L2 · **Category**: `layout` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`glass`](/r/tone/api/glass.md), [`icons`](/r/tone/api/icons.md), [`mobile`](/r/tone/api/mobile.md), [`runtime`](/r/tone/api/runtime.md), [`sheet`](/r/tone/api/sheet.md), [`utils`](/r/tone/api/utils.md)
## Minimal Usage

```tsx
// Installed via /r/tone/shells.json (see L3 doc for full exports)
```

## Guardrails
- Consume semantic `--tone-*` tokens exclusively — zero hardcoded `#hex`/`rgb()` or Tailwind default color palettes.
- Preserve double-ring `:focus-visible`, zero `transition-all`, and `prefers-reduced-motion` parity.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/shells.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/shells.tsx
- **Next**: `tone.mjs add shells` (internals: `tone.mjs doc shells --internals`)
