# Tone UI Tabs (`tabs`)

> Accessible Base UI tabs (ToneTabs / Tabs) locked to the sole zero-track airy liquid droplet glass active capsule with…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/tabs.json`
- **Import**: `import { ToneTabPanel } from "@/components/ui/tabs"`
- **Layer**: L1 · **Category**: `navigation` · **Hash**: `9fe8c8befb601248`
- **npm**: `@base-ui/react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`motion`](/r/tone/api/motion.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneTabs` (component · alias: `Tabs`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `ref` | `React.Ref<HTMLDivElement>` | — |
| `items*` | `ReadonlyArray<ToneTabItem<T>>` | — |
| `value` | `T` | — |
| `defaultValue` | `T` | — |
| `onChange` | `(val: T) => void` | — |
| `orientation` | `"horizontal" \| "vertical"` | `"horizontal"` |
| `size` | `"sm" \| "md" \| "lg"` | `"sm"` |
| `fullWidth` | `boolean` | `false` |
| `sound` | `boolean` | `true` |
| `ariaLabel` | `string` | — |
| `aria-label` | `string` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |
| `rootClassName` | `string` | `""` |
| `children` | `React.ReactNode` | — |

### `ToneTabPanel` (component · alias: `TabPanel`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `value*` | `string` | — |
| `keepMounted` | `boolean` | `false` |
| `className` | `string` | `""` |
| `children` | `React.ReactNode` | — |

## Minimal Usage

```tsx
import { ToneTabs } from "@/components/ui/tabs";

<ToneTabs items={[{ value: "general", label: "General" }, { value: "members", label: "Members" }]} value={tab} onChange={setTab} />
```

## Guardrails
- Use `--tone-ink-secondary` for inactive navigation labels, `.tone-no-scrollbar` on tab/sidebar rails, and `.tone-focus` on triggers.
- Keep route transitions spatial (`sibling` 0px, `forward`/`back` 14px, `none` 0ms) without fading persistent chrome.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/tabs.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/tabs.tsx
- **Next**: `tone.mjs add tabs` (internals: `tone.mjs doc tabs --internals`)
