# Tone UI Permission Matrix (`permission-matrix`)

> Standalone TonePermissionMatrix component extracted via AST symbol closure from Tone UI's patterns kit (minimal…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/permission-matrix.json`
- **Import**: `import { TonePermissionMatrix } from "@/components/tone/permission-matrix"`
- **Layer**: L3 · **Category**: `blocks` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`button`](/r/tone/api/button.md), [`checkbox`](/r/tone/api/checkbox.md), [`floating-bar`](/r/tone/api/floating-bar.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `TonePermissionMatrix` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `roles*` | `ReadonlyArray<TonePermissionRole>` | — |
| `resources*` | `ReadonlyArray<TonePermissionResource>` | — |
| `value*` | `TonePermissionMap` | — |
| `inherited` | `TonePermissionMap` | — |
| `onChange` | `(next: TonePermissionMap) => void` | — |
| `onSave` | `(next: TonePermissionMap) => void` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { TonePermissionMatrix } from "@/components/tone/permission-matrix";

<TonePermissionMatrix roles={[]} resources={[]} value={value} />
```

## Guardrails
- Preserve 90/9/1 Pure Architectural Neutral ground, `400/500/600` weight charter, and zero border-in-border nesting when customizing.
- Strip all placeholder filler copy and verify Light + Dark parity via `/packs/tone/tone-inspector.js`.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/permission-matrix.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/patterns.tsx
- **Next**: `tone.mjs add permission-matrix` (internals: `tone.mjs doc permission-matrix --internals`)
