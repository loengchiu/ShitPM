# Tone UI Master Detail (`master-detail`)

> Standalone ToneMasterDetail component extracted via AST symbol closure from Tone UI's patterns kit (minimal…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/master-detail.json`
- **Import**: `import { ToneMasterDetail } from "@/components/tone/master-detail"`
- **Layer**: L3 · **Category**: `blocks` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`, `react-resizable-panels`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`glass`](/r/tone/api/glass.md), [`icons`](/r/tone/api/icons.md), [`runtime`](/r/tone/api/runtime.md), [`sheet`](/r/tone/api/sheet.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneMasterDetail` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `master*` | `React.ReactNode` | — |
| `detail*` | `React.ReactNode` | — |
| `inspector` | `React.ReactNode` | — |
| `itemIds` | `ReadonlyArray<string>` | `[]` |
| `selectedId` | `string \| null` | — |
| `onSelectId` | `(id: string \| null) => void` | — |
| `mobileDetailTitle` | `string` | — |
| `emptyDetail` | `React.ReactNode` | — |
| `defaultRatio` | `number` | `0.36` |
| `storageKey` | `string` | — |
| `enableKeyboardNav` | `boolean` | `true` |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneMasterDetail } from "@/components/tone/master-detail";

<ToneMasterDetail master={master} detail={detail} />
```

## Guardrails
- Preserve 90/9/1 Pure Architectural Neutral ground, `400/500/600` weight charter, and zero border-in-border nesting when customizing.
- Strip all placeholder filler copy and verify Light + Dark parity via `/packs/tone/tone-inspector.js`.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/master-detail.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/patterns.tsx
- **Next**: `tone.mjs add master-detail` (internals: `tone.mjs doc master-detail --internals`)
