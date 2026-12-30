# Tone UI Font Size Control (`font-size-control`)

> Ergonomic base typography step selector (ToneFontSizeControl) supporting 13px–16px root reading scales

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/font-size-control.json`
- **Import**: `import { ToneFontSizeControl } from "@/components/ui/font-size-control"`
- **Layer**: L1 · **Category**: `layout` · **Hash**: `9fe8c8befb601248`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`button`](/r/tone/api/button.md), [`format`](/r/tone/api/format.md), [`runtime`](/r/tone/api/runtime.md), [`segmented-control`](/r/tone/api/segmented-control.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneFontSizeControl` (component · alias: `FontSizeControl`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `size*` | `T` | — |
| `onChange*` | `(size: T) => void` | — |
| `steps` | `ReadonlyArray<T>` | `DEFAULT_STEPS as readonly T[]` |
| `controlSize` | `"sm" \| "md"` | `"sm"` |
| `variant` | `"segmented" \| "stepper"` | `"segmented"` |
| `disabled` | `boolean` | `false` |
| `ariaLabel` | `string` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneFontSizeControl } from "@/components/ui/font-size-control";

<ToneFontSizeControl size={size} onChange={() => {}} />
```

## Guardrails
- Consume semantic `--tone-*` tokens exclusively — zero hardcoded `#hex`/`rgb()` or Tailwind default color palettes.
- Preserve double-ring `:focus-visible`, zero `transition-all`, and `prefers-reduced-motion` parity.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/font-size-control.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/font-size-control.tsx
- **Next**: `tone.mjs add font-size-control` (internals: `tone.mjs doc font-size-control --internals`)
