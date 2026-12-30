# Tone UI KPI Card (`kpi-card`)

> Metric KPI summary card (ToneKpiCard / KpiCard) with rolling tabular numerals, trend delta, and sparkline slot

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/kpi-card.json`
- **Import**: `import { ToneKpiCard } from "@/components/ui/kpi-card"`
- **Layer**: L1 · **Category**: `data` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`card`](/r/tone/api/card.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`motion`](/r/tone/api/motion.md), [`rolling-number`](/r/tone/api/rolling-number.md), [`runtime`](/r/tone/api/runtime.md), [`skeleton`](/r/tone/api/skeleton.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneKpiCard` (component · alias: `KpiCard`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `label*` | `string` | — |
| `value*` | `number \| string` | — |
| `prefix` | `string` | — |
| `suffix` | `string` | — |
| `decimals` | `number` | — |
| `delta` | `string` | — |
| `deltaTone` | `"success" \| "destructive" \| "danger" \| "neutral"` | `"success"` |
| `comparison` | `string` | — |
| `sparkline` | `ReadonlyArray<number>` | — |
| `sparklineAnimate` | `boolean` | `false` |
| `icon` | `React.ReactNode` | — |
| `status` | `React.ReactNode` | — |
| `target` | `ToneKpiCardTarget` | — |
| `secondaryMetric` | `ToneKpiCardSecondaryMetric` | — |
| `footer` | `React.ReactNode` | — |
| `onClick` | `() => void` | — |
| `href` | `string` | — |
| `appearance` | `"default" \| "hero"` | `"default"` |
*+5 more props in L3 doc.*

## Minimal Usage

```tsx
import { ToneKpiCard } from "@/components/ui/kpi-card";

<ToneKpiCard label="Published docs" value="1,482" delta="+1.83%" deltaTone="success" />
```

## Guardrails
- Format UI numbers with `font-sans tone-tabular` (`tabular-nums`) and `formatToneNumber` (`−` / `—`), never `font-mono`.
- Dual-encode status/series (color + 1.5px icon/label/pattern, zero status dots) and keep gridlines faint (`--tone-border-subtle`).

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/kpi-card.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/kpi-card.tsx
- **Next**: `tone.mjs add kpi-card` (internals: `tone.mjs doc kpi-card --internals`)
