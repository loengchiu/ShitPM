# Tone UI Page Header (`page-header`)

> Standalone TonePageHeader component extracted via AST symbol closure from Tone UI's shells kit (minimal dependencies…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/page-header.json`
- **Import**: `import { TonePageHeader } from "@/components/tone/page-header"`
- **Layer**: L2 · **Category**: `layout` · **Hash**: `9fe8c8befb601248`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `TonePageHeader` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `breadcrumb` | `React.ReactNode` | — |
| `title*` | `React.ReactNode` | — |
| `headingAs` | `"h1" \| "h2" \| "h3"` | `"h1"` |
| `status` | `React.ReactNode` | — |
| `meta` | `React.ReactNode` | — |
| `actions` | `React.ReactNode` | — |
| `bordered` | `boolean` | `true` |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { TonePageHeader } from "@/components/tone/page-header";

<TonePageHeader title="Workspace" actions={<ToneButton>New project</ToneButton>} />
```

## Guardrails
- Consume semantic `--tone-*` tokens exclusively — zero hardcoded `#hex`/`rgb()` or Tailwind default color palettes.
- Preserve double-ring `:focus-visible`, zero `transition-all`, and `prefers-reduced-motion` parity.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/page-header.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/shells.tsx
- **Next**: `tone.mjs add page-header` (internals: `tone.mjs doc page-header --internals`)
