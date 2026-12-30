# Tone UI Preset Tile (`preset-tile`)

> Tactile squircle preset tile and keyboard-roving tile grid (TonePresetTile / TonePresetTileGroup) for scenes, modes…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/preset-tile.json`
- **Import**: `import { TonePresetTile } from "@/components/ui/preset-tile"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`motion`](/r/tone/api/motion.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `TonePresetTileGroup` (component · alias: `PresetTileGroup`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `ref` | `React.Ref<HTMLDivElement>` | — |
| `options*` | `ReadonlyArray<TonePresetTileOption<T>>` | — |
| `value*` | `T` | — |
| `onValueChange*` | `(value: T) => void` | — |
| `columns` | `2 \| 3 \| 4` | `4` |
| `tone` | `"neutral" \| "accent" \| "warm"` | `"neutral"` |
| `haptic` | `boolean` | `true` |
| `sound` | `boolean` | `false` |
| `ariaLabel` | `string` | — |
| `aria-label` | `string` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

### `TonePresetTile` (component · alias: `PresetTile`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `icon*` | `React.ReactNode` | — |
| `label*` | `React.ReactNode` | — |
| `meta` | `React.ReactNode` | — |
| `active` | `boolean` | `false` |
| `tone` | `"neutral" \| "accent" \| "warm"` | `"neutral"` |
| `haptic` | `boolean` | `true` |
| `sound` | `boolean` | `false` |

## Minimal Usage

```tsx
import { TonePresetTile } from "@/components/ui/preset-tile";

<TonePresetTile icon={icon} label={label} />
```

## Guardrails
- Guard CJK IME `isComposing` on Enter-to-submit handlers and keep `16px` mobile font floor to prevent iOS zoom.
- Pair form labels on `--tone-ink-secondary` (`font-medium` 500) and validate on blur/submit before live error clearing.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/preset-tile.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/preset-tile.tsx
- **Next**: `tone.mjs add preset-tile` (internals: `tone.mjs doc preset-tile --internals`)
