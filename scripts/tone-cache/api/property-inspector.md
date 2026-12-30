# Tone UI Property Inspector (`property-inspector`)

> Standalone TonePropertyInspector component extracted via AST symbol closure from Tone UI's patterns kit (minimal…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/property-inspector.json`
- **Import**: `import { TonePropertyInspector } from "@/components/tone/property-inspector"`
- **Layer**: L3 · **Category**: `blocks` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`button`](/r/tone/api/button.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`input`](/r/tone/api/input.md), [`popover`](/r/tone/api/popover.md), [`presence`](/r/tone/api/presence.md), [`runtime`](/r/tone/api/runtime.md), [`switch`](/r/tone/api/switch.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `TonePropertyInspector` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `title` | `React.ReactNode` | — |
| `subtitle` | `React.ReactNode` | — |
| `headerAction` | `React.ReactNode` | — |
| `sections*` | `ReadonlyArray<TonePropertySection>` | — |
| `onChange` | `(fieldId: string, nextValue: unknown) => void` | — |
| `dirty` | `boolean` | `false` |
| `onSave` | `() => void` | — |
| `onReset` | `() => void` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { TonePropertyInspector } from "@/components/tone/property-inspector";

<TonePropertyInspector sections={[]} />
```

## Guardrails
- Preserve 90/9/1 Pure Architectural Neutral ground, `400/500/600` weight charter, and zero border-in-border nesting when customizing.
- Strip all placeholder filler copy and verify Light + Dark parity via `/packs/tone/tone-inspector.js`.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/property-inspector.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/patterns.tsx
- **Next**: `tone.mjs add property-inspector` (internals: `tone.mjs doc property-inspector --internals`)
