# Tone UI Approval Card (`approval-card`)

> Human-in-the-loop AI tool approval card (ToneApprovalCard) with risk badges, structured parameter review, and…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/approval-card.json`
- **Import**: `import { ToneApprovalCard } from "@/components/ui/approval-card"`
- **Layer**: L1 · **Category**: `ai` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`, `motion`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`badge`](/r/tone/api/badge.md), [`button`](/r/tone/api/button.md), [`card`](/r/tone/api/card.md), [`checkbox`](/r/tone/api/checkbox.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`input`](/r/tone/api/input.md), [`motion`](/r/tone/api/motion.md), [`presence`](/r/tone/api/presence.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneApprovalCard` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `title*` | `string` | — |
| `scope` | `ReadonlyArray<string>` | `[]` |
| `riskLevel` | `"low" \| "medium" \| "high" \| "critical"` | — |
| `parameters` | `ReadonlyArray<ToneApprovalParameter>` | `[]` |
| `onParameterChange` | `(key: string, value: string) => void` | — |
| `status` | `"pending" \| "approved" \| "rejected"` | `"pending"` |
| `onApprove` | `() => void` | — |
| `onApproveAlways` | `() => void` | — |
| `onReject` | `(reason?: string) => void` | — |
| `allowSessionToggle` | `boolean` | `false` |
| `alwaysApproveLabel` | `string` | — |
| `requireRejectReason` | `boolean` | `false` |
| `rejectReasonPlaceholder` | `string` | — |
| `approveLabel` | `string` | — |
| `rejectLabel` | `string` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneApprovalCard } from "@/components/ui/approval-card";

<ToneApprovalCard title="..." />
```

## Guardrails
- Use `--tone-ai` sparingly (no neon gradients), pause auto-scroll on user scroll-up, and guard IME `isComposing`.
- Gate destructive or external tool executions behind structured diff/approval confirmation.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/approval-card.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/approval-card.tsx
- **Next**: `tone.mjs add approval-card` (internals: `tone.mjs doc approval-card --internals`)
