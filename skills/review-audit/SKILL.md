---
name: review-audit
description: Mine competitor Amazon book reviews for what readers love, hate and wish existed, to design a better book. Use when the user asks what readers complain about in a niche or how to beat competing books.
---
# Review audit

With a scanned project: `node "${CLAUDE_PLUGIN_ROOT}/engine/reviews.js" "<project>" --books 6` → `reviews.json` (reviews shown on the top competitors' pages). Without one: ask the user to paste reviews.

Write (in English):
- **Readers love** — 5 bullets with how often each comes up.
- **Readers complain about** — 5 bullets, each with a short quote (≤ 15 words): paper/binding, too few pages, repetitive prompts, errors, size, bleed-through…
- **Readers wish it had** — 3–5 product gaps.
- **Your book should** — 3 concrete instructions.
In a project, write `<project>/review-audit.md`.
