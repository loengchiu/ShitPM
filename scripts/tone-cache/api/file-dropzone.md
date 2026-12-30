# Tone UI File Dropzone (`file-dropzone`)

> Drag-and-drop file uploader (ToneFileDropzone / FileDropzone) with MIME/size validation and per-file progress bars

- **Install**: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/file-dropzone.json`
- **Import**: `import { ToneFileDropzone } from "@/components/ui/file-dropzone"`
- **Layer**: L1 · **Category**: `forms` · **Hash**: `9fe8c8befb601248`
- **npm**: `lucide-react`, `motion`, `react-dropzone`
- **Tone Deps**: [`base`](/r/tone/api/base.md), [`animated-list`](/r/tone/api/animated-list.md), [`field`](/r/tone/api/field.md), [`format`](/r/tone/api/format.md), [`icons`](/r/tone/api/icons.md), [`motion`](/r/tone/api/motion.md), [`presence`](/r/tone/api/presence.md), [`progress`](/r/tone/api/progress.md), [`runtime`](/r/tone/api/runtime.md), [`utils`](/r/tone/api/utils.md)

## Exports & Props

### `ToneFileDropzone` (component · alias: `FileDropzone`)

| Prop | Type | Default |
| :--- | :--- | :--- |
| `files*` | `ReadonlyArray<ToneUploadFile>` | — |
| `onAddFiles` | `(names: string[]) => void` | — |
| `onFiles` | `(names: string[]) => void` | — |
| `onFilesSelected` | `(files: File[]) => void` | — |
| `onReject` | `(rejected: ToneRejectedFile[]) => void` | — |
| `onRemoveFile*` | `(id: string) => void` | — |
| `onRetryFile` | `(id: string) => void` | — |
| `accept` | `string` | — |
| `maxSizeBytes` | `number` | — |
| `maxFiles` | `number` | — |
| `multiple` | `boolean` | `true` |
| `disabled` | `boolean` | — |
| `error` | `string \| boolean \| null` | — |
| `id` | `string` | — |
| `name` | `string` | — |
| `hint` | `string` | — |
| `locale` | `ToneLocale` | — |
| `className` | `string` | `""` |

## Minimal Usage

```tsx
import { ToneFileDropzone } from "@/components/ui/file-dropzone";

<ToneFileDropzone files={[]} onRemoveFile={() => {}} />
```

## Guardrails
- Guard CJK IME `isComposing` on Enter-to-submit handlers and keep `16px` mobile font floor to prevent iOS zoom.
- Pair form labels on `--tone-ink-secondary` (`font-medium` 500) and validate on blur/submit before live error clearing.

## L3 (Path E Internals Only)
- **Source**: https://tonenote.chendahuang.com/r/tone/docs/file-dropzone.md · **GitHub**: https://github.com/realchendahuang/tonenote/blob/main/registry/systems/brands/tone/modules/ui/file-dropzone.tsx
- **Next**: `tone.mjs add file-dropzone` (internals: `tone.mjs doc file-dropzone --internals`)
