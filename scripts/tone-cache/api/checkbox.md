# Tone UI Checkbox (`checkbox`)

> Accessible Base UI checkbox primitive (ToneCheckbox / Checkbox) with spring-drawn checkmark, controlled/uncontrolled…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/checkbox.json`
- **Import**: `import { ToneCheckboxIndicator } from "@/components/ui/checkbox"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`field`](/r/tone/api/field.md), [`format`](/r/tone/api/format.md), [`motion`](/r/tone/api/motion.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneCheckbox` (component · alias: `Checkbox`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `checked` | `boolean \| "indeterminate"` | — |
| `defaultChecked` | `boolean \| "indeterminate"` | `false` |
| `onCheckedChange` | `(checked: boolean) => void` | — |
| `label` | `React.ReactNode` | — |
| `description` | `React.ReactNode` | — |
| `size` | `"sm" \| "md" \| "lg"` | `"md"` |
| `disabled` | `boolean` | — |
| `haptic` | `boolean` | `true` |
| `sound` | `boolean` | `true` |
| `ariaLabel` | `string` | — |
| `aria-label` | `string` | — |
| `id` | `string` | — |
| `name` | `string` | — |
| `value` | `string` | — |
| `required` | `boolean` | — |
| `locale` | `ToneLocale` | — |
| `aria-invalid` | `React.AriaAttributes["aria-invalid"]` | — |
| `aria-describedby` | `string` | — |
*+3 more props in L3 doc.*

### `ToneCheckboxIndicator` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `checked` | `boolean \| "indeterminate"` | `false` |
| `size` | `"sm" \| "md" \| "lg"` | `"md"` |
| `invalid` | `boolean` | `false` |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneCheckbox } from "@/components/ui/checkbox";

<ToneCheckbox checked={agreed} onCheckedChange={setAgreed} label="Require SSO" />
```

## Guardrails
- Single-line option labels stay `font-normal` (`400`); only compound titles with `description` use `500`.
- Preserve `--tone-border-control` (`>= 3:1` WCAG 1.4.11) and double-ring `.tone-focus`.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/checkbox.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/checkbox.tsx
- **Next**: `tone.mjs add checkbox` (internals: `tone.mjs doc checkbox --internals`)
