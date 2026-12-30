# Tone UI Date Picker (`date-picker`)

> Calendar popover date picker (ToneDatePicker / DatePicker) with month slide transitions and mobile sheet fallback

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/date-picker.json`
- **Import**: `import { ToneDatePicker } from "@/components/ui/date-picker"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`calendar`](/r/tone/api/calendar.md), [`field`](/r/tone/api/field.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`motion`](/r/tone/api/motion.md), [`popover`](/r/tone/api/popover.md), [`presence`](/r/tone/api/presence.md), [`runtime`](/r/tone/api/runtime.md), [`sheet`](/r/tone/api/sheet.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneDatePicker` (component · alias: `DatePicker`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `mode` | `"single" \| "range"` | `"single"` |
| `value` | `string` | — |
| `defaultValue` | `string` | `""` |
| `onChange` | `(isoDate: string) => void` | — |
| `rangeValue` | `ToneCalendarRange` | — |
| `defaultRangeValue` | `ToneCalendarRange` | — |
| `onRangeChange` | `(range: ToneCalendarRange) => void` | — |
| `formatDisplay` | `(isoDate: string) => string` | — |
| `placeholder` | `string` | — |
| `size` | `"sm" \| "md" \| "lg"` | `"md"` |
| `clearable` | `boolean` | `false` |
| `minDate` | `string` | — |
| `maxDate` | `string` | — |
| `isDateDisabled` | `(isoDate: string) => boolean` | — |
| `weekStartsOn` | `0 \| 1` | — |
| `locale` | `ToneLocale` | — |
| `mobileSheet` | `boolean` | `true` |
| `mobileTitle` | `string` | — |
*+13 more props in L3 doc.*

## Minimal Usage

```tsx
import { ToneDatePicker } from "@/components/ui/date-picker";

<ToneDatePicker />
```

## Guardrails
- Guard CJK IME `isComposing` on Enter-to-submit handlers and keep `16px` mobile font floor to prevent iOS zoom.
- Pair form labels on `--tone-ink-secondary` (`font-medium` 500) and validate on blur/submit before live error clearing.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/date-picker.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/date-picker.tsx
- **Next**: `tone.mjs add date-picker` (internals: `tone.mjs doc date-picker --internals`)
