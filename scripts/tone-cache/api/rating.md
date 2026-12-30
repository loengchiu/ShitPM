# Tone UI Rating (`rating`)

> Monochrome 1.5px geometric rating control (ToneRating / Rating) with half-step precision, radiogroup keyboard…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/rating.json`
- **Import**: `import { ToneRating } from "@/components/ui/rating"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`field`](/r/tone/api/field.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`motion`](/r/tone/api/motion.md), [`presence`](/r/tone/api/presence.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneRating` (component · alias: `Rating`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `value` | `number` | — |
| `defaultValue` | `number` | `0` |
| `onChange` | `(value: number) => void` | — |
| `max` | `number` | `5` |
| `allowHalf` | `boolean` | `false` |
| `clearable` | `boolean` | `false` |
| `shape` | `"star" \| "circle"` | `"star"` |
| `tone` | `"default" \| "accent" \| "warning"` | `"default"` |
| `size` | `"sm" \| "md" \| "lg"` | `"md"` |
| `showValue` | `boolean` | `false` |
| `labels` | `ReadonlyArray<string>` | — |
| `readOnly` | `boolean` | `false` |
| `disabled` | `boolean` | `false` |
| `required` | `boolean` | — |
| `name` | `string` | — |
| `error` | `string \| boolean \| null` | — |
| `locale` | `ToneLocale` | — |

## Minimal Usage

```tsx
import { ToneRating } from "@/components/ui/rating";

<ToneRating />
```

## Guardrails
- Guard CJK IME `isComposing` on Enter-to-submit handlers and keep `16px` mobile font floor to prevent iOS zoom.
- Pair form labels on `--tone-ink-secondary` (`font-medium` 500) and validate on blur/submit before live error clearing.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/rating.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/rating.tsx
- **Next**: `tone.mjs add rating` (internals: `tone.mjs doc rating --internals`)
