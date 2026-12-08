---
name: bsr-sales-estimate
description: Convert an Amazon Best Sellers Rank (BSR) into estimated daily/monthly book sales on Amazon (US, UK, DE, FR, IT, ES, NL, CA, AU). Use when the user gives a BSR and asks how many copies a book sells, or compares books by rank.
---
# BSR → sales

`node "${CLAUDE_PLUGIN_ROOT}/engine/estimate.js" <bsr> [market] [format]` — e.g. `estimate.js 25000 us Paperback`, `estimate.js 8000 us Kindle`.

Reference curve (amazon.com, print, sales/day): BSR 1k ≈ 110 · 5k ≈ 32 · 10k ≈ 18 · 25k ≈ 8 · 50k ≈ 4 · 100k ≈ 1.6 · 200k ≈ 0.7 · 500k ≈ 0.18 · 1M ≈ 0.07.
Kindle ×1.15. The curve is for Amazon.com; smaller stores are scaled down (UK ×0.28, DE ×0.25, FR/CA ×0.12, IT/ES ×0.1, AU ×0.06, NL ×0.04): rougher than the US numbers.

Explain to the user: BSR is a snapshot updated hourly; one sale can lift a book from 1M to 200k for a day, so a single reading over-estimates a weak book. Real demand needs BSR history (several readings over weeks). Always present numbers as ≈ ranges.
