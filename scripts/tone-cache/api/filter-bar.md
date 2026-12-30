# Tone UI Filter Bar (`filter-bar`)

> Standalone ToneFilterBar component extracted via AST symbol closure from Tone UI's patterns kit (minimal dependencies…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/filter-bar.json`
- **Import**: `import { ToneFilterBar } from "@/components/tone/filter-bar"`
- **Layer**: L3 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`button`](/r/tone/api/button.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`input`](/r/tone/api/input.md), [`motion`](/r/tone/api/motion.md), [`popover`](/r/tone/api/popover.md), [`runtime`](/r/tone/api/runtime.md), [`segmented-control`](/r/tone/api/segmented-control.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneFilterBar` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `fields*` | `ReadonlyArray<ToneFilterFieldDef>` | — |
| `rules` | `ReadonlyArray<ToneFilterRule>` | — |
| `defaultRules` | `ReadonlyArray<ToneFilterRule>` | `[]` |
| `onChange` | `(rules: ToneFilterRule[]) => void` | — |
| `logic` | `"and" \| "or"` | — |
| `onLogicChange` | `(logic: "and" \| "or") => void` | — |
| `savedViews` | `ReadonlyArray<ToneSavedView>` | — |
| `activeViewId` | `string \| null` | — |
| `onSelectView` | `(view: ToneSavedView \| null) => void` | — |
| `allowSaveView` | `boolean` | `false` |
| `onCreateView` | `(label: string, rules: ToneFilterRule[]) => void` | — |
| `onDeleteView` | `(viewId: string) => void` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneFilterBar } from "@/components/tone/filter-bar";

<ToneFilterBar fields={[]} />
```

## Guardrails
- Guard CJK IME `isComposing` on Enter-to-submit handlers and keep `16px` mobile font floor to prevent iOS zoom.
- Pair form labels on `--tone-ink-secondary` (`font-medium` 500) and validate on blur/submit before live error clearing.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/filter-bar.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/patterns.tsx
- **Next**: `tone.mjs add filter-bar` (internals: `tone.mjs doc filter-bar --internals`)
