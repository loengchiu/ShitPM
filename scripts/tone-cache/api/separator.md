# Tone UI Separator (`separator`)

> Hairline horizontal and vertical divider primitive (ToneSeparator / Separator)

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/separator.json`
- **Import**: `import { ToneSeparator } from "@/components/ui/separator"`
- **Layer**: L1 · **Category**: `layout` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneSeparator` (component · alias: `Separator`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `orientation` | `"horizontal" \| "vertical"` | `"horizontal"` |
| `variant` | `"solid" \| "dashed"` | `"solid"` |
| `label` | `React.ReactNode` | — |
| `decorative` | `boolean` | `false` |

## Minimal Usage

```tsx
import { ToneSeparator } from "@/components/ui/separator";

<ToneSeparator />
```

## Guardrails
- Consume semantic `--tone-*` tokens exclusively — zero hardcoded `#hex`/`rgb()` or Tailwind default color palettes.
- Preserve double-ring `:focus-visible`, zero `transition-all`, and `prefers-reduced-motion` parity.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/separator.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/separator.tsx
- **Next**: `tone.mjs add separator` (internals: `tone.mjs doc separator --internals`)
