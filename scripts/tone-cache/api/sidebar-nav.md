# Tone UI Sidebar Nav (`sidebar-nav`)

> Collapsible workspace sidebar navigation (ToneSidebarNav) with grouped sections, spring active indicator, tooltips…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/sidebar-nav.json`
- **Import**: `import { ToneSidebarNav } from "@/components/ui/sidebar-nav"`
- **Layer**: L1 · **Category**: `navigation` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`motion`](/r/tone/api/motion.md), [`popover`](/r/tone/api/popover.md), [`presence`](/r/tone/api/presence.md), [`runtime`](/r/tone/api/runtime.md), [`tooltip`](/r/tone/api/tooltip.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneSidebarNav` (component · alias: `SidebarNav`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `groups*` | `ReadonlyArray<ToneSidebarNavGroup>` | — |
| `activeId*` | `string` | — |
| `onSelect*` | `(id: string) => void` | — |
| `collapsed` | `boolean` | `false` |
| `ariaLabel` | `string` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneSidebarNav } from "@/components/ui/sidebar-nav";

<ToneSidebarNav groups={[]} activeId="..." onSelect={() => {}} />
```

## Guardrails
- Use `--tone-ink-secondary` for inactive navigation labels, `.tone-no-scrollbar` on tab/sidebar rails, and `.tone-focus` on triggers.
- Keep route transitions spatial (`sibling` 0px, `forward`/`back` 14px, `none` 0ms) without fading persistent chrome.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/sidebar-nav.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/sidebar-nav.tsx
- **Next**: `tone.mjs add sidebar-nav` (internals: `tone.mjs doc sidebar-nav --internals`)
