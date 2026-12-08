---
name: multi-platform-research
description: Research a book topic across 38 platforms at once — other book stores (Barnes & Noble, Kobo, Apple Books, Google Play, Bookshop.org, Waterstones), trend tools (Google Trends, Pinterest, Exploding Topics, TikTok, YouTube), low-content marketplaces (Etsy, Creative Fabrica, TpT, Gumroad, Design Bundles, Twinkl…) and fiction communities (Goodreads, StoryGraph, BookBub, Romance.io, Royal Road…). Opens the tabs for the user and summarizes demand. Use when the user wants to research, validate or discover a niche beyond Amazon, asks "open tabs", "check other platforms", "is this trending", or wants niche ideas from Etsy.
---
# Multi-platform research

`node "${CLAUDE_PLUGIN_ROOT}/engine/research.js" --list` shows every platform by group and the presets.

## Pick platforms by book type (preset)
| Book type | Preset | Main platforms |
|---|---|---|
| Coloring, planner, journal, puzzle, craft | `@lowcontent` | Etsy, Creative Fabrica, Design Bundles, Pinterest, Pinterest Trends, Creative Market |
| Kids learning, workbook | `@kids` | TpT, Twinkl, Education.com, Etsy, B&N |
| Non-fiction, how-to, self-help | `@nonfiction` | Google Trends, YouTube, Quora, Udemy, Gumroad, Exploding Topics |
| Fiction | `@fiction` | Goodreads, Listopia, StoryGraph, BookBub, Kobo, TikTok |
| Romance | `@romance` | Romance.io, StoryGraph, BookBub, Kobo, TikTok |
| Fantasy, LitRPG, cultivation | `@fantasy` | Royal Road, Webnovel, Novel Updates, Fantastic Fiction, StoryGraph |
| Other book stores | `@stores` | B&N, Kobo, Apple, Google Play, Bookshop, Waterstones, BAM, AbeBooks, Everand |
Mix presets and ids: `--platforms @lowcontent,tpt,quora`. `@all` = every platform (slow).

## Commands
- **Just open the tabs**: `research.js --topic "<topic>" --platforms @lowcontent --open-only`
- **Open + read + summarize**: make a project (`<studio>/.projects/<slug>-<market>/project.json` with `keyword`, `market`, `bookType` or `platforms`), then `research.js "<project>"` (timeout 600000). Page texts land in `<project>/platforms/<id>.txt`; summarize as `agents/trend-scout.md` says (signal table with real evidence, season, what people ask, niches to validate, verdict).

## Find it off Amazon, prove it on Amazon
Low-content demand often shows on Etsy/Creative Fabrica before Amazon fills up. Pull specific sub-niches from product titles there (e.g. "cozy witch coloring book", "large print coloring for seniors", "dementia activity book", "ADHD cleaning planner", "Bible word search for seniors"), then check each on Amazon with the niche-research skill (or `/oceanfinder COMPARE: a | b | c`).

Notes: "tab only" platforms (Pinterest Trends, TikTok Creative Center) need the user's sign-in or have no search link: they're opened for the user to look at. Apple Books and Exploding Topics are searched through Google. Never invent counts you did not see.
