# Tone UI Dropdown Menu (`dropdown-menu`)

> Accessible Base UI dropdown menu (ToneDropdownMenu / DropdownMenu) with nested submenus, shortcuts, and pure CSS…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/dropdown-menu.json`
- **Import**: `import { ToneDropdownMenu } from "@/components/ui/dropdown-menu"`
- **Layer**: L1 · **Category**: `navigation` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`, `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`button`](/r/tone/api/button.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`kbd`](/r/tone/api/kbd.md), [`portal`](/r/tone/api/portal.md), [`runtime`](/r/tone/api/runtime.md), [`sheet`](/r/tone/api/sheet.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneDropdownMenu` (component · alias: `DropdownMenu`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `trigger*` | `React.ReactNode` | — |
| `items*` | `ReadonlyArray<ToneDropdownMenuItem>` | — |
| `align` | `"start" \| "center" \| "end"` | `"end"` |
| `side` | `"top" \| "bottom" \| "left" \| "right"` | `"bottom"` |
| `sideOffset` | `number` | `6` |
| `alignOffset` | `number` | `0` |
| `modal` | `boolean` | `false` |
| `open` | `boolean` | — |
| `defaultOpen` | `boolean` | `false` |
| `onOpenChange` | `(open: boolean) => void` | — |
| `mobileSheet` | `boolean` | `true` |
| `mobileTitle` | `string` | — |
| `forceMobileSheet` | `boolean` | `false` |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

### `renderToneMobileMenuSheetItems` (utility)

### `renderToneBaseMenuItems` (utility)

## Minimal Usage

```tsx
import { ToneDropdownMenu } from "@/components/ui/dropdown-menu";

<ToneDropdownMenu trigger={<ToneButton variant="secondary">Actions</ToneButton>} items={[{ id: "edit", label: "Edit", onSelect }]} />
```

## Guardrails
- Use `--tone-ink-secondary` for inactive navigation labels, `.tone-no-scrollbar` on tab/sidebar rails, and `.tone-focus` on triggers.
- Keep route transitions spatial (`sibling` 0px, `forward`/`back` 14px, `none` 0ms) without fading persistent chrome.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/dropdown-menu.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/dropdown-menu.tsx
- **Next**: `tone.mjs add dropdown-menu` (internals: `tone.mjs doc dropdown-menu --internals`)
