# Recipe — Analytics Dashboard (`dashboard`)

Install: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/page-header.json https://tonenote.chendahuang.com/r/tone/tabs.json https://tonenote.chendahuang.com/r/tone/kpi-card.json https://tonenote.chendahuang.com/r/tone/data-table.json https://tonenote.chendahuang.com/r/tone/badge.json https://tonenote.chendahuang.com/r/tone/button.json`
APIs: [`kpi-card`](/r/tone/api/kpi-card.md) · [`data-table`](/r/tone/api/data-table.md) · [`tabs`](/r/tone/api/tabs.md) · [`badge`](/r/tone/api/badge.md)

## ❌ Before (AI Slop — Never Ship)
```tsx
<div className="grid grid-cols-3 gap-4">
  <div className="bg-white rounded-xl shadow-md border p-4">
    <div className="text-[10px] uppercase tracking-widest text-gray-400">REVENUE</div>
    <div className="font-mono font-bold text-2xl text-black">$48,200</div>
  </div>
</div>
```

## ✅ After (Official Tone UI)
```tsx
"use client";
import * as React from "react";
import { ToneBadge } from "@/components/ui/badge";
import { ToneButton } from "@/components/ui/button";
import { ToneDataTable, type ToneDataTableColumn } from "@/components/ui/data-table";
import { ToneKpiCard } from "@/components/ui/kpi-card";
import { TonePageHeader } from "@/components/tone/page-header";
import { ToneTabs } from "@/components/ui/tabs";

interface SpaceTelemetryRow {
  id: string;
  space: string;
  group: string;
  status: "online" | "degraded";
  latencyMs: number;
}

const ROWS: SpaceTelemetryRow[] = [
  { id: "handbook-v2", space: "Handbook v2.4", group: "Core", status: "online", latencyMs: 37 },
  { id: "release-notes", space: "Release Notes Q3", group: "Docs", status: "degraded", latencyMs: 142 },
];

const COLUMNS: ToneDataTableColumn<SpaceTelemetryRow>[] = [
  { id: "space", header: "Space", sortable: true, cell: (r) => r.space },
  { id: "group", header: "Group", cell: (r) => r.group },
  {
    id: "status",
    header: "Status",
    cell: (r) => (
      <ToneBadge tone={r.status === "online" ? "success" : "warning"}>
        {r.status === "online" ? "Online" : "Degraded"}
      </ToneBadge>
    ),
  },
  {
    id: "latency",
    header: "p95 Latency",
    align: "right",
    sortable: true,
    sortValue: (r) => r.latencyMs,
    cell: (r) => <span className="font-sans tone-tabular">{r.latencyMs} ms</span>,
  },
];

export function DocsTelemetryDashboardPage() {
  const [range, setRange] = React.useState<"7d" | "30d">("7d");

  return (
    <main className="mx-auto max-w-[1120px] space-y-6 px-4 py-8">
      <TonePageHeader
        title="Docs telemetry"
        actions={
          <div className="flex items-center gap-2">
            <ToneTabs
              items={[
                { value: "7d", label: "7 days" },
                { value: "30d", label: "30 days" },
              ]}
              value={range}
              onChange={setRange}
            />
            <ToneButton variant="secondary">Export CSV</ToneButton>
          </div>
        }
      />

      <section className="grid gap-4 sm:grid-cols-3">
        <ToneKpiCard label="Published docs" value={1482} delta="+1.83%" deltaTone="success" />
        <ToneKpiCard label="Monthly reads" value="418.6K" delta="+6.42%" deltaTone="success" />
        <ToneKpiCard label="Search p95" value="37 ms" delta="−4.12%" deltaTone="neutral" />
      </section>

      <ToneDataTable
        data={ROWS}
        columns={COLUMNS}
        getRowId={(r) => r.id}
        searchKeys={["space", "group"]}
        searchPlaceholder="Filter documentation spaces"
      />
    </main>
  );
}
```
