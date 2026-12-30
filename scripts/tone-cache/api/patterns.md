# Tone UI SaaS Operations & Workspace Patterns (`patterns`)

> High-density SaaS workflow patterns (ToneSplitPane, ToneDateRangePicker, ToneFilterBar, ToneShortcutProvider…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/patterns.json`
- **Import**: `import { ToneShortcutProvider } from "@/components/tone/patterns"`
- **Layer**: L3 · **Category**: `blocks` · **Hash**: `9fe8c8befb601248`
- **npm**: `@dnd-kit/react`, `date-fns`, `lucide-react`, `motion`, `react-resizable-panels`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`avatar`](/r/tone/api/avatar.md), [`badge`](/r/tone/api/badge.md), [`button`](/r/tone/api/button.md), [`checkbox`](/r/tone/api/checkbox.md), [`copy-button`](/r/tone/api/copy-button.md), [`dialog`](/r/tone/api/dialog.md), [`field`](/r/tone/api/field.md), [`floating-bar`](/r/tone/api/floating-bar.md), [`format`](/r/tone/api/format.md), [`glass`](/r/tone/api/glass.md), [`icons`](/r/tone/api/icons.md), [`input`](/r/tone/api/input.md), [`kbd`](/r/tone/api/kbd.md), [`motion`](/r/tone/api/motion.md), [`popover`](/r/tone/api/popover.md), [`presence`](/r/tone/api/presence.md), [`rolling-number`](/r/tone/api/rolling-number.md), [`runtime`](/r/tone/api/runtime.md), [`segmented-control`](/r/tone/api/segmented-control.md), [`select`](/r/tone/api/select.md), [`sheet`](/r/tone/api/sheet.md), [`status-view`](/r/tone/api/status-view.md), [`switch`](/r/tone/api/switch.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneShortcutProvider` (provider)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `children*` | `React.ReactNode` | — |
| `enableDefaultSheetShortcut` | `boolean` | `true` |

### `useToneShortcut` (hook)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `id*` | `string` | — |
| `keys*` | `string` | — |
| `label*` | `string` | — |
| `group` | `string` | — |
| `enabled` | `boolean` | — |
| `allowInInput` | `boolean` | — |
| `handler*` | `(event: KeyboardEvent) => void` | — |

### `formatToneShortcutTokens` (utility)

**Also exports**: `useToneShortcutRegistry`

## Minimal Usage

```tsx
import { ToneShortcutProvider } from "@/components/tone/patterns";

<ToneShortcutProvider>...</ToneShortcutProvider>
```

## Guardrails
- Preserve 90/9/1 Pure Architectural Neutral ground, `400/500/600` weight charter, and zero border-in-border nesting when customizing.
- Strip all placeholder filler copy and verify Light + Dark parity via `/packs/tone/tone-inspector.js`.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/patterns.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/patterns.tsx
- **Next**: `tone.mjs add patterns` (internals: `tone.mjs doc patterns --internals`)
