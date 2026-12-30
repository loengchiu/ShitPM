# Tone UI App Shell (`app-shell`)

> Standalone ToneAppShell component extracted via AST symbol closure from Tone UI's shells kit (minimal dependencies…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/app-shell.json`
- **Import**: `import { ToneAppShell } from "@/components/tone/app-shell"`
- **Layer**: L2 · **Category**: `layout` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`glass`](/r/tone/api/glass.md), [`icons`](/r/tone/api/icons.md), [`mobile`](/r/tone/api/mobile.md), [`runtime`](/r/tone/api/runtime.md), [`sheet`](/r/tone/api/sheet.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneAppShell` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `sidebar` | `React.ReactNode` | — |
| `sidebarHeader` | `React.ReactNode` | — |
| `sidebarFooter` | `React.ReactNode` | — |
| `sidebarWidth` | `number` | `240` |
| `sidebarCollapsed` | `boolean` | `false` |
| `mobileSidebarDrawer` | `boolean` | `true` |
| `mobileSidebarOpen` | `boolean` | — |
| `onMobileSidebarOpenChange` | `(open: boolean) => void` | — |
| `mobileSidebarTitle` | `string` | — |
| `inspector` | `React.ReactNode` | — |
| `inspectorTitle` | `string` | — |
| `inspectorWidth` | `number` | `300` |
| `inspectorOpen` | `boolean` | — |
| `onInspectorClose` | `() => void` | — |
| `header` | `React.ReactNode` | — |
| `mobileTitle` | `React.ReactNode` | — |
| `mobileSubtitle` | `React.ReactNode` | — |
| `mobileHeaderLeft` | `React.ReactNode` | — |
*+14 more props in L3 doc.*

## Minimal Usage

```tsx
import { ToneAppShell } from "@/components/tone/app-shell";

<ToneAppShell sidebar={<ToneSidebarNav groups={groups} activeId={id} onSelect={setId} />}>{children}</ToneAppShell>
```

## Guardrails
- Consume semantic `--tone-*` tokens exclusively — zero hardcoded `#hex`/`rgb()` or Tailwind default color palettes.
- Preserve double-ring `:focus-visible`, zero `transition-all`, and `prefers-reduced-motion` parity.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/app-shell.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/shells.tsx
- **Next**: `tone.mjs add app-shell` (internals: `tone.mjs doc app-shell --internals`)
