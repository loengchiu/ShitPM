# Tone UI Button (`button`)

> Tactile Base UI button primitive (ToneButton / Button) locked to 6 semantic variants (primary, secondary, ghost…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/button.json`
- **Import**: `import { ToneButton } from "@/components/ui/button"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`motion`](/r/tone/api/motion.md), [`runtime`](/r/tone/api/runtime.md), [`spinner`](/r/tone/api/spinner.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneButton` (component · alias: `Button`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `variant` | `"primary" \| "secondary" \| "ghost" \| "destructive" \| "link" \| "accent"` | `"primary"` |
| `size` | `"xs" \| "sm" \| "md" \| "lg" \| "icon" \| "icon-xs" \| "icon-sm" \| "icon-lg"` | — |
| `fullWidth` | `boolean` | `false` |
| `loading` | `boolean` | `false` |
| `sound` | `boolean` | `true` |
| `swapKey` | `string \| number` | — |
| `backdropRef` | `React.RefObject<HTMLElement \| null>` | — |
| `cohesion` | `boolean` | — |
| `render` | `ToneButtonRenderProp` | — |

### `ToneButtonGroupContext` (constant)

### `getToneButtonVariantClass` (utility)

## Minimal Usage

```tsx
import { ToneButton } from "@/components/ui/button";

<ToneButton variant="primary" loading={saving}>Save changes</ToneButton>
```

## Guardrails
- Use Base UI `render={<a href="..." />}` for links — never Radix `asChild`.
- Keep `loading` width-locked and pair colored fills with `--tone-ink-on-accent` (never `--tone-ink-on-primary`).

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/button.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/button.tsx
- **Next**: `tone.mjs add button` (internals: `tone.mjs doc button --internals`)
