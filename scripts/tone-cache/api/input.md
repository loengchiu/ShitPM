# Tone UI Input (`input`)

> Architectural text input primitive (ToneInput / Input) on the unified opaque recessed trough surface…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/input.json`
- **Import**: `import { ToneInput } from "@/components/ui/input"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`field`](/r/tone/api/field.md), [`format`](/r/tone/api/format.md), [`motion`](/r/tone/api/motion.md), [`presence`](/r/tone/api/presence.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneInput` (component · alias: `Input`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `size` | `"sm" \| "md" \| "lg"` | `"md"` |
| `surface` | `"default" \| "ghost"` | `"default"` |
| `htmlSize` | `number` | — |
| `leadingIcon` | `React.ReactNode` | — |
| `startAdornment` | `React.ReactNode` | — |
| `trailing` | `React.ReactNode` | — |
| `endAdornment` | `React.ReactNode` | — |
| `clearable` | `boolean` | `false` |
| `onClear` | `() => void` | — |
| `togglePassword` | `boolean` | `false` |
| `error` | `string \| boolean \| null` | — |
| `locale` | `ToneLocale` | — |
| `wrapperClassName` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneInput } from "@/components/ui/input";

<ToneInput value={query} onChange={(e) => setQuery(e.target.value)} clearable placeholder="Search" />
```

## Guardrails
- Guard CJK IME `isComposing` on Enter-to-submit handlers and keep `16px` mobile font floor to prevent iOS zoom.
- Pair form labels on `--tone-ink-secondary` (`font-medium` 500) and validate on blur/submit before live error clearing.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/input.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/input.tsx
- **Next**: `tone.mjs add input` (internals: `tone.mjs doc input --internals`)
