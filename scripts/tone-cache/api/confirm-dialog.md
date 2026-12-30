# Tone UI Confirm Dialog (`confirm-dialog`)

> Accessible alertdialog confirmation prompt (ToneConfirmDialog / ConfirmDialog) with destructive variant and loading…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/confirm-dialog.json`
- **Import**: `import { ToneConfirmDialog } from "@/components/ui/confirm-dialog"`
- **Layer**: L1 · **Category**: `feedback` · **Hash**: `9fe8c8befb601248`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`dialog`](/r/tone/api/dialog.md), [`format`](/r/tone/api/format.md), [`runtime`](/r/tone/api/runtime.md)

## Exports & Props

### `ToneConfirmDialog` (component · alias: `ConfirmDialog`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `open*` | `boolean` | — |
| `onClose` | `() => void` | — |
| `onOpenChange` | `(open: boolean) => void` | — |
| `onConfirm*` | `() => void` | — |
| `title*` | `string` | — |
| `message` | `string` | — |
| `confirmLabel` | `string` | — |
| `cancelLabel` | `string` | — |
| `destructive` | `boolean` | `false` |
| `loading` | `boolean` | `false` |
| `size` | `"sm" \| "md"` | `"md"` |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneConfirmDialog } from "@/components/ui/confirm-dialog";

<ToneConfirmDialog open={open} onClose={close} onConfirm={remove} title="Delete project?" confirmLabel="Delete project" destructive />
```

## Guardrails
- Keep overlays on `--tone-z-modal`/`--tone-z-popover` (never `z-[9999]`) and honor `Esc` dismissal + focus return.
- Keep copy direct and factual without filler subtitles or `<p className="text-xs">` micro-captions.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/confirm-dialog.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/confirm-dialog.tsx
- **Next**: `tone.mjs add confirm-dialog` (internals: `tone.mjs doc confirm-dialog --internals`)
