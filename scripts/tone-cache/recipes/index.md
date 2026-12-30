# Tone UI — Golden Copy-Paste Recipes (8 Official Screens)

> One-shot blueprint: `tone.mjs plan "<goal>"` (<= 6 KB offline) or copy a complete screen below and swap only copy and data. Zero AI slop, zero compliance errors. Base: `https://tonenote.chendahuang.com`

| Recipe | Screen Archetype | Core Components Used |
| :--- | :--- | :--- |
| [`settings`](/r/tone/recipes/settings.md) | Account / workspace settings | `TonePageHeader`, `ToneSettingsSection`, `ToneField`, `ToneInput`, `ToneSelect`, `ToneSwitch`, `ToneButton` |
| [`dashboard`](/r/tone/recipes/dashboard.md) | Analytics KPI + data table | `TonePageHeader`, `ToneTabs`, `ToneKpiCard`, `ToneDataTable`, `ToneBadge`, `ToneButton` |
| [`list-detail`](/r/tone/recipes/list-detail.md) | Master-detail split workspace | `ToneAppShell`, `ToneSidebarNav`, `ToneInput`, `ToneCard`, `ToneDescriptions`, `ToneEmptyState` |
| [`auth`](/r/tone/recipes/auth.md) | Sign-in / workspace auth | `ToneCard`, `ToneField`, `ToneInput`, `ToneCheckbox`, `ToneButton`, `ToneSeparator` |
| [`modal-form`](/r/tone/recipes/modal-form.md) | Dialog create + destructive confirm | `ToneDialog`, `ToneConfirmDialog`, `ToneField`, `ToneInput`, `ToneSelect`, `ToneTextarea`, `ToneButton` |
| [`landing`](/r/tone/recipes/landing.md) | Calm editorial hero + features | `ToneButton`, `ToneCard`, `ToneBadge`, `ToneSeparator` |
| [`ai-chat`](/r/tone/recipes/ai-chat.md) | AI chat, tool trace & HITL approval | `TonePageHeader`, `ToneChatThread`, `ToneToolTrace`, `ToneApprovalCard`, `TonePromptComposer` |
| [`pricing`](/r/tone/recipes/pricing.md) | Hairline pricing & plan comparison | `ToneSegmentedControl`, `ToneCard`, `ToneSeparator`, `ToneButton` |

Zero-JSX / plain HTML alternative: load `https://tonenote.chendahuang.com/packs/tone/tone.css` + `.tone-app` (`https://tonenote.chendahuang.com/r/tone/stacks/html.md`).
Modular CSS slices: `https://tonenote.chendahuang.com/packs/tone/tokens/index.json` · `https://tonenote.chendahuang.com/packs/tone/styles/index.json` · GenUI: `https://tonenote.chendahuang.com/r/tone/catalog.json`.
