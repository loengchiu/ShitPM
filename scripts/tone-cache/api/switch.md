# Tone UI Switch (`switch`)

> Accessible Base UI toggle switch (ToneSwitch / Switch) with smooth tactile drag + spring velocity thumb switching and…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/switch.json`
- **Import**: `import { ToneSwitch } from "@/components/ui/switch"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`field`](/r/tone/api/field.md), [`format`](/r/tone/api/format.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneSwitch` (component · alias: `Switch`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `checked` | `boolean` | — |
| `defaultChecked` | `boolean` | `false` |
| `onCheckedChange` | `(checked: boolean) => void` | — |
| `label` | `React.ReactNode` | — |
| `description` | `React.ReactNode` | — |
| `tone` | `"primary" \| "accent"` | `"accent"` |
| `size` | `"sm" \| "md" \| "lg"` | `"md"` |
| `labelPosition` | `"end" \| "start"` | `"end"` |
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
*+4 more props in L3 doc.*

## Minimal Usage

```tsx
import { ToneSwitch } from "@/components/ui/switch";

<ToneSwitch checked={enabled} onCheckedChange={setEnabled} label="Email alerts" />
```

## Guardrails
- Single-line option labels stay `font-normal` (`400`); only compound titles with `description` use `500`.
- Preserve `--tone-border-control` (`>= 3:1` WCAG 1.4.11) and double-ring `.tone-focus`.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/switch.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/switch.tsx
- **Next**: `tone.mjs add switch` (internals: `tone.mjs doc switch --internals`)
