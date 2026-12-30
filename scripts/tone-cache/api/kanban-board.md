# Tone UI Kanban Board (`kanban-board`)

> Standalone ToneKanbanBoard component extracted via AST symbol closure from Tone UI's patterns kit (minimal…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/kanban-board.json`
- **Import**: `import { ToneKanbanBoard } from "@/components/tone/kanban-board"`
- **Layer**: L3 · **Category**: `blocks` · **Hash**: `9fe8c8befb601248`
- **npm**: `@dnd-kit/react`, `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`avatar`](/r/tone/api/avatar.md), [`badge`](/r/tone/api/badge.md), [`button`](/r/tone/api/button.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`input`](/r/tone/api/input.md), [`motion`](/r/tone/api/motion.md), [`presence`](/r/tone/api/presence.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneKanbanBoard` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `columns*` | `ReadonlyArray<ToneKanbanColumn>` | — |
| `cards*` | `ReadonlyArray<ToneKanbanCard>` | — |
| `onMoveCard` | `(cardId: string, toColumnId: string) => void` | — |
| `onSelectCard` | `(card: ToneKanbanCard) => void` | — |
| `onAddCard` | `(columnId: string, title: string) => void` | — |
| `selectedCardId` | `string \| null` | — |
| `density` | `"comfortable" \| "compact"` | `"comfortable"` |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneKanbanBoard } from "@/components/tone/kanban-board";

<ToneKanbanBoard columns={[]} cards={[]} />
```

## Guardrails
- Preserve 90/9/1 Pure Architectural Neutral ground, `400/500/600` weight charter, and zero border-in-border nesting when customizing.
- Strip all placeholder filler copy and verify Light + Dark parity via `/packs/tone/tone-inspector.js`.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/kanban-board.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/patterns.tsx
- **Next**: `tone.mjs add kanban-board` (internals: `tone.mjs doc kanban-board --internals`)
