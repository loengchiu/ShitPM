# Recipe — Calm Editorial Landing Band (`landing`)

Install: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/button.json https://tonenote.chendahuang.com/r/tone/card.json https://tonenote.chendahuang.com/r/tone/badge.json https://tonenote.chendahuang.com/r/tone/separator.json`
APIs: [`button`](/r/tone/api/button.md) · [`card`](/r/tone/api/card.md) · [`badge`](/r/tone/api/badge.md) · [`separator`](/r/tone/api/separator.md)

## ❌ Before (AI Slop — Never Ship)
```tsx
<section className="bg-gradient-to-b from-slate-900 to-purple-950 text-white py-24">
  <span className="text-[11px] uppercase tracking-widest text-purple-300">01 · NEXT-GEN AI</span>
  <h1 className="font-black text-5xl">Supercharge Everything</h1>
</section>
```

## ✅ After (Official Tone UI)
```tsx
"use client";
import { ToneBadge } from "@/components/ui/badge";
import { ToneButton } from "@/components/ui/button";
import { ToneCard, ToneCardContent, ToneCardHeader, ToneCardTitle } from "@/components/ui/card";
import { ToneSeparator } from "@/components/ui/separator";

const PILLARS = [
  { title: "Sub-second search", detail: "Index 1,482 shared specs across 14 team collections at 37 ms p95." },
  { title: "Focused review threads", detail: "Resolve copy edits, diffs, and approvals in context without noisy status feeds." },
  { title: "Auditable quarterly releases", detail: "Publish verified release handbooks for every stakeholder in a single pass." },
];

export function ToneNoteLandingHero() {
  return (
    <main className="mx-auto max-w-[960px] space-y-12 bg-[var(--tone-bg)] px-4 py-16 text-[var(--tone-ink)]">
      <section className="max-w-[680px] space-y-5">
        <ToneBadge tone="neutral">ToneNote · Q3 Release</ToneBadge>
        <h1 className="tone-display-heading text-[length:var(--tone-text-display-md)] font-semibold text-[var(--tone-ink)]">
          Calm knowledge operations for product teams
        </h1>
        <p className="text-[16px] leading-relaxed text-[var(--tone-ink-secondary)]">
          Draft shared specs, review structural diffs, and publish crisp release handbooks from one quiet workspace.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <ToneButton variant="primary" size="lg" render={<a href="/console" />}>
            Open live console
          </ToneButton>
          <ToneButton variant="secondary" size="lg" render={<a href="/reports/q3" />}>
            Read Q3 dispatch brief
          </ToneButton>
        </div>
      </section>

      <ToneSeparator />

      <section className="grid gap-4 sm:grid-cols-3">
        {PILLARS.map((pillar) => (
          <ToneCard key={pillar.title}>
            <ToneCardHeader>
              <ToneCardTitle className="text-[16px] font-semibold">{pillar.title}</ToneCardTitle>
            </ToneCardHeader>
            <ToneCardContent>
              <p className="text-[14px] leading-relaxed text-[var(--tone-ink-secondary)]">
                {pillar.detail}
              </p>
            </ToneCardContent>
          </ToneCard>
        ))}
      </section>
    </main>
  );
}
```
