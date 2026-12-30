# Tone UI Notification Center (`notification-center`)

> Standalone ToneNotificationCenter component extracted via AST symbol closure from Tone UI's patterns kit (minimal…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/notification-center.json`
- **Import**: `import { ToneNotificationCenter } from "@/components/tone/notification-center"`
- **Layer**: L3 · **Category**: `blocks` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`avatar`](/r/tone/api/avatar.md), [`badge`](/r/tone/api/badge.md), [`button`](/r/tone/api/button.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`popover`](/r/tone/api/popover.md), [`runtime`](/r/tone/api/runtime.md), [`segmented-control`](/r/tone/api/segmented-control.md), [`sheet`](/r/tone/api/sheet.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneNotificationCenter` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `items*` | `ReadonlyArray<ToneNotificationItem>` | — |
| `onMarkRead` | `(id: string) => void` | — |
| `onMarkAllRead` | `() => void` | — |
| `onSelectItem` | `(item: ToneNotificationItem) => void` | — |
| `quietHours` | `boolean` | `false` |
| `onQuietHoursChange` | `(enabled: boolean) => void` | — |
| `align` | `"start" \| "center" \| "end"` | `"end"` |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneNotificationCenter } from "@/components/tone/notification-center";

<ToneNotificationCenter items={[]} />
```

## Guardrails
- Preserve 90/9/1 Pure Architectural Neutral ground, `400/500/600` weight charter, and zero border-in-border nesting when customizing.
- Strip all placeholder filler copy and verify Light + Dark parity via `/packs/tone/tone-inspector.js`.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/notification-center.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/patterns.tsx
- **Next**: `tone.mjs add notification-center` (internals: `tone.mjs doc notification-center --internals`)
