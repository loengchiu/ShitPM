# Recipe — List-Detail (`list-detail`)

Install: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/app-shell.json https://tonenote.chendahuang.com/r/tone/sidebar-nav.json https://tonenote.chendahuang.com/r/tone/input.json https://tonenote.chendahuang.com/r/tone/card.json https://tonenote.chendahuang.com/r/tone/descriptions.json https://tonenote.chendahuang.com/r/tone/badge.json https://tonenote.chendahuang.com/r/tone/button.json https://tonenote.chendahuang.com/r/tone/empty-state.json`
APIs: [`app-shell`](/r/tone/api/app-shell.md) · [`sidebar-nav`](/r/tone/api/sidebar-nav.md) · [`descriptions`](/r/tone/api/descriptions.md) · [`empty-state`](/r/tone/api/empty-state.md)

## ❌ Before
```tsx
<div className="flex bg-gray-50"><aside className="w-64 bg-white border-r p-4"><div className="border rounded-lg p-3">Nested</div></aside></div>
```

## ✅ After
```tsx
"use client";
import * as React from "react";
import { ToneAppShell } from "@/components/tone/app-shell";
import { ToneBadge } from "@/components/ui/badge";
import { ToneButton } from "@/components/ui/button";
import { ToneCard, ToneCardContent, ToneCardHeader, ToneCardTitle } from "@/components/ui/card";
import { ToneDescriptions } from "@/components/ui/descriptions";
import { ToneEmptyState } from "@/components/tone/empty-state";
import { ToneInput } from "@/components/ui/input";
import { ToneSidebarNav } from "@/components/ui/sidebar-nav";

const ITEMS = [
  { id: "TN-214", title: "Audit onboarding checklist", owner: "Shen Zhiyao", state: "Open" },
  { id: "TN-219", title: "Ship 90s autosave debounce", owner: "Alex Kowalski", state: "Done" },
];

export function SupportTicketsPage() {
  const [nav, setNav] = React.useState("tickets");
  const [q, setQ] = React.useState("");
  const [sel, setSel] = React.useState(ITEMS[0]!.id);
  const rows = ITEMS.filter((i) => i.title.toLowerCase().includes(q.toLowerCase()));
  const active = rows.find((i) => i.id === sel) ?? rows[0];

  return (
    <ToneAppShell
      sidebar={<ToneSidebarNav activeId={nav} onSelect={setNav} groups={[{ label: "ToneNote", items: [{ id: "tickets", label: "Tickets", badge: ITEMS.length }] }]} />}
    >
      <div className="grid gap-6 p-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="space-y-3">
          <ToneInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tickets" clearable onClear={() => setQ("")} />
          <ul className="space-y-1">
            {rows.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => setSel(item.id)}
                  data-selected={active?.id === item.id}
                  className="tone-focus flex w-full items-center justify-between rounded-[var(--tone-radius-md)] px-3 py-2 text-left text-[14px] text-[var(--tone-ink)] hover:bg-[var(--tone-bg-hover)] data-[selected=true]:bg-[var(--tone-bg-surface)]"
                >
                  <span className="truncate">{item.title}</span>
                  <ToneBadge tone={item.state === "Done" ? "success" : "neutral"}>{item.state}</ToneBadge>
                </button>
              </li>
            ))}
          </ul>
        </div>
        {active ? (
          <ToneCard>
            <ToneCardHeader>
              <ToneCardTitle>{active.title}</ToneCardTitle>
            </ToneCardHeader>
            <ToneCardContent>
              <ToneDescriptions items={[{ label: "ID", value: <span className="tone-mono">{active.id}</span> }, { label: "Owner", value: active.owner }, { label: "State", value: active.state }]} />
            </ToneCardContent>
          </ToneCard>
        ) : (
          <ToneEmptyState title="No matching tickets" action={<ToneButton onClick={() => setQ("")}>Clear search</ToneButton>} />
        )}
      </div>
    </ToneAppShell>
  );
}
```
Next: `tone.mjs api app-shell sidebar-nav descriptions empty-state`
