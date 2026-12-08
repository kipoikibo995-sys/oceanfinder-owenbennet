#!/usr/bin/env node
// Trend Scout's tool: researches one topic across many platforms at once.
//  1. OPEN: opens one tab per platform in the customer's own browser (their sign-ins, they can look around themselves).
//  2. READ: reads the same pages in OceanFinder's own (hidden) Chrome and saves each page's text + a screenshot
//     to <project>/platforms/<id>.txt / .jpg, with an index in <project>/platforms.json.
//
//   node research.js "<project>"                       keyword + "platforms" from project.json
//   node research.js "<project>" --platforms etsy,pinterest,trends
//   node research.js --topic "gratitude journal" --open-only
//   node research.js "<project>" --no-open             only read (no tabs for the customer)
//   node research.js --list                            list the platforms
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const { readJ, writeJ, say, jitter, launch, blocked, market } = require('./common');
const S = m => say('research', m);
const q = encodeURIComponent;

// id -> group, name, what it tells a KDP publisher, search URL.
// via: 'google' = the site has no public search page, so we search the site through Google.
// Every URL here was checked by hand in a real Chrome on 2026-12-04 and showed results; sites that could not be
// reached (Wattpad, OverDrive/Libby, Audible search from Vietnam) or have no search link (AnswerThePublic) were removed.
// openOnly: needs the customer's sign-in or has no search link: opened as a tab for them, not read by the hidden browser.
const G = (site, k) => `https://www.google.com/search?q=${q(`site:${site} ${k}`)}`;
const tag = k => k.toLowerCase().replace(/[^a-z0-9]+/g, '');
const PLATFORMS = {
  // ── KDP itself
  amazon:          { group: 'core', name: 'Amazon Books', why: 'what sells now (BSR, reviews)', url: (k, m) => `https://${market(m).domain}/s?k=${q(k)}&i=stripbooks` },
  google:          { group: 'core', name: 'Google Search', why: 'related searches, shopping, People also ask', url: k => `https://www.google.com/search?q=${q(k)}` },
  // ── 1. book stores outside Amazon
  bn:              { group: 'stores', name: 'Barnes & Noble', why: 'bestsellers, print, kids & activity books', url: k => `https://www.barnesandnoble.com/search?q=${q(k)}` },
  kobo:            { group: 'stores', name: 'Kobo', why: 'ebooks: fiction, romance, mystery', url: k => `https://www.kobo.com/us/en/search?query=${q(k)}` },
  applebooks:      { group: 'stores', name: 'Apple Books', why: 'ebook bestsellers, genre trends', url: k => G('books.apple.com', k), via: 'google' },
  googleplay:      { group: 'stores', name: 'Google Play Books', why: 'ebooks, fiction & non-fiction', url: k => `https://play.google.com/store/search?q=${q(k)}&c=books` },
  bookshop:        { group: 'stores', name: 'Bookshop.org', why: 'traditional book trends', url: k => G('bookshop.org', k), via: 'google' },
  waterstones:     { group: 'stores', name: 'Waterstones', why: 'UK book market', url: k => `https://www.waterstones.com/books/search/term/${q(k)}` },
  bam:             { group: 'stores', name: 'Books-A-Million', why: 'US book market', url: k => `https://www.booksamillion.com/search?query=${q(k)}` },
  abebooks:        { group: 'stores', name: 'AbeBooks', why: 'used, rare & special niches', url: k => `https://www.abebooks.com/servlet/SearchResults?kn=${q(k)}` },
  everand:         { group: 'stores', name: 'Everand', why: 'ebooks, audiobooks, reader interests', url: k => `https://www.everand.com/search?query=${q(k)}` },
  // ── 2. niche & trend discovery
  trends:          { group: 'trends', name: 'Google Trends', why: '5-year trend, seasonality, countries, rising queries', url: (k, m) => `https://trends.google.com/trends/explore?date=today%205-y&geo=${m === 'uk' ? 'GB' : m.toUpperCase()}&q=${q(k)}` },
  pinterest:       { group: 'trends', name: 'Pinterest', why: 'coloring, planners, journals, crafts, kids & seasonal', url: k => `https://www.pinterest.com/search/pins/?q=${q(k)}` },
  pinteresttrends: { group: 'trends', name: 'Pinterest Trends', why: 'search volume trend on Pinterest', url: () => 'https://trends.pinterest.com/', openOnly: true },
  explodingtopics: { group: 'trends', name: 'Exploding Topics', why: 'emerging topics, hobbies, growing markets', url: k => G('explodingtopics.com', k), via: 'google' },
  tiktok:          { group: 'trends', name: 'TikTok', why: 'BookTok, viral topics, views', url: k => `https://www.tiktok.com/search?q=${q(k)}` },
  tiktokcc:        { group: 'trends', name: 'TikTok Creative Center', why: 'trending hashtags & content', url: () => 'https://ads.tiktok.com/business/creativecenter/inspiration/popular/hashtag/pc/en', openOnly: true },
  youtube:         { group: 'trends', name: 'YouTube', why: 'views on how-to, hobby, education topics', url: k => `https://www.youtube.com/results?search_query=${q(k)}` },
  quora:           { group: 'trends', name: 'Quora', why: 'questions people ask', url: k => `https://www.quora.com/search?q=${q(k)}` },
  // ── 3. low- & medium-content marketplaces
  etsy:            { group: 'lowcontent', name: 'Etsy', why: 'coloring, planners, journals, printables, puzzles', url: k => `https://www.etsy.com/search?q=${q(k)}` },
  creativefabrica: { group: 'lowcontent', name: 'Creative Fabrica', why: 'coloring, craft, activity, patterns', url: k => `https://www.creativefabrica.com/search/?query=${q(k)}` },
  tpt:             { group: 'lowcontent', name: 'Teachers Pay Teachers', why: 'worksheets, workbooks, kids education', url: k => `https://www.teacherspayteachers.com/browse?search=${q(k)}` },
  gumroad:         { group: 'lowcontent', name: 'Gumroad', why: 'ebooks, guides, workbooks, self-help', url: k => `https://gumroad.com/discover?query=${q(k)}` },
  creativemarket:  { group: 'lowcontent', name: 'Creative Market', why: 'journal & planner design', url: k => `https://creativemarket.com/search?q=${q(k)}` },
  designbundles:   { group: 'lowcontent', name: 'Design Bundles', why: 'craft, coloring, seasonal activities', url: k => `https://designbundles.net/search?q=${q(k)}` },
  twinkl:          { group: 'lowcontent', name: 'Twinkl', why: 'education, worksheets, kids books', url: k => `https://www.twinkl.com/search?q=${q(k)}&c=0&r=parent` },
  educationcom:    { group: 'lowcontent', name: 'Education.com', why: 'workbooks, learning activities', url: k => `https://www.education.com/resources/?q=${q(k)}` },
  udemy:           { group: 'lowcontent', name: 'Udemy', why: 'learning topics that can become books', url: k => `https://www.udemy.com/courses/search/?q=${q(k)}` },
  // ── 4. fiction & novels
  goodreads:       { group: 'fiction', name: 'Goodreads', why: 'reviews, ratings, genres', url: k => `https://www.goodreads.com/search?q=${q(k)}` },
  listopia:        { group: 'fiction', name: 'Goodreads Listopia', why: 'reader-made lists of a niche', url: k => G('goodreads.com/list', k), via: 'google' },
  storygraph:      { group: 'fiction', name: 'The StoryGraph', why: 'mood, pacing, reader taste', url: k => `https://app.thestorygraph.com/browse?search_term=${q(k)}` },
  bookbub:         { group: 'fiction', name: 'BookBub', why: 'popular books, subgenres', url: k => G('bookbub.com/books', k), via: 'google' },
  romanceio:       { group: 'fiction', name: 'Romance.io', why: 'romance tropes, micro-niches', url: k => `https://www.romance.io/search?q=${q(k)}` },
  fantasticfiction:{ group: 'fiction', name: 'Fantastic Fiction', why: 'series, authors, genres', url: k => G('fantasticfiction.com', k), via: 'google' },
  royalroad:       { group: 'fiction', name: 'Royal Road', why: 'fantasy, LitRPG, progression', url: k => `https://www.royalroad.com/fictions/search?title=${q(k)}` },
  webnovel:        { group: 'fiction', name: 'Webnovel', why: 'fantasy, system, cultivation, romance', url: k => `https://www.webnovel.com/search?keywords=${q(k)}` },
  librarything:    { group: 'fiction', name: 'LibraryThing', why: 'book tags, collections, niches', url: k => `https://www.librarything.com/search.php?search=${q(k)}&searchtype=newwork_titles` },
  novelupdates:    { group: 'fiction', name: 'Novel Updates', why: 'Asian fantasy, romance, micro-tropes', url: k => `https://www.novelupdates.com/series-finder/?sf=1&sh=${q(k)}` },
};
// presets: "@name" in --platforms or project.json "platforms"; bookType in project.json picks one by default
const PRESETS = {
  default:    ['amazon', 'trends', 'google', 'etsy', 'pinterest', 'youtube', 'tiktok'],
  lowcontent: ['amazon', 'trends', 'etsy', 'creativefabrica', 'designbundles', 'pinterest', 'pinteresttrends', 'creativemarket', 'tiktok'],
  kids:       ['amazon', 'trends', 'etsy', 'tpt', 'twinkl', 'educationcom', 'pinterest', 'bn', 'youtube'],
  nonfiction: ['amazon', 'trends', 'google', 'youtube', 'quora', 'udemy', 'gumroad', 'explodingtopics'],
  fiction:    ['amazon', 'goodreads', 'listopia', 'storygraph', 'bookbub', 'tiktok'],
  romance:    ['amazon', 'romanceio', 'goodreads', 'storygraph', 'bookbub', 'tiktok', 'kobo'],
  fantasy:    ['amazon', 'royalroad', 'webnovel', 'novelupdates', 'goodreads', 'fantasticfiction', 'storygraph'],
  stores:     Object.keys(PLATFORMS).filter(id => PLATFORMS[id].group === 'stores'),
  trendsall:  Object.keys(PLATFORMS).filter(id => PLATFORMS[id].group === 'trends'),
  lowall:     Object.keys(PLATFORMS).filter(id => PLATFORMS[id].group === 'lowcontent'),
  fictionall: Object.keys(PLATFORMS).filter(id => PLATFORMS[id].group === 'fiction'),
  all:        Object.keys(PLATFORMS),
};
// A research visits every platform that FITS the kind of book: the book stores and the trend tools always, plus the
// low-content marketplaces for planners/journals/kids books, or the fiction communities for novels. A planner has no
// business on Royal Road: reading sites that cannot know the niche only pads the count and wastes the customer's time.
const FIT = { lowcontent: ['stores', 'trends', 'lowcontent'], kids: ['stores', 'trends', 'lowcontent'], nonfiction: ['stores', 'trends'], fiction: ['stores', 'trends', 'fiction'], romance: ['stores', 'trends', 'fiction'], fantasy: ['stores', 'trends', 'fiction'] };
const fitting = type => { const groups = FIT[type] || FIT.nonfiction, extra = PRESETS[type] || []; return Object.keys(PLATFORMS).filter(id => PLATFORMS[id].group === 'core' || id === 'goodreads' || groups.includes(PLATFORMS[id].group) || extra.includes(id)); };
const expand = list => [...new Set(list.flatMap(x => x.startsWith('@') ? (PRESETS[x.slice(1)] || (() => { throw new Error('unknown preset ' + x + ' (' + Object.keys(PRESETS).map(p => '@' + p).join(' ') + ')'); })()) : [x]))];

// open the URLs for the customer in their normal browser (where they are already signed in to Etsy, Pinterest…),
// ONE tab at a time with a pause in between: a burst of tabs looks like spam and gets "too many requests".
async function openTabs(urls) {
  for (let i = 0; i < urls.length; i++) {
    const u = urls[i];
    const c = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', u.replace(/&/g, '^&')]] : process.platform === 'darwin' ? ['open', [u]] : ['xdg-open', [u]];
    try { spawn(c[0], c[1], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); } catch {}
    if (i < urls.length - 1) await jitter(4000, 7000);
  }
}

module.exports = { PLATFORMS, PRESETS, expand, fitting };

const BLOCK = /performing security verification|just a moment|unusual traffic|you have been blocked|you've been blocked|403 forbidden|confirm you are human|enter the characters|complete (this|the) (captcha|security check)|^not found|page not found|something went wrong|high traffic|access denied|check the box to continue|i am human/i;
const NORES = /no results|\b0 results|did not match any|did not find any|no matches found|không tìm thấy|không thể tìm thấy|couldn.t find any|nothing found|no products found/i;
const STOP = new Set(['book', 'books', 'for', 'and', 'the', 'with', 'kids', 'adults']);
// Reach a platform's results the way a visitor does: open its home page, type the topic in its search box, Enter.
// The prepared link is only the fallback (no search box found, a Google "site:" search, or the typing led nowhere).
const SEARCH_BOX = 'input[type="search"]:visible, input[name="q"]:visible, input[name="query"]:visible, input[name="search_query"]:visible, input[name="k"]:visible, input[name="keywords"]:visible, input[placeholder*="Search" i]:visible, input[aria-label*="Search" i]:visible, textarea[name="q"]:visible';
async function reach(page, p, topic) {
  const H = require('./human');
  // A site searched through Google ("site:books.apple.com <topic>"): typed in Google's own search box, like a person.
  // Google answers "no results" for a long exact phrase on one site far too often: then the shorter phrases are typed
  // too ("fantasy worldbuilding workbook for writers" -> "fantasy worldbuilding workbook" -> "fantasy worldbuilding").
  if (p.via === 'google') {
    try {
      const site = (decodeURIComponent(new URL(p.url).searchParams.get('q') || '').match(/site:(\S+)/) || [])[1];
      const w = topic.trim().split(/\s+/), cut = w.findIndex((x, i) => i >= 2 && /^(for|with|and|to|about)$/i.test(x));
      const tries = [...new Set([topic, cut > 0 ? w.slice(0, cut).join(' ') : '', w.slice(0, 3).join(' '), w.slice(0, 2).join(' ')].filter(Boolean))];
      if (site) {
        await page.goto('https://www.google.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });
        await H.wander(page, 1200 + Math.random() * 1200, { scroll: false });
        for (let i = 0; i < tries.length; i++) {
          if (!(await H.typeInto(page, SEARCH_BOX, `site:${site} ${tries[i]}`))) break;
          await page.waitForTimeout(2500);
          if (!/\/search/.test(page.url())) break;
          const t = await page.evaluate(() => document.body.innerText.slice(0, 3000)).catch(() => '');
          if (!NORES.test(t) || i === tries.length - 1) { if (i > 0) { p.wider = tries[i]; S(`${p.name}: nothing for the full phrase, searched "${tries[i]}"`); } return 'typed'; }
          await jitter(3000, 5000);
        }
      }
    } catch {}
    await page.goto(p.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    return 'link';
  }
  try {
    if (p.via === 'google' || /trends\.google|play\.google/.test(p.url)) throw 0; // prepared query: the link is the search
    const home = new URL(p.url).origin + '/';
    await page.goto(home, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await H.wander(page, 1500 + Math.random() * 1500, { scroll: false });
    const before = page.url();
    if (await H.typeInto(page, SEARCH_BOX, topic)) {
      await page.waitForTimeout(2500);
      // it counts only if the page really moved to results that speak about the topic; otherwise use the link
      const word = topic.toLowerCase().split(/\s+/).sort((x, y) => y.length - x.length)[0];
      const seen = await page.evaluate(w => document.body.innerText.toLowerCase().split(w).length - 1, word).catch(() => 0);
      if (page.url() !== before && seen >= 3) return 'typed';
    }
  } catch {}
  await page.goto(p.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  return 'link';
}

// Many platforms: three teammates' tabs work at the same time, each on its own sites, one site after the other
// (three DIFFERENT sites at once is not a burst for any of them; the same site is never visited twice).
async function readPages(list, dir, topic) {
  const n = list.length > 12 ? 3 : 1;
  if (n === 1) return readSome(list, dir, topic);
  const parts = Array.from({ length: n }, () => []);
  list.forEach((p, i) => parts[i % n].push(p));
  S(`${list.length} platforms in ${n} tabs of the team's window, one site after the other in each`);
  const done = await Promise.all(parts.map((part, i) => new Promise(r => setTimeout(r, i * 4000)).then(() => readSome(part, dir, topic)).catch(e => { S(`window ${i + 1} stopped: ${e.message.split('\n')[0]}`); return part.map(p => ({ id: p.id, name: p.name, why: p.why, url: p.url, ok: false, note: 'window closed before this site' })); })));
  const by = new Map(done.flat().map(r => [r.id, r]));
  return list.map(p => by.get(p.id)).filter(Boolean);
}
async function readSome(list, dir, topic) {
  fs.mkdirSync(dir, { recursive: true });
  const ctx = await launch(), out = [];
  let page = null;
  const keep = list.length > 6 ? 3500 : 9000; // many sites: a shorter extract of each, so reading them stays cheap
  try {
    for (const p of list) {
      // one tab per window, walking from site to site (no pile of empty tabs)
      if (!page || page.isClosed()) page = ctx.pages()[0] || await ctx.newPage();
      const r = { id: p.id, name: p.name, why: p.why, url: p.url, ok: false };
      try {
        try { r.how = await reach(page, p, topic); }
        catch { await jitter(3000, 5000); await page.goto(p.url, { waitUntil: 'domcontentloaded', timeout: 60000 }); r.how = 'link'; } // one more try before "did not load"
        // "Something went wrong · Try again" (TikTok does this often): press the page's own retry button, twice at most.
        // Never on a robot check: that one is the customer's to solve.
        for (let n = 0; n < 2; n++) {
          const t0 = await page.evaluate(() => document.body.innerText.slice(0, 3000)).catch(() => '');
          if (/captcha|verify (that )?you|are you (a )?human|robot|puzzle|slide to/i.test(t0)) break;
          const btn = page.getByRole('button', { name: /^\s*(try again|retry|reload|refresh)\s*$/i }).first();
          if (!(await btn.isVisible().catch(() => false))) break;
          S(`${p.name}: the page says "try again": pressing it (${n + 1})`);
          await btn.click({ timeout: 5000 }).catch(() => {});
          await jitter(4000, 6000);
        }
        await require('./human').wander(page, 5500 + Math.random() * 2500); // read down the page with the hand moving
        const text = await page.evaluate(() => document.body.innerText.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim());
        const login = /log in|sign in|sign up|signed out|anmelden|connexion/i.test(text.slice(0, 600)) && text.length < 1000;
        // a bot wall, an error page or a page without the topic is NOT data: never count it as read
        const wall = BLOCK.test(text.slice(0, 800)) || /^just a moment|^$/i.test((await page.title().catch(() => '')).trim()) && text.length < 2000;
        const words = topic.toLowerCase().split(/\s+/).filter(w => w.length > 3 && !STOP.has(w));
        // the page repeats the search words in its search box / title: don't count that echo as results
        const body = text.toLowerCase().split(topic.toLowerCase()).join(' ');
        // A store shows results for the topic even when no title repeats every word ("nursing student clinical journal":
        // 37,741 Kobo results, none says "journal"): at least half of the topic words must show up, not all of them.
        const counts = words.map(w => body.split(w).length - 1), there = counts.filter(c => c > 0).length;
        const hits = !words.length ? 1 : there * 2 >= words.length ? Math.max(1, Math.min(...counts)) : 0;
        const partial = words.length && there < words.length && hits > 0 ? words.filter((w, i) => !counts[i]) : null;
        const none = (hits < 3 || partial) && NORES.test(text.slice(0, 3000)); // "No results for …" is a real answer (no demand there), not a failure
        fs.writeFileSync(path.join(dir, p.id + '.txt'), `${p.name}\n${p.url}\n\n` + text.slice(0, keep));
        await page.screenshot({ path: path.join(dir, p.id + '.jpg'), type: 'jpeg', quality: 60 }).catch(() => {});
        if (p.wider) r.wider = p.wider;
        if (wall) r.note = 'blocked (bot check / error page)';
        Object.assign(r, { ok: !wall && text.length > 300 && (hits > 0 || none), zeroResults: none || undefined, chars: text.length, topicHits: hits,
          note: r.note || (login ? 'needs sign-in' : none ? 'the site says: no results (real answer)' : hits === 0 ? 'no results for the topic seen' : partial ? `results shown, none with the word${partial.length > 1 ? 's' : ''} "${partial.join('", "')}"` : undefined) });
        if (login) r.ok = false, r.signin = true;
        S(`${p.name}: ${r.ok ? 'read' : 'little or no content'}${r.note ? ' (' + r.note + ')' : ''} · ${r.how === 'typed' ? 'typed in its search box' : 'opened by link'}`);
      } catch (e) { r.note = e.message.split('\n')[0]; if (/Execution context|net::|Timeout|Navigation|Target page|page\.|frame/i.test(r.note) && !/has been closed|disconnected/i.test(r.note)) r.note = 'the page did not load'; S(`${p.name}: could not load (${r.note})`); }
      out.push(r);
      await jitter(4000, 7000); // slowly, one site after the other
    }
  } finally { await ctx.close().catch(() => {}); }
  return out;
}

async function main() {
  const a = process.argv.slice(2), get = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
  if (a.includes('--list')) {
    let g0; for (const [id, p] of Object.entries(PLATFORMS)) { if (p.group !== g0) console.log(`\n[${g0 = p.group}]`); console.log(`  ${id.padEnd(16)} ${p.name.padEnd(24)} ${p.why}${p.openOnly ? '  (tab only)' : ''}${p.via ? '  (via Google)' : ''}`); }
    console.log('\npresets: ' + Object.entries(PRESETS).map(([k, v]) => `@${k} (${v.length})`).join('  ')); return;
  }
  const project = a[0] && !a[0].startsWith('--') ? a[0] : null;
  const p = project ? readJ(path.join(project, 'project.json'), {}) : {};
  const topic = get('topic') || p.keyword, mkt = (get('market') || p.market || 'us').toLowerCase();
  if (!topic) throw new Error('usage: node research.js "<project>" | --topic "<words>"  [--platforms a,b] [--no-open] [--open-only] [--chrome]');
  const ids = expand((get('platforms') ? get('platforms').split(',') : p.platforms || (project ? fitting(p.bookType) : ['@' + (PRESETS[p.bookType] ? p.bookType : 'default')])).map(s => s.trim().toLowerCase()).filter(Boolean));
  const bad = ids.filter(id => !PLATFORMS[id]); if (bad.length) throw new Error('unknown platform(s): ' + bad.join(', ') + ' (see --list)');
  const list = ids.map(id => ({ id, ...PLATFORMS[id], url: PLATFORMS[id].url(topic, mkt) }));

  // In a research the team's own window visits the sites in front of the customer: opening the same pages again in
  // their browser would double the visits (spam). Tabs for the customer only when they asked just for tabs.
  if (!a.includes('--no-open') && (a.includes('--open-only') || !project)) { S(`opening ${list.length} tabs in your browser, one every few seconds`); await openTabs(list.map(x => x.url)); S(`opened ${list.length} tabs in your browser: ${list.map(x => x.name).join(', ')}`); }
  if (a.includes('--open-only') || !project) { S('DONE'); return; }

  if (list.length > 15) S(`${list.length} platforms: this takes a few minutes`);
  // Amazon and Google Trends are already read by the Market Scout and the Season Checker in the same minute; a third
  // visit from the same computer makes both sites answer "too many requests" for everybody. Tabs still open for them.
  const COVERED = { amazon: 'covered by the Amazon scan in this report', trends: 'covered by the Season check in this report' };
  for (const x of list) if (COVERED[x.id] && !get('platforms')) { x.openOnly = true; x.covered = COVERED[x.id]; }
  // --chrome = the Claude in Chrome extension is connected: the sites that only show results to signed-in visitors are
  // not visited in the team's window (signed out there) but read by the Trend Scout in the customer's everyday Chrome,
  // where they are signed in already. The office remembers it (chrome.json); its "Sign in to sites" button stays, as the other way.
  const CHROME_FIRST = ['pinterest', 'etsy', 'quora', 'goodreads', 'gumroad', 'storygraph', 'tiktok'], viaChrome = a.includes('--chrome');
  try { writeJ(path.join(require('./common').HOME, 'chrome.json'), { connected: viaChrome, at: new Date().toISOString() }); } catch {}
  // a site the customer signed in to with the office's "Sign in to sites" button is read in the team's window, like any
  // other platform; only the ones left signed out there go to the customer's own Chrome
  const signed = readJ(path.join(require('./common').HOME, 'signin.json'), {}) || {};
  const mine = viaChrome ? list.filter(x => !x.openOnly && CHROME_FIRST.includes(x.id) && !(signed[x.id] && signed[x.id].signedIn)) : [];
  if (mine.length) S(`${mine.map(x => x.name).join(', ')}: left for your own Chrome, where you are signed in`);
  const pages = [...await readPages(list.filter(x => !x.openOnly && !mine.includes(x)), path.join(project, 'platforms'), topic),
    ...mine.map(x => ({ id: x.id, name: x.name, why: x.why, url: x.url, ok: false, chrome: true, note: 'read it in the customer\'s own Chrome (signed in there)' })),
    ...list.filter(x => x.openOnly).map(x => ({ id: x.id, name: x.name, why: x.why, url: x.url, ok: false, covered: !!x.covered || undefined, note: x.covered || 'tab only (sign-in / no search link): look at it in your browser' }))];
  for (const x of pages) { const d = PLATFORMS[x.id]; if (d && d.region) x.region = d.region; if (d && d.via) x.via = d.via; }
  writeJ(path.join(project, 'platforms.json'), { topic, market: mkt, at: new Date().toISOString(), platforms: pages });
  const notOk = pages.filter(x => !x.ok && !x.covered);
  const signin = pages.filter(x => x.signin);
  try { const f = path.join(require('./common').HOME, 'signin.json'), st = readJ(f, {}) || {}; let ch = false;
    for (const x of pages) { if (x.signin && (!st[x.id] || st[x.id].signedIn)) { st[x.id] = { ...(st[x.id] || {}), signedIn: false, at: new Date().toISOString() }; ch = true; } else if (x.ok && st[x.id] && !st[x.id].signedIn && st[x.id].opened) { st[x.id] = { ...st[x.id], signedIn: true, at: new Date().toISOString() }; ch = true; } }
    if (ch) writeJ(f, st); } catch {}
  S(`DONE ${pages.length - notOk.length}/${pages.length} platforms read -> platforms/` + (notOk.length ? ` · NOT READ (read them in the customer's own Chrome, never guess): ${notOk.map(x => x.id).join(', ')}` : '')
    + (mine.length ? ` · READ IN CHROME FIRST: ${mine.map(x => x.id).join(', ')}` : '')
    + (signin.length ? ` · WANT A SIGN-IN: ${signin.map(x => x.name).join(', ')}` : ''));
}

if (require.main === module) main().catch(e => { S('ERROR ' + e.message); process.exitCode = 1; });
