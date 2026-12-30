# Tone UI Unified 1.5px Icons & 24 Animated SVG Icons (`icons`)

> Optical 1.5px icon primitives (ToneIcon, ToneStatusIcon, TONE_ICON_STROKE, TONE_ICON_SIZES, TONE_NATIVE_ICON_MAP…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/icons.json`
- **Import**: `import { ToneStatusIcon } from "@/components/tone/icons"`
- **Layer**: L0 · **Category**: `data` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`motion`](/r/tone/api/motion.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneStatusIcon` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `tone` | `"neutral" \| "accent" \| "info" \| "success" \| "warning" \| "destructive" \| "ai"` | `"neutral"` |
| `size` | `number` | `13` |
| `block` | `boolean` | `false` |
| `className` | `string` | `""` |

### `ToneFileIcon` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `fileName*` | `string` | — |
| `autoAssign` | `boolean` | — |

**Also exports**: `ToneIcon` (icon, size, strokeWidth, weight) · `ToneIconBell` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconTrash` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconSend` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconSearch` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconSettings` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconRefresh` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconCheck` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconCopy` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconSparkles` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconSunMoon` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconLock` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconMenu` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconHeart` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconBookmark` (size, strokeWidth, absoluteStrokeWidth, active) · `ToneIconFolder` (size, strokeWidth, absoluteStrokeWidth, active) · +14 more in L3 doc

## Minimal Usage

```tsx
import { ToneStatusIcon } from "@/components/tone/icons";

<ToneStatusIcon />
```

## Guardrails
- Format UI numbers with `font-sans tone-tabular` (`tabular-nums`) and `formatToneNumber` (`−` / `—`), never `font-mono`.
- Dual-encode status/series (color + 1.5px icon/label/pattern, zero status dots) and keep gridlines faint (`--tone-border-subtle`).

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/icons.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/icons.tsx
- **Next**: `tone.mjs add icons` (internals: `tone.mjs doc icons --internals`)
