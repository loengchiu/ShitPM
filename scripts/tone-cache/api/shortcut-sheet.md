# Tone UI Shortcut Sheet (`shortcut-sheet`)

> Standalone ToneShortcutSheet component extracted via AST symbol closure from Tone UI's patterns kit (minimal…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/shortcut-sheet.json`
- **Import**: `import { ToneShortcutSheet } from "@/components/tone/shortcut-sheet"`
- **Layer**: L3 · **Category**: `navigation` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`dialog`](/r/tone/api/dialog.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`input`](/r/tone/api/input.md), [`kbd`](/r/tone/api/kbd.md), [`runtime`](/r/tone/api/runtime.md)

## Exports & Props

### `ToneShortcutSheet` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `open` | `boolean` | — |
| `onClose` | `() => void` | — |
| `extraShortcuts` | `ReadonlyArray<{ id: string; keys: string; label: string…` | `[]` |
| `locale` | `ToneLocale` | — |

## Minimal Usage

```tsx
import { ToneShortcutSheet } from "@/components/tone/shortcut-sheet";

<ToneShortcutSheet />
```

## Guardrails
- Use `--tone-ink-secondary` for inactive navigation labels, `.tone-no-scrollbar` on tab/sidebar rails, and `.tone-focus` on triggers.
- Keep route transitions spatial (`sibling` 0px, `forward`/`back` 14px, `none` 0ms) without fading persistent chrome.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/shortcut-sheet.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/patterns.tsx
- **Next**: `tone.mjs add shortcut-sheet` (internals: `tone.mjs doc shortcut-sheet --internals`)
