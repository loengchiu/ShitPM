# Tone UI Card (`card`)

> Pure Architectural Neutral opaque card (ToneCard / Card) locked to default and subtle surfaces with canonical…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/card.json`
- **Import**: `import { ToneCard } from "@/components/ui/card"`
- **Layer**: L1 · **Category**: `layout` · **Hash**: `9fe8c8befb601248`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneCard` (component · alias: `Card`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `variant` | `"default" \| "subtle"` | `"default"` |
| `radius` | `"md" \| "lg"` | `"lg"` |
| `density` | `"compact" \| "default" \| "spacious"` | — |
| `interactive` | `boolean` | `false` |

### `ToneCardHeader` (component · alias: `CardHeader`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `className` | `string` | `""` |
| `style` | `React.CSSProperties` | — |
| `children` | `React.ReactNode` | — |

**Also exports**: `ToneCardDescription` (className, style, children) · `ToneCardAction` (className, style, children) · `ToneCardContent` (className, style, children) · `ToneCardTitle` (as) · `ToneCardFooter` (bordered)

## Minimal Usage

```tsx
import { ToneCard, ToneCardHeader, ToneCardTitle, ToneCardContent } from "@/components/ui/card";

<ToneCard>
  <ToneCardHeader><ToneCardTitle>Billing</ToneCardTitle></ToneCardHeader>
  <ToneCardContent>Current plan: Pro</ToneCardContent>
</ToneCard>
```

## Guardrails
- Keep layout cards opaque neutral (`.tone-card`, `default` or `subtle` only); never put glass blur on layout cards.
- Never nest bordered cards inside bordered cards; use whitespace or recessed `--tone-bg-subtle`.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/card.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/card.tsx
- **Next**: `tone.mjs add card` (internals: `tone.mjs doc card --internals`)
