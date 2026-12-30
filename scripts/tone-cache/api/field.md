# Tone UI Field (`field`)

> Accessible form field primitive family (ToneField / Field, ToneFieldLabel, ToneFieldDescription, ToneFieldError)…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/field.json`
- **Import**: `import { ToneFieldInlineError } from "@/components/ui/field"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`, `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`presence`](/r/tone/api/presence.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneField` (component · alias: `Field`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `name` | `string` | — |
| `htmlFor` | `string` | — |
| `controlId` | `string` | — |
| `label` | `React.ReactNode` | — |
| `hint` | `React.ReactNode` | — |
| `description` | `React.ReactNode` | — |
| `error` | `React.ReactNode` | — |
| `required` | `boolean` | `false` |
| `optionalLabel` | `string` | — |
| `disabled` | `boolean` | `false` |
| `invalid` | `boolean` | — |
| `orientation` | `"vertical" \| "horizontal"` | `"vertical"` |
*+1 more props in L3 doc.*

### `ToneFieldInlineError` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `id` | `string` | — |
| `open*` | `boolean` | — |
| `message` | `React.ReactNode \| null` | — |
| `className` | `string` | `""` |

**Also exports**: `ToneFieldDescription` (className, style, children) · `ToneFieldLabel` (required, optionalLabel) · `ToneFieldError` (message, forceShow) · `ToneFormErrorsContext` · `ToneFieldContext` · `useToneFieldContext` · `resolveToneFormError` · `useToneFormError`

## Minimal Usage

```tsx
import { ToneField } from "@/components/ui/field";

<ToneField label="Project name" required error={error}><ToneInput /></ToneField>
```

## Guardrails
- Guard CJK IME `isComposing` on Enter-to-submit handlers and keep `16px` mobile font floor to prevent iOS zoom.
- Pair form labels on `--tone-ink-secondary` (`font-medium` 500) and validate on blur/submit before live error clearing.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/field.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/field.tsx
- **Next**: `tone.mjs add field` (internals: `tone.mjs doc field --internals`)
