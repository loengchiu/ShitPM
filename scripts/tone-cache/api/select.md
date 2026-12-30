# Tone UI Select (`select`)

> Accessible Base UI select control (ToneSelect / Select) pairing the unified opaque recessed trigger…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/select.json`
- **Import**: `import { ToneSelect } from "@/components/ui/select"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`, `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`field`](/r/tone/api/field.md), [`format`](/r/tone/api/format.md), [`portal`](/r/tone/api/portal.md), [`presence`](/r/tone/api/presence.md), [`runtime`](/r/tone/api/runtime.md), [`sheet`](/r/tone/api/sheet.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneSelect` (component · alias: `Select`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `value` | `string` | — |
| `defaultValue` | `string` | `""` |
| `onValueChange` | `(val: string) => void` | — |
| `options*` | `ReadonlyArray<ToneSelectOption>` | — |
| `placeholder` | `string` | — |
| `emptyText` | `string` | — |
| `clearable` | `boolean` | `false` |
| `disabled` | `boolean` | — |
| `size` | `"sm" \| "md" \| "lg"` | `"md"` |
| `ariaLabel` | `string` | — |
| `aria-label` | `string` | — |
| `mobileSheet` | `boolean` | `true` |
| `mobileTitle` | `string` | — |
| `forceMobileSheet` | `boolean` | `false` |
| `id` | `string` | — |
| `name` | `string` | — |
| `required` | `boolean` | — |
| `error` | `string \| boolean \| null` | — |
*+6 more props in L3 doc.*

## Minimal Usage

```tsx
import { ToneSelect } from "@/components/ui/select";

<ToneSelect value={role} onValueChange={setRole} options={[{ value: "admin", label: "Admin" }]} />
```

## Guardrails
- Guard CJK IME `isComposing` on Enter-to-submit handlers and keep `16px` mobile font floor to prevent iOS zoom.
- Pair form labels on `--tone-ink-secondary` (`font-medium` 500) and validate on blur/submit before live error clearing.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/select.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/select.tsx
- **Next**: `tone.mjs add select` (internals: `tone.mjs doc select --internals`)
