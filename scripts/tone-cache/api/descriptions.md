# Tone UI Descriptions (`descriptions`)

> Structured key-value metadata grid (ToneDescriptions / Descriptions) with responsive columns and tabular numerals

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/descriptions.json`
- **Import**: `import { ToneDescriptions } from "@/components/ui/descriptions"`
- **Layer**: L1 · **Category**: `data` · **Hash**: `9fe8c8befb601248`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`copy-button`](/r/tone/api/copy-button.md), [`format`](/r/tone/api/format.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneDescriptions` (component · alias: `Descriptions`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `title` | `React.ReactNode` | — |
| `extra` | `React.ReactNode` | — |
| `items*` | `ReadonlyArray<ToneDescriptionItem>` | — |
| `columns` | `1 \| 2 \| 3 \| 4` | `2` |
| `layout` | `"horizontal" \| "vertical"` | `"vertical"` |
| `density` | `"compact" \| "default" \| "spacious"` | `"default"` |
| `bordered` | `boolean` | `true` |
| `emptyFallback` | `React.ReactNode` | `"—"` |
| `locale` | `ToneLocale` | — |

## Minimal Usage

```tsx
import { ToneDescriptions } from "@/components/ui/descriptions";

<ToneDescriptions items={[]} />
```

## Guardrails
- Format UI numbers with `font-sans tone-tabular` (`tabular-nums`) and `formatToneNumber` (`−` / `—`), never `font-mono`.
- Dual-encode status/series (color + 1.5px icon/label/pattern, zero status dots) and keep gridlines faint (`--tone-border-subtle`).

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/descriptions.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/descriptions.tsx
- **Next**: `tone.mjs add descriptions` (internals: `tone.mjs doc descriptions --internals`)
