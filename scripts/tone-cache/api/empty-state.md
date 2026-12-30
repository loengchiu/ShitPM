# Tone UI Empty State Illustrations (`empty-state`)

> Minimalist pure-SVG empty, search, inbox, error, offline, forbidden, and not-found state illustrations…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/empty-state.json`
- **Import**: `import { ToneEmptyIllustration } from "@/components/tone/empty-state"`
- **Layer**: L1 · **Category**: `feedback` · **Hash**: `9fe8c8befb601248`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneEmptyState` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `className` | `string` | `""` |
| `style` | `React.CSSProperties` | — |
| `children` | `React.ReactNode` | — |
| `ref` | `React.Ref<HTMLDivElement>` | — |
| `icon` | `React.ReactNode` | — |
| `illustration` | `"empty" \| "search" \| "error" \| "inbox" \| "offline" \| "forbidden" \| "not-found" \| "rate-limited"` | `"empty"` |
| `title*` | `React.ReactNode` | — |
| `headingAs` | `"div" \| "h2" \| "h3" \| "h4"` | `"div"` |
| `description` | `React.ReactNode` | — |
| `action` | `React.ReactNode` | — |
| `secondaryAction` | `React.ReactNode` | — |
| `compact` | `boolean` | `false` |

### `ToneEmptyIllustration` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `variant` | `"empty" \| "search" \| "error" \| "inbox" \| "offline" \| "forbidden" \| "not-found" \| "rate-limited"` | `"empty"` |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneEmptyState } from "@/components/tone/empty-state";

<ToneEmptyState title="No items yet" action={<ToneButton>Create item</ToneButton>} />
```

## Guardrails
- Use exception-only semantic tone with 1.5px optical icons — zero pastel status boxes, dots, or pulsing indicators.
- Keep copy direct and factual with one clear recovery action on empty/error states and no `<p className="text-xs">` captions.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/empty-state.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/empty-state.tsx
- **Next**: `tone.mjs add empty-state` (internals: `tone.mjs doc empty-state --internals`)
