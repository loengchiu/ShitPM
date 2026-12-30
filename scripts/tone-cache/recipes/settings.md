# Recipe — Workspace Settings (`settings`)

Install: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/page-header.json https://tonenote.chendahuang.com/r/tone/settings-section.json https://tonenote.chendahuang.com/r/tone/field.json https://tonenote.chendahuang.com/r/tone/input.json https://tonenote.chendahuang.com/r/tone/select.json https://tonenote.chendahuang.com/r/tone/switch.json https://tonenote.chendahuang.com/r/tone/button.json https://tonenote.chendahuang.com/r/tone/toaster.json`
APIs: [`page-header`](/r/tone/api/page-header.md) · [`settings-section`](/r/tone/api/settings-section.md) · [`field`](/r/tone/api/field.md) · [`switch`](/r/tone/api/switch.md)

## ❌ Before (AI Slop — Never Ship)
```tsx
<div className="bg-white border border-gray-200 rounded-lg p-6">
  <span className="text-xs uppercase tracking-wider text-gray-400">01 · WORKSPACE</span>
  <h2 className="font-bold text-slate-900">Settings</h2>
  <p className="text-xs text-gray-500">Manage your workspace preferences here.</p>
</div>
```

## ✅ After (Official Tone UI)
```tsx
"use client";
import * as React from "react";
import { ToneButton } from "@/components/ui/button";
import { ToneField } from "@/components/ui/field";
import { ToneInput } from "@/components/ui/input";
import { TonePageHeader } from "@/components/tone/page-header";
import { ToneSelect } from "@/components/ui/select";
import { ToneSettingsSection } from "@/components/tone/settings-section";
import { ToneSwitch } from "@/components/ui/switch";
import { toneToast } from "@/components/ui/toaster";

const COLLECTION_OPTIONS = [
  { value: "handbook", label: "Product Handbook" },
  { value: "release-notes", label: "Release Notes" },
  { value: "api-reference", label: "API Reference" },
];

export function WorkspaceSettingsPage() {
  const [name, setName] = React.useState("ToneNote · Handbook");
  const [collection, setCollection] = React.useState("handbook");
  const [digest, setDigest] = React.useState(true);
  const [saving, setSaving] = React.useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await new Promise((r) => setTimeout(r, 300));
      toneToast.success("Workspace settings saved");
    } catch {
      toneToast.error("Could not save settings. Keep your edits and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="mx-auto max-w-[780px] space-y-6 px-4 py-8">
      <TonePageHeader
        title="Workspace settings"
        actions={
          <ToneButton type="submit" variant="primary" loading={saving}>
            Save changes
          </ToneButton>
        }
      />

      <ToneSettingsSection title="General">
        <div className="grid gap-4 sm:grid-cols-2">
          <ToneField label="Workspace name" required>
            <ToneInput value={name} onChange={(e) => setName(e.target.value)} />
          </ToneField>
          <ToneField label="Default collection">
            <ToneSelect value={collection} onValueChange={setCollection} options={COLLECTION_OPTIONS} />
          </ToneField>
        </div>
      </ToneSettingsSection>

      <ToneSettingsSection title="Digest alerts">
        <ToneSwitch
          checked={digest}
          onCheckedChange={setDigest}
          label="Weekly handbook digest"
        />
      </ToneSettingsSection>
    </form>
  );
}
```
