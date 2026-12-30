# Tone UI Inline Edit (`inline-edit`)

> Click-to-edit inline text primitive (ToneInlineEdit / InlineEdit) with clean neutral architectural rest state, IME…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/inline-edit.json`
- **Import**: `import { ToneInlineEdit } from "@/components/ui/inline-edit"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`motion`](/r/tone/api/motion.md), [`portal`](/r/tone/api/portal.md), [`runtime`](/r/tone/api/runtime.md), [`spinner`](/r/tone/api/spinner.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneInlineEdit` (component · alias: `InlineEdit`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `value` | `string` | — |
| `defaultValue` | `string` | `""` |
| `onChange` | `(value: string) => void` | — |
| `onSave` | `(value: string) => void \| Promise<void>` | — |
| `onCancel` | `() => void` | — |
| `onEditingChange` | `(editing: boolean) => void` | — |
| `validate` | `(value: string) => string \| null \| undefined` | — |
| `multiline` | `boolean` | `false` |
| `rows` | `number` | — |
| `submitOnEnter` | `boolean` | `false` |
| `submitOnBlur` | `boolean` | `true` |
| `showControls` | `boolean` | `true` |
| `showEditIcon` | `boolean` | `true` |
| `trim` | `boolean` | `true` |
| `allowEmpty` | `boolean` | `true` |
| `selectAllOnFocus` | `boolean` | `false` |
| `size` | `"sm" \| "md" \| "lg" \| "display"` | `"md"` |
| `placeholder` | `string` | — |
*+12 more props in L3 doc.*

## Minimal Usage

```tsx
import { ToneInlineEdit } from "@/components/ui/inline-edit";

<ToneInlineEdit />
```

## Guardrails
- Guard CJK IME `isComposing` on Enter-to-submit handlers and keep `16px` mobile font floor to prevent iOS zoom.
- Pair form labels on `--tone-ink-secondary` (`font-medium` 500) and validate on blur/submit before live error clearing.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/inline-edit.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/inline-edit.tsx
- **Next**: `tone.mjs add inline-edit` (internals: `tone.mjs doc inline-edit --internals`)
