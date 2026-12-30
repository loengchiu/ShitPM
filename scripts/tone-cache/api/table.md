# Tone UI Table (`table`)

> Lightweight semantic HTML table family (ToneTable / Table, TableHeader, TableBody, TableFooter, TableRow, TableHead…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/table.json`
- **Import**: `import { ToneTable } from "@/components/ui/table"`
- **Layer**: L1 · **Category**: `data` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`icons`](/r/tone/api/icons.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneTable` (component · alias: `Table`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `wrapperClassName` | `string` | `""` |
| `scrollContainerClassName` | `string` | `""` |
| `bordered` | `boolean` | `true` |
| `density` | `"compact" \| "default" \| "spacious"` | `"default"` |
| `stickyHeader` | `boolean` | `false` |
| `maxHeight` | `number \| string` | — |

### `ToneTableCell` (component · alias: `TableCell`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `colSpan` | `number` | — |
| `rowSpan` | `number` | — |
| `className` | `string` | `""` |
| `style` | `React.CSSProperties` | — |
| `children` | `React.ReactNode` | — |

**Also exports**: `ToneTableHead` (sortable, sortDirection, onSort, align) · `ToneTableHeader` (className, style, children) · `ToneTableBody` (className, style, children) · `ToneTableFooter` (className, style, children) · `ToneTableRow` (className, style, children) · `ToneTableCaption` (className, style, children)

## Minimal Usage

```tsx
import { ToneTable, ToneTableHeader, ToneTableRow, ToneTableHead, ToneTableBody, ToneTableCell } from "@/components/ui/table";

<ToneTable>
  <ToneTableHeader><ToneTableRow><ToneTableHead>Collection</ToneTableHead></ToneTableRow></ToneTableHeader>
  <ToneTableBody><ToneTableRow><ToneTableCell>Handbook v2.4</ToneTableCell></ToneTableRow></ToneTableBody>
</ToneTable>
```

## Guardrails
- Format UI numbers with `font-sans tone-tabular` (`tabular-nums`) and `formatToneNumber` (`−` / `—`), never `font-mono`.
- Dual-encode status/series (color + 1.5px icon/label/pattern, zero status dots) and keep gridlines faint (`--tone-border-subtle`).

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/table.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/table.tsx
- **Next**: `tone.mjs add table` (internals: `tone.mjs doc table --internals`)
