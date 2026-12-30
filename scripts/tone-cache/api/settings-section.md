# Tone UI Settings Section (`settings-section`)

> Standalone ToneSettingsSection component extracted via AST symbol closure from Tone UI's shells kit (minimal…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/settings-section.json`
- **Import**: `import { ToneSettingsSection } from "@/components/tone/settings-section"`
- **Layer**: L2 · **Category**: `layout` · **Hash**: `9fe8c8befb601248`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneSettingsSection` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `title*` | `React.ReactNode` | — |
| `hint` | `React.ReactNode` | — |
| `status` | `React.ReactNode` | — |
| `footer` | `React.ReactNode` | — |
| `surface` | `boolean` | `true` |
| `bordered` | `boolean` | `false` |
| `className` | `string` | `""` |
| `contentClassName` | `string` | `""` |
| `children*` | `React.ReactNode` | — |

## Minimal Usage

```tsx
import { ToneSettingsSection } from "@/components/tone/settings-section";

<ToneSettingsSection title="General">{fields}</ToneSettingsSection>
```

## Guardrails
- Keep layout cards opaque neutral (`.tone-card`, `default` or `subtle` only); never put glass blur on layout cards.
- Never nest bordered cards inside bordered cards; use whitespace or recessed `--tone-bg-subtle`.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/settings-section.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/shells.tsx
- **Next**: `tone.mjs add settings-section` (internals: `tone.mjs doc settings-section --internals`)
