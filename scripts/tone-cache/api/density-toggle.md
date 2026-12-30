# Tone UI Density Toggle (`density-toggle`)

> Three-tier ergonomic information density selector (ToneDensityToggle) supporting compact, default, and spacious modes

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/density-toggle.json`
- **Import**: `import { ToneDensityToggle } from "@/components/ui/density-toggle"`
- **Layer**: L1 · **Category**: `layout` · **Hash**: `9fe8c8befb601248`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`runtime`](/r/tone/api/runtime.md), [`segmented-control`](/r/tone/api/segmented-control.md)

## Exports & Props

### `ToneDensityToggle` (component · alias: `DensityToggle`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `density*` | `T` | — |
| `onChange*` | `(d: T) => void` | — |
| `showSpacious` | `boolean` | — |
| `size` | `"sm" \| "md"` | `"sm"` |
| `disabled` | `boolean` | `false` |
| `ariaLabel` | `string` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneDensityToggle } from "@/components/ui/density-toggle";

<ToneDensityToggle density={density} onChange={() => {}} />
```

## Guardrails
- Consume semantic `--tone-*` tokens exclusively — zero hardcoded `#hex`/`rgb()` or Tailwind default color palettes.
- Preserve double-ring `:focus-visible`, zero `transition-all`, and `prefers-reduced-motion` parity.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/density-toggle.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/density-toggle.tsx
- **Next**: `tone.mjs add density-toggle` (internals: `tone.mjs doc density-toggle --internals`)
