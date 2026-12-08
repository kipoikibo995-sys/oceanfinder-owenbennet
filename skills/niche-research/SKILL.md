---
name: niche-research
description: Research a KDP book niche on Amazon end to end — scan the search results, estimate sales from BSR, score competition (0–100) and build a niche report. Use when the user asks whether a book niche/keyword is worth publishing in, wants low-competition (blue ocean) KDP niches, or asks to analyze/compare Amazon book niches.
---
# KDP niche research

Full workflow = the `/oceanfinder` command (Director + team). For a quick answer without the whole team:

1. `node "${CLAUDE_PLUGIN_ROOT}/bin/setup.js"` → must print `READY`.
2. `node "${CLAUDE_PLUGIN_ROOT}/bin/studio.js"` → `<studio>`. Make `<studio>/.projects/<slug>-<market>/project.json`:
   `{"title": "...", "keyword": "...", "market": "us", "format": "books", "pages": 2}` (`format`: books | kindle; markets: us uk de fr it es nl ca au).
3. `node "${CLAUDE_PLUGIN_ROOT}/engine/scan.js" "<project>"` (timeout 900000) → `books.json`. Robot check → tell the user to rerun with `OCEANFINDER_HEADLESS=0` and solve it once.
4. `node "${CLAUDE_PLUGIN_ROOT}/engine/analyze.js" "<project>"` → prints the score line; details in `analysis.json` → `summary` (don't read the whole books array).
5. Optional: `profit.js "<project>"`, then `report.js "<project>"` and `bin/export.js "<project>"`.

## Reading the score
| Score | Verdict | Meaning |
|---|---|---|
| ≥ 65 | Blue ocean | books sell (BSR < 100k) and several sellers have < 100 reviews |
| 45–64 | Worth a look | demand exists; needs an angle (narrower audience, better interior, missing format) |
| < 45 | Red ocean | high review walls, or no demand |

Signals that matter most: sellers under BSR 100k with < 100 reviews (proof a newcomer can rank), new books (< 12 months) selling, indie share, median reviews of the top 20.
Always say sales are estimates (≈). Never scan more than 4 pages at once.
