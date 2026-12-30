# Tone UI Lightbox & Image Compare (`lightbox`)

> Portal-isolated full-screen media lightbox (ToneLightbox / Lightbox) with refined glass HUD plus Before/After hairline…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/lightbox.json`
- **Import**: `import { ToneLightbox } from "@/components/ui/lightbox"`
- **Layer**: L1 · **Category**: `data` · **Hash**: `9fe8c8befb601248`
- **npm**: `@use-gesture/react`, `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`motion`](/r/tone/api/motion.md), [`portal`](/r/tone/api/portal.md), [`runtime`](/r/tone/api/runtime.md), [`spinner`](/r/tone/api/spinner.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneLightbox` (component · alias: `Lightbox`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `open*` | `boolean` | — |
| `onClose*` | `() => void` | — |
| `items*` | `ReadonlyArray<ToneLightboxItem>` | — |
| `index` | `number` | — |
| `defaultIndex` | `number` | `0` |
| `onIndexChange` | `(index: number) => void` | — |
| `loop` | `boolean` | `true` |
| `showThumbnails` | `boolean` | `true` |
| `allowDownload` | `boolean` | `true` |
| `onDownload` | `(item: ToneLightboxItem, index: number) => void` | — |
| `closeOnBackdropClick` | `boolean` | `true` |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneLightbox } from "@/components/ui/lightbox";

<ToneLightbox open={true} onClose={() => {}} items={[]} />
```

## Guardrails
- Format UI numbers with `font-sans tone-tabular` (`tabular-nums`) and `formatToneNumber` (`−` / `—`), never `font-mono`.
- Dual-encode status/series (color + 1.5px icon/label/pattern, zero status dots) and keep gridlines faint (`--tone-border-subtle`).

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/lightbox.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/lightbox.tsx
- **Next**: `tone.mjs add lightbox` (internals: `tone.mjs doc lightbox --internals`)
