# Tone UI Badge (`badge`)

> Chromeless 1.5px iconic stroke status indicator and architectural neutral metadata chip (ToneBadge / Badge) across 7…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/badge.json`
- **Import**: `import { ToneBadge } from "@/components/ui/badge"`
- **Layer**: L1 · **Category**: `feedback` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneBadge` (component · alias: `Badge`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `tone` | `"neutral" \| "accent" \| "info" \| "success" \| "warning" \| "destructive" \| "ai"` | `"neutral"` |
| `shape` | `"rounded" \| "pill"` | `"rounded"` |
| `size` | `"sm" \| "md"` | `"sm"` |
| `count` | `number` | — |
| `max` | `number` | `99` |
| `removable` | `boolean` | `false` |
| `onRemove` | `() => void` | — |
| `removeLabel` | `string` | — |
| `locale` | `ToneLocale` | — |
| `icon` | `React.ReactNode \| null` | — |

## Minimal Usage

```tsx
import { ToneBadge } from "@/components/ui/badge";

<ToneBadge tone="success">Active</ToneBadge>
```

## Guardrails
- Use exception-only semantic tone with 1.5px optical icons — zero pastel status boxes, dots, or pulsing indicators.
- Keep copy direct and factual with one clear recovery action on empty/error states and no `<p className="text-xs">` captions.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/badge.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/badge.tsx
- **Next**: `tone.mjs add badge` (internals: `tone.mjs doc badge --internals`)
