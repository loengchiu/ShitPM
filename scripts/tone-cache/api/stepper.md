# Tone UI Stepper (`stepper`)

> Multi-step workflow progress indicator (ToneStepper / Stepper) supporting horizontal and vertical layouts

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/stepper.json`
- **Import**: `import { ToneStepper } from "@/components/ui/stepper"`
- **Layer**: L1 · **Category**: `navigation` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`motion`](/r/tone/api/motion.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneStepper` (component · alias: `Stepper`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `steps*` | `ReadonlyArray<ToneStepperStep>` | — |
| `currentIndex*` | `number` | — |
| `orientation` | `"horizontal" \| "vertical"` | `"horizontal"` |
| `onStepClick` | `(index: number) => void` | — |
| `ariaLabel` | `string` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneStepper } from "@/components/ui/stepper";

<ToneStepper steps={[]} currentIndex={0} />
```

## Guardrails
- Use `--tone-ink-secondary` for inactive navigation labels, `.tone-no-scrollbar` on tab/sidebar rails, and `.tone-focus` on triggers.
- Keep route transitions spatial (`sibling` 0px, `forward`/`back` 14px, `none` 0ms) without fading persistent chrome.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/stepper.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/stepper.tsx
- **Next**: `tone.mjs add stepper` (internals: `tone.mjs doc stepper --internals`)
