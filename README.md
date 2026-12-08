# OceanFinder (v0.1.0)

Your AI KDP research agency. Type a niche keyword and a team of AI agents scans Amazon, estimates sales from BSR,
scores the competition and hands you a one-page niche report, with keywords, title ideas, a trademark check,
a review audit and profit numbers. Find blue-ocean (low-competition) book niches before you write a word.

## The team
| Agent | Job | Files |
|---|---|---|
| Director (`/oceanfinder`) | asks the brief, runs the team, sums up | `project.json` |
| Market Scout | reads Amazon search pages and each book's page (price, format, reviews, BSR, date, pages, publisher) | `books.json`, `books.csv` |
| Keyword Researcher | real Amazon autocomplete long-tails (alphabet soup + modifiers), 7 KDP keyword boxes | `keywords.json/csv`, `backend-keywords.md` |
| Trend Scout | opens tabs on 38 platforms (each link checked by hand in a real Chrome) in 4 groups (other book stores, trend tools, low-content marketplaces, fiction communities), picked by book type; reads them, compares demand and lists sub-niches to validate on Amazon | `platforms/`, `platforms.md`, `candidates.json` |
| Season Checker | 5-year Google Trends curve: seasonal or all-year, peak months, publish-by month, trend | `season.json` |
| Data Analyst | sales and revenue estimates per book, niche score 0–100, verdict, profit scenarios | `analysis.json/csv`, `profit.json`, `verdict.md` |
| Review Auditor | what readers love, hate and wish existed, from Amazon's own "Customers say" summaries, topics and star split of the books with the most reviews (Amazon shows single reviews only to signed-in visitors) | `reviews.json`, `review-audit.md` |
| Title Strategist | 10 original title and subtitle ideas, description hook, gaps | `ideas.md` |
| Trademark Checker | first-pass trademark and copyright risk screen | `trademark.md` |
| Report Writer | sortable HTML dashboard with CSV export, copied to your folder | `report.html` |

The finished report is saved in `Documents/OceanFinder/<Niche>/` (`Niche report.html`, `Books.csv`, `Keywords.csv`, …).

## Skills (Claude uses them by itself when you ask)
| Skill | Ask for example |
|---|---|
| `niche-research` | "Is *coloring book for seniors* a good KDP niche?" |
| `bsr-sales-estimate` | "How many copies does a book at BSR 35,000 sell?" |
| `kdp-profit-calculator` | "Royalty for a 150-page paperback at $8.99?" |
| `kdp-keyword-research` | "Keywords for a dog training logbook" |
| `trademark-check` | "Is the title *Swiftie Journal* safe?" |
| `title-ideas` | "10 subtitles for a gratitude journal for teens" |
| `multi-platform-research` | "Research *cottagecore coloring book* on every platform" / "open the tabs" |
| `review-audit` | "What do readers hate about password logbooks?" |

## Requirements
- Claude Code with a paid Claude plan (Pro or Max).
- Node.js 20+ and **Google Chrome** (or Edge). The scout uses your own Chrome with its own OceanFinder profile.

## Install (customers)
1. Download the zip and unzip it.
2. Double-click **`START (Windows).bat`** (Mac: right-click **`START (Mac).command`** › Open).
   The first run installs a private Node.js, Git (Windows), Claude Code (official installer) and the engine, copies the app to
   `~/.oceanfinder/app`, makes a Desktop shortcut (Windows) and opens Claude Code in `Documents/OceanFinder` with `/oceanfinder` ready.
Vietnamese steps: `HUONG DAN CAI DAT.txt`.

## Install (developers)
```
/plugin marketplace add <path to this folder>
/plugin install oceanfinder@oceanfinder
```
Restart Claude Code, then run `/oceanfinder gratitude journal for teens` (shown as `/oceanfinder:oceanfinder`).
`/oceanfinder:last-report` reopens the last report. Compare niches: `/oceanfinder COMPARE: kw1 | kw2 | kw3`. Discover niches off Amazon first: `/oceanfinder DISCOVER: coloring books`.

## Engine (works without Claude too)
```
node engine/scan.js <project>          # Amazon search + book pages -> books.json
node engine/keywords.js --seed "coloring book for adults" --market us
node engine/analyze.js <project>       # estimates + niche score
node engine/profit.js --format paperback --pages 120 --price 9.99 --bsr 50000
node engine/estimate.js 25000 us       # BSR -> sales/day
node engine/season.js <project>        # Google Trends season -> season.json (or --keyword "..." --market us)
node engine/research.js <project>      # tabs on many platforms + page texts
node engine/research.js --topic "cozy witch coloring" --platforms @lowcontent --open-only
node engine/research.js --list         # all platforms and presets
node engine/report.js <project>        # report.html
```
`<project>` is a folder with `project.json`: `{"keyword": "...", "market": "us", "pages": 2, "format": "books"}`.
Settings: `OCEANFINDER_HEADLESS=0` shows the Chrome window (solve a robot check once), `OCEANFINDER_CHROME=<path>`,
`OCEANFINDER_STUDIO=<folder>`.

## Niche score
- 30% demand: share of the ranked organic books (top 20) under BSR 100k.
- 35% weak competition: the review count a newcomer has to match (median of the page, or of the books that sell when that is higher).
- 25% opening: sellers under 100k with fewer than 100 reviews, new sellers (less than 12 months old), indie share.
- 10% ad pressure: share of sponsored results.

65 or more is a blue ocean, 45–64 is worth a look, under 45 is a red ocean.

## Notes
- Sales, revenue and royalties are **estimates** from a BSR curve, not Amazon data. KDP print costs and royalty rates are
  approximate (50% royalty under $9.99, 60% from $9.99): confirm in KDP's calculator.
- The trademark check is a first screen, not legal advice.
- Scanning reads public Amazon pages at a human pace. Automated access may be limited by Amazon's terms: use it moderately and at your own risk.
- OceanFinder is an independent tool, not affiliated with Amazon. Amazon and KDP are trademarks of Amazon.com, Inc.

## Roadmap
BSR and price history (Time under BSR, Season check) need a history source (Keepa API or OceanFinder's own tracker),
a live pixel office like StoryStream, Hunting Books shortlist across many keywords, cover mock-up studio, installers and licensing.

## The pixel office

Double-click **START** and OceanFinder opens a pixel office in your browser (http://localhost:4849) where you watch the team work:

- **Research Room** — Market Scout, Keyword Researcher, Trend Scout, Season Checker, Review Auditor
- **Strategy Room** — Data Analyst, Title Strategist, Trademark Checker, Report Writer
- **🔍 New research** — one window: keyword, marketplace (US, UK, DE, FR, IT, ES, NL, CA, AU), format, depth, kind of book, extras. No questions in the chat.
- **📂 My niches** — every research with its score; the report opens inside the office (or in your browser), plus Books.csv / Keywords.csv.
- Chat with the Director (or click a team member) to change filters, try a long-tail keyword or redo one part.

The office engine is KoJi (habblaud, MIT — see `office/LICENSE-KoJi`); OceanFinder's changes are in `office/koji-oceanfinder.patch`.
In Claude Code you can also open it with `/oceanfinder:office`.
