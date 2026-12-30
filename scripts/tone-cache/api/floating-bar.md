# Tone UI Floating Bar (`floating-bar`)

> Portal-isolated floating batch action bar (ToneFloatingBar) with pure CSS refined glass surface, rolling selection…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/floating-bar.json`
- **Import**: `import { ToneFloatingBar } from "@/components/ui/floating-bar"`
- **Layer**: L1 · **Category**: `feedback` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`button`](/r/tone/api/button.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`motion`](/r/tone/api/motion.md), [`portal`](/r/tone/api/portal.md), [`rolling-number`](/r/tone/api/rolling-number.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md), [`visual-viewport`](/r/tone/api/visual-viewport.md)

## Exports & Props

### `ToneFloatingBar` (component · alias: `FloatingBar`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `open*` | `boolean` | — |
| `count` | `number` | — |
| `label` | `string` | — |
| `onClear` | `() => void` | — |
| `dismissOnEscape` | `boolean` | `false` |
| `ariaLabel` | `string` | — |
| `children` | `React.ReactNode` | — |
| `position` | `"fixed" \| "inline"` | `"inline"` |
| `bottomOffsetClassName` | `string` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneFloatingBar } from "@/components/ui/floating-bar";

<ToneFloatingBar open={true}>...</ToneFloatingBar>
```

## Guardrails
- Use exception-only semantic tone with 1.5px optical icons — zero pastel status boxes, dots, or pulsing indicators.
- Keep copy direct and factual with one clear recovery action on empty/error states and no `<p className="text-xs">` captions.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/floating-bar.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/floating-bar.tsx
- **Next**: `tone.mjs add floating-bar` (internals: `tone.mjs doc floating-bar --internals`)
