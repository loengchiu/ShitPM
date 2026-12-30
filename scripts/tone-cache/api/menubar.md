# Tone UI Menubar (`menubar`)

> Desktop application menubar (ToneMenubar / Menubar) powered by Base UI with refined glass dropdown menus and shortcuts

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/menubar.json`
- **Import**: `import { ToneMenubar } from "@/components/ui/menubar"`
- **Layer**: L1 · **Category**: `navigation` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`dropdown-menu`](/r/tone/api/dropdown-menu.md), [`format`](/r/tone/api/format.md), [`motion`](/r/tone/api/motion.md), [`portal`](/r/tone/api/portal.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneMenubar` (component · alias: `Menubar`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `menus*` | `ReadonlyArray<ToneMenubarMenu>` | — |
| `disabled` | `boolean` | `false` |
| `loopFocus` | `boolean` | `true` |
| `ariaLabel` | `string` | — |
| `aria-label` | `string` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneMenubar } from "@/components/ui/menubar";

<ToneMenubar menus={[]} />
```

## Guardrails
- Use `--tone-ink-secondary` for inactive navigation labels, `.tone-no-scrollbar` on tab/sidebar rails, and `.tone-focus` on triggers.
- Keep route transitions spatial (`sibling` 0px, `forward`/`back` 14px, `none` 0ms) without fading persistent chrome.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/menubar.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/menubar.tsx
- **Next**: `tone.mjs add menubar` (internals: `tone.mjs doc menubar --internals`)
