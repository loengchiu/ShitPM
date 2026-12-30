# Tone UI Navigation Menu (`navigation-menu`)

> Rich desktop navigation menu (ToneNavigationMenu / NavigationMenu) backed by Base UI with pure CSS refined glass…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/navigation-menu.json`
- **Import**: `import { ToneNavigationMenu } from "@/components/ui/navigation-menu"`
- **Layer**: L1 · **Category**: `navigation` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`, `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`motion`](/r/tone/api/motion.md), [`portal`](/r/tone/api/portal.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneNavigationMenu` (component · alias: `NavigationMenu`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `items*` | `ReadonlyArray<ToneNavigationMenuItem>` | — |
| `side` | `"top" \| "bottom" \| "left" \| "right"` | `"bottom"` |
| `align` | `"start" \| "center" \| "end"` | `"start"` |
| `sideOffset` | `number` | `8` |
| `ariaLabel` | `string` | — |
| `aria-label` | `string` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneNavigationMenu } from "@/components/ui/navigation-menu";

<ToneNavigationMenu items={[]} />
```

## Guardrails
- Use `--tone-ink-secondary` for inactive navigation labels, `.tone-no-scrollbar` on tab/sidebar rails, and `.tone-focus` on triggers.
- Keep route transitions spatial (`sibling` 0px, `forward`/`back` 14px, `none` 0ms) without fading persistent chrome.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/navigation-menu.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/navigation-menu.tsx
- **Next**: `tone.mjs add navigation-menu` (internals: `tone.mjs doc navigation-menu --internals`)
