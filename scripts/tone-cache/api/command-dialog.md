# Tone UI Command Dialog (`command-dialog`)

> Keyboard-first ⌘K command palette dialog (ToneCommandDialog / CommandDialog) with pure CSS refined floating glass…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/command-dialog.json`
- **Import**: `import { ToneCommandDialog } from "@/components/ui/command-dialog"`
- **Layer**: L1 · **Category**: `navigation` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`, `@leeoniya/ufuzzy`, `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`button`](/r/tone/api/button.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`kbd`](/r/tone/api/kbd.md), [`portal`](/r/tone/api/portal.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md), [`visual-viewport`](/r/tone/api/visual-viewport.md)

## Exports & Props

### `ToneCommandDialog` (component · alias: `CommandDialog`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `open*` | `boolean` | — |
| `onClose` | `() => void` | — |
| `onOpenChange` | `(open: boolean) => void` | — |
| `items*` | `ToneCommandItem[]` | — |
| `locale` | `ToneLocale` | — |
| `triggerSource` | `"keyboard" \| "pointer"` | `"pointer"` |
| `shortcut` | `boolean` | `false` |
| `placeholder` | `string` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneCommandDialog } from "@/components/ui/command-dialog";

<ToneCommandDialog open={true} items={[]} />
```

## Guardrails
- Use `--tone-ink-secondary` for inactive navigation labels, `.tone-no-scrollbar` on tab/sidebar rails, and `.tone-focus` on triggers.
- Keep route transitions spatial (`sibling` 0px, `forward`/`back` 14px, `none` 0ms) without fading persistent chrome.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/command-dialog.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/command-dialog.tsx
- **Next**: `tone.mjs add command-dialog` (internals: `tone.mjs doc command-dialog --internals`)
