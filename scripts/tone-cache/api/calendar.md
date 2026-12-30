# Tone UI Calendar (`calendar`)

> Standalone interactive monthly calendar (ToneCalendar / Calendar) with bilingual labels, min/max guards, and keyboard…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/calendar.json`
- **Import**: `import { ToneCalendar } from "@/components/ui/calendar"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `date-fns`, `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`motion`](/r/tone/api/motion.md), [`runtime`](/r/tone/api/runtime.md), [`transition-panel`](/r/tone/api/transition-panel.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneCalendar` (component · alias: `Calendar`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `mode` | `"single" \| "range"` | `"single"` |
| `value` | `string` | — |
| `defaultValue` | `string` | — |
| `onChange` | `(isoDate: string) => void` | — |
| `rangeValue` | `ToneCalendarRange` | — |
| `defaultRangeValue` | `ToneCalendarRange` | — |
| `onRangeChange` | `(range: ToneCalendarRange) => void` | — |
| `minDate` | `string` | — |
| `maxDate` | `string` | — |
| `isDateDisabled` | `(isoDate: string) => boolean` | — |
| `weekStartsOn` | `0 \| 1` | — |
| `showTodayButton` | `boolean` | `true` |
| `embedded` | `boolean` | `false` |
| `touch` | `boolean` | `false` |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneCalendar } from "@/components/ui/calendar";

<ToneCalendar />
```

## Guardrails
- Guard CJK IME `isComposing` on Enter-to-submit handlers and keep `16px` mobile font floor to prevent iOS zoom.
- Pair form labels on `--tone-ink-secondary` (`font-medium` 500) and validate on blur/submit before live error clearing.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/calendar.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/calendar.tsx
- **Next**: `tone.mjs add calendar` (internals: `tone.mjs doc calendar --internals`)
