# Recipe — Sign-In Screen (`auth`)

Install: `npx shadcn@latest add https://tonenote.chendahuang.com/r/tone/card.json https://tonenote.chendahuang.com/r/tone/field.json https://tonenote.chendahuang.com/r/tone/input.json https://tonenote.chendahuang.com/r/tone/checkbox.json https://tonenote.chendahuang.com/r/tone/button.json https://tonenote.chendahuang.com/r/tone/separator.json`
APIs: [`card`](/r/tone/api/card.md) · [`field`](/r/tone/api/field.md) · [`input`](/r/tone/api/input.md) · [`button`](/r/tone/api/button.md)

## ❌ Before (AI Slop — Never Ship)
```tsx
<div className="min-h-screen bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center">
  <div className="bg-white/90 rounded-2xl shadow-xl p-8">
    <h1 className="font-extrabold text-gray-900">Welcome back!</h1>
    <p className="text-xs text-gray-400">Enter your credentials below to continue to your dashboard.</p>
  </div>
</div>
```

## ✅ After (Official Tone UI)
```tsx
"use client";
import * as React from "react";
import { ToneButton } from "@/components/ui/button";
import { ToneCard, ToneCardContent, ToneCardHeader, ToneCardTitle } from "@/components/ui/card";
import { ToneCheckbox } from "@/components/ui/checkbox";
import { ToneField } from "@/components/ui/field";
import { ToneInput } from "@/components/ui/input";
import { ToneSeparator } from "@/components/ui/separator";

export function SignInPage() {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [remember, setRemember] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.includes("@")) {
      setError("Enter a valid work email address.");
      return;
    }
    setError(null);
    setLoading(true);
    await new Promise((r) => setTimeout(r, 300));
    setLoading(false);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--tone-bg)] px-4">
      <ToneCard className="w-full max-w-[400px]">
        <ToneCardHeader>
          <ToneCardTitle className="text-[20px] font-semibold text-[var(--tone-ink)]">
            Sign in to ToneNote
          </ToneCardTitle>
        </ToneCardHeader>
        <ToneCardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <ToneField label="Work email" required error={error}>
              <ToneInput
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="zhiyao@tonenote.app"
              />
            </ToneField>
            <ToneField label="Password" required>
              <ToneInput
                type="password"
                autoComplete="current-password"
                togglePassword
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </ToneField>
            <ToneCheckbox
              checked={remember}
              onCheckedChange={setRemember}
              label="Keep me signed in for 30 days"
            />
            <ToneButton type="submit" variant="primary" loading={loading} className="w-full">
              Sign in
            </ToneButton>
            <ToneSeparator label="or" />
            <ToneButton type="button" variant="secondary" className="w-full">
              Continue with SSO
            </ToneButton>
          </form>
        </ToneCardContent>
      </ToneCard>
    </main>
  );
}
```
