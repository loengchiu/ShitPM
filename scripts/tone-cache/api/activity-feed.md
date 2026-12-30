# Tone UI Activity Feed (`activity-feed`)

> Standalone ToneActivityFeed component extracted via AST symbol closure from Tone UI's patterns kit (minimal…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/activity-feed.json`
- **Import**: `import { ToneActivityFeed } from "@/components/tone/activity-feed"`
- **Layer**: L3 · **Category**: `blocks` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`avatar`](/r/tone/api/avatar.md), [`badge`](/r/tone/api/badge.md), [`copy-button`](/r/tone/api/copy-button.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`input`](/r/tone/api/input.md), [`presence`](/r/tone/api/presence.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneActivityFeed` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `items*` | `ReadonlyArray<ToneActivityFeedItem>` | — |
| `searchable` | `boolean` | `false` |
| `emptyLabel` | `string` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneActivityFeed } from "@/components/tone/activity-feed";

<ToneActivityFeed items={[]} />
```

## Guardrails
- Preserve 90/9/1 Pure Architectural Neutral ground, `400/500/600` weight charter, and zero border-in-border nesting when customizing.
- Strip all placeholder filler copy and verify Light + Dark parity via `/packs/tone/tone-inspector.js`.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/activity-feed.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/patterns.tsx
- **Next**: `tone.mjs add activity-feed` (internals: `tone.mjs doc activity-feed --internals`)
