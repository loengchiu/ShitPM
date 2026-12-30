# Tone UI Dialog (`dialog`)

> Sculptural Base UI modal dialog (ToneDialog / Dialog, ToneDialogAction) with pure CSS refined floating glass surface…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/dialog.json`
- **Import**: `import { ToneDialogAction } from "@/components/ui/dialog"`
- **Layer**: L1 · **Category**: `feedback` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`, `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`button`](/r/tone/api/button.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`portal`](/r/tone/api/portal.md), [`runtime`](/r/tone/api/runtime.md), [`sheet`](/r/tone/api/sheet.md), [`utils`](/r/tone/api/utils.md), [`visual-viewport`](/r/tone/api/visual-viewport.md)

## Exports & Props

### `ToneDialog` (component · alias: `Dialog`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `open*` | `boolean` | — |
| `onClose` | `() => void` | — |
| `onOpenChange` | `(open: boolean) => void` | — |
| `title` | `string` | — |
| `description` | `string` | — |
| `children` | `React.ReactNode` | — |
| `footer` | `React.ReactNode` | — |
| `maxWidth` | `"sm" \| "md" \| "lg" \| "xl" \| "2xl" \| "full"` | `"md"` |
| `showCloseButton` | `boolean` | `true` |
| `mobileSheet` | `boolean` | `false` |
| `forceMobileSheet` | `boolean` | `false` |
| `role` | `"dialog" \| "alertdialog"` | `"dialog"` |
*+14 more props in L3 doc.*

### `ToneDialogAction` (component · alias: `DialogAction`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `tone` | `"primary" \| "secondary" \| "ghost" \| "destructive" \| "link" \| "accent"` | — |
| `variant` | `"primary" \| "secondary" \| "ghost" \| "destructive" \| "link" \| "accent"` | — |
| `size` | `"xs" \| "sm" \| "md" \| "lg" \| "icon" \| "icon-xs" \| "icon-sm" \| "icon-lg"` | `"md"` |
| `fullWidth` | `boolean` | — |
| `loading` | `boolean` | — |
| `sound` | `boolean` | — |
| `swapKey` | `string \| number` | — |
| `backdropRef` | `React.RefObject<HTMLElement \| null>` | — |
| `cohesion` | `boolean` | — |
| `render` | `ToneButtonRenderProp` | — |

### `ToneDialogHeader` (component · alias: `DialogHeader`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `className` | `string` | `""` |
| `style` | `React.CSSProperties` | — |
| `children` | `React.ReactNode` | — |

**Also exports**: `ToneDialogBody` (className, style, children) · `ToneDialogFooter` (className, style, children)

## Minimal Usage

```tsx
import { ToneDialog } from "@/components/ui/dialog";

<ToneDialog open={open} onClose={() => setOpen(false)} title="Invite member" footer={<ToneButton>Send</ToneButton>}>
  {form}
</ToneDialog>
```

## Guardrails
- Keep overlays on `--tone-z-modal`/`--tone-z-popover` (never `z-[9999]`) and honor `Esc` dismissal + focus return.
- Keep copy direct and factual without filler subtitles or `<p className="text-xs">` micro-captions.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/dialog.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/dialog.tsx
- **Next**: `tone.mjs add dialog` (internals: `tone.mjs doc dialog --internals`)
