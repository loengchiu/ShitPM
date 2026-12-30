# Tone UI Combobox (`combobox`)

> Searchable single and multi-select combobox (ToneCombobox / Combobox) with pure CSS refined glass popup, IME safety…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/combobox.json`
- **Import**: `import { ToneCombobox } from "@/components/ui/combobox"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`, `@tanstack/react-virtual`, `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`checkbox`](/r/tone/api/checkbox.md), [`field`](/r/tone/api/field.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`kbd`](/r/tone/api/kbd.md), [`motion`](/r/tone/api/motion.md), [`portal`](/r/tone/api/portal.md), [`presence`](/r/tone/api/presence.md), [`runtime`](/r/tone/api/runtime.md), [`sheet`](/r/tone/api/sheet.md), [`spinner`](/r/tone/api/spinner.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneCombobox` (component · alias: `Combobox`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `options*` | `ReadonlyArray<ToneComboboxOption>` | — |
| `value` | `string \| string[]` | — |
| `defaultValue` | `string \| string[]` | — |
| `onChange` | `(value: string \| string[]) => void` | — |
| `multiple` | `boolean` | `false` |
| `clearable` | `boolean` | `false` |
| `placeholder` | `string` | — |
| `searchPlaceholder` | `string` | — |
| `emptyLabel` | `string` | — |
| `loading` | `boolean` | `false` |
| `onSearch` | `(query: string) => void` | — |
| `shouldFilter` | `boolean` | — |
| `creatable` | `boolean` | `false` |
| `onCreate` | `(label: string) => void` | — |
| `maxVisibleTags` | `number` | `3` |
| `matchWidth` | `boolean` | — |
| `size` | `"sm" \| "md" \| "lg"` | `"md"` |
| `mobileSheet` | `boolean` | `true` |
*+14 more props in L3 doc.*

## Minimal Usage

```tsx
import { ToneCombobox } from "@/components/ui/combobox";

<ToneCombobox options={[]} />
```

## Guardrails
- Guard CJK IME `isComposing` on Enter-to-submit handlers and keep `16px` mobile font floor to prevent iOS zoom.
- Pair form labels on `--tone-ink-secondary` (`font-medium` 500) and validate on blur/submit before live error clearing.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/combobox.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/combobox.tsx
- **Next**: `tone.mjs add combobox` (internals: `tone.mjs doc combobox --internals`)
