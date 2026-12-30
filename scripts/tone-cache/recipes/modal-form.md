# Recipe — Modal Form & Destructive Confirmation (`modal-form`)

Install: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/dialog.json https://tonenote.chendahuang.com/r/tone/confirm-dialog.json https://tonenote.chendahuang.com/r/tone/field.json https://tonenote.chendahuang.com/r/tone/input.json https://tonenote.chendahuang.com/r/tone/select.json https://tonenote.chendahuang.com/r/tone/textarea.json https://tonenote.chendahuang.com/r/tone/button.json`
APIs: [`dialog`](/r/tone/api/dialog.md) · [`confirm-dialog`](/r/tone/api/confirm-dialog.md) · [`field`](/r/tone/api/field.md) · [`textarea`](/r/tone/api/textarea.md)

## ❌ Before (AI Slop — Never Ship)
```tsx
<div className="fixed inset-0 z-[9999] bg-black/60 flex items-center justify-center">
  <div className="bg-white rounded-xl p-6 shadow-2xl">
    <button className="bg-red-600 text-white px-4 py-2 rounded-lg transition-all">OK</button>
  </div>
</div>
```

## ✅ After (Official Tone UI)
```tsx
"use client";
import * as React from "react";
import { ToneButton } from "@/components/ui/button";
import { ToneConfirmDialog } from "@/components/ui/confirm-dialog";
import { ToneDialog } from "@/components/ui/dialog";
import { ToneField } from "@/components/ui/field";
import { ToneInput } from "@/components/ui/input";
import { ToneSelect } from "@/components/ui/select";
import { ToneTextarea } from "@/components/ui/textarea";

const ROLES = [
  { value: "member", label: "Member" },
  { value: "admin", label: "Admin" },
];

export function WorkspaceMemberModals() {
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState("member");
  const [note, setNote] = React.useState("");

  return (
    <div className="flex items-center gap-2">
      <ToneButton variant="primary" onClick={() => setInviteOpen(true)}>
        Invite member
      </ToneButton>
      <ToneButton variant="secondary" onClick={() => setDeleteOpen(true)}>
        Delete workspace
      </ToneButton>

      <ToneDialog
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite workspace member"
        footer={
          <div className="flex justify-end gap-2">
            <ToneButton variant="secondary" onClick={() => setInviteOpen(false)}>
              Cancel
            </ToneButton>
            <ToneButton variant="primary" onClick={() => setInviteOpen(false)}>
              Send invite
            </ToneButton>
          </div>
        }
      >
        <div className="space-y-4">
          <ToneField label="Email" required>
            <ToneInput
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="mina@tonenote.app"
            />
          </ToneField>
          <ToneField label="Role">
            <ToneSelect value={role} onValueChange={setRole} options={ROLES} />
          </ToneField>
          <ToneField label="Note">
            <ToneTextarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Assign to Handbook review"
            />
          </ToneField>
        </div>
      </ToneDialog>

      <ToneConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => setDeleteOpen(false)}
        title="Delete workspace?"
        message="This permanently removes published notes and revision history for handbook-v2 and cannot be undone."
        confirmLabel="Delete workspace"
        destructive
      />
    </div>
  );
}
```
