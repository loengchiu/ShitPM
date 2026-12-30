# Tone UI Textarea (`textarea`)

> Multi-line textarea primitive (ToneTextarea / Textarea) with optional character counter and validation state

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/textarea.json`
- **Import**: `import { ToneTextarea } from "@/components/ui/textarea"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`field`](/r/tone/api/field.md), [`presence`](/r/tone/api/presence.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneTextarea` (component · alias: `Textarea`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `size` | `"sm" \| "md" \| "lg"` | `"md"` |
| `surface` | `"default" \| "ghost"` | `"default"` |
| `showCount` | `boolean` | `false` |
| `autoResize` | `boolean` | `true` |
| `error` | `string \| boolean \| null` | — |

## Minimal Usage

```tsx
import { ToneTextarea } from "@/components/ui/textarea";

<ToneTextarea />
```

## Guardrails
- Guard CJK IME `isComposing` on Enter-to-submit handlers and keep `16px` mobile font floor to prevent iOS zoom.
- Pair form labels on `--tone-ink-secondary` (`font-medium` 500) and validate on blur/submit before live error clearing.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/textarea.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/textarea.tsx
- **Next**: `tone.mjs add textarea` (internals: `tone.mjs doc textarea --internals`)
