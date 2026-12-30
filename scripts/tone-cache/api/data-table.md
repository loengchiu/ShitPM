# Tone UI Data Table (`data-table`)

> Client-side sortable, filterable, selectable data table (ToneDataTable) with faceted filters, column toggles…

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/data-table.json`
- **Import**: `import { ToneDataTable } from "@/components/ui/data-table"`
- **Layer**: L1 · **Category**: `data` · **Hash**: `9fe8c8befb601248`
- **npm**: `@tanstack/react-table`, `lucide-react`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`button`](/r/tone/api/button.md), [`checkbox`](/r/tone/api/checkbox.md), [`combobox`](/r/tone/api/combobox.md), [`empty-state`](/r/tone/api/empty-state.md), [`floating-bar`](/r/tone/api/floating-bar.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`input`](/r/tone/api/input.md), [`pagination`](/r/tone/api/pagination.md), [`popover`](/r/tone/api/popover.md), [`runtime`](/r/tone/api/runtime.md), [`skeleton`](/r/tone/api/skeleton.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneDataTable` (component)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `data*` | `ReadonlyArray<T>` | — |
| `columns*` | `ReadonlyArray<ToneDataTableColumn<T>>` | — |
| `getRowId*` | `(row: T) => string` | — |
| `searchKeys` | `ReadonlyArray<keyof T>` | — |
| `searchPlaceholder` | `string` | — |
| `facets` | `ReadonlyArray<ToneDataTableFacet<T>>` | `[]` |
| `selectable` | `boolean` | `false` |
| `density` | `"compact" \| "default" \| "spacious"` | `"default"` |
| `pageSize` | `number` | `10` |
| `onRowClick` | `(row: T) => void` | — |
| `bulkActions` | `(selectedIds: string[], clear: () => void) => React.Rea…` | — |
| `emptyTitle` | `string` | — |
| `emptyDescription` | `string` | — |
| `emptyAction` | `React.ReactNode` | — |
| `error` | `boolean \| string \| null` | — |
| `onRetry` | `() => void` | — |
| `locale` | `ToneLocale` | — |
| `mobileView` | `"cards" \| "scroll"` | `"cards"` |
*+14 more props in L3 doc.*

## Minimal Usage

```tsx
import { ToneDataTable } from "@/components/ui/data-table";

<ToneDataTable data={rows} columns={columns} getRowId={(r) => r.id} searchKeys={["site"]} />
```

## Guardrails
- Format UI numbers with `font-sans tone-tabular` (`tabular-nums`) and `formatToneNumber` (`−` / `—`), never `font-mono`.
- Dual-encode status/series (color + 1.5px icon/label/pattern, zero status dots) and keep gridlines faint (`--tone-border-subtle`).

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/data-table.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/data-table.tsx
- **Next**: `tone.mjs add data-table` (internals: `tone.mjs doc data-table --internals`)
