# Tone UI Toaster (`toaster`)

> Promise-aware toast notification engine (ToneToaster / Toaster, toneToast, useToneToast) with pure CSS refined…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/toaster.json`
- **Import**: `import { ToneToaster } from "@/components/ui/toaster"`
- **Layer**: L1 · **Category**: `feedback` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`, `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`button`](/r/tone/api/button.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`portal`](/r/tone/api/portal.md), [`runtime`](/r/tone/api/runtime.md), [`spinner`](/r/tone/api/spinner.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneToaster` (provider · alias: `Toaster`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `children` | `React.ReactNode` | — |
| `position` | `"bottom-right" \| "bottom-left" \| "bottom-center" \| "top-right" \| "top-left" \| "top-center" \| "inline"` | `"bottom-right"` |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

### `toneToast` (utility)

### `useToneToast` (hook)

## Minimal Usage

```tsx
import { ToneToaster, toneToast } from "@/components/ui/toaster";

<ToneToaster />
// Trigger anywhere:
toneToast.success("Saved");
```

## Guardrails
- Keep overlays on `--tone-z-modal`/`--tone-z-popover` (never `z-[9999]`) and honor `Esc` dismissal + focus return.
- Keep copy direct and factual without filler subtitles or `<p className="text-xs">` micro-captions.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/toaster.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/toaster.tsx
- **Next**: `tone.mjs add toaster` (internals: `tone.mjs doc toaster --internals`)
