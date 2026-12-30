# Tone UI Number Field (`number-field`)

> Accessible numeric stepper input (ToneNumberField / NumberField) backed by Base UI with tabular numerals and…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/number-field.json`
- **Import**: `import { ToneNumberField } from "@/components/ui/number-field"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`, `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`field`](/r/tone/api/field.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`presence`](/r/tone/api/presence.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneNumberField` (component · alias: `NumberField`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `value` | `number \| null` | — |
| `defaultValue` | `number` | — |
| `onValueChange` | `(value: number \| null) => void` | — |
| `min` | `number` | — |
| `max` | `number` | — |
| `step` | `number` | `1` |
| `smallStep` | `number` | — |
| `largeStep` | `number` | — |
| `label` | `string` | — |
| `placeholder` | `string` | — |
| `prefix` | `React.ReactNode` | — |
| `suffix` | `React.ReactNode` | — |
| `format` | `Intl.NumberFormatOptions` | — |
| `size` | `"sm" \| "md" \| "lg"` | `"md"` |
| `layout` | `"split" \| "stacked"` | `"split"` |
| `align` | `"left" \| "center" \| "right"` | — |
| `disabled` | `boolean` | — |
| `readOnly` | `boolean` | `false` |
*+12 more props in L3 doc.*

## Minimal Usage

```tsx
import { ToneNumberField } from "@/components/ui/number-field";

<ToneNumberField />
```

## Guardrails
- Guard CJK IME `isComposing` on Enter-to-submit handlers and keep `16px` mobile font floor to prevent iOS zoom.
- Pair form labels on `--tone-ink-secondary` (`font-medium` 500) and validate on blur/submit before live error clearing.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/number-field.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/number-field.tsx
- **Next**: `tone.mjs add number-field` (internals: `tone.mjs doc number-field --internals`)
