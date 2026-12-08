#!/usr/bin/env node
// "Find niches for me": for the customer who has no keyword yet.
//   node find.js suggest --type lowcontent [--topic "dogs"] [--market us] [--format books]
//        prints up to 45 real Amazon search phrases (demand <tab> phrase) for that kind of book: the Director picks from them.
//   node find.js score --type lowcontent [--market us] [--format books] [--lang English] "kw1" "kw2" "kw3"
//        makes one project per keyword, scans page 1 of Amazon for each (one after the other), scores it, builds its
//        short report and prints a comparison table. Last line: "find: WINNER <project folder>" (the best one, when it scores
//        45/100 or more) or "find: NO WINNER …" (all weak: the Director offers narrower niches instead of a full research).
const path = require('path'), fs = require('fs'), { spawnSync } = require('child_process');
const { readJ, writeJ, say, sleep, studio } = require('./common');
const { suggest, GOODS } = require('./keywords');
const S = m => say('find', m);

const SEEDS = {
  lowcontent: ['journal for', 'guided journal for', 'coloring book for', 'planner for', 'log book for', 'puzzle book for', 'word search for', 'notebook for', 'tracker journal', 'activity book for adults'],
  kids: ['workbook for kids', 'activity book for kids ages', 'tracing book for', 'handwriting practice for', 'math workbook grade', 'coloring book for kids', 'learn to read for', 'sticker book for'],
  nonfiction: ['beginners guide to', 'how to start', 'cookbook for', 'guide for seniors', 'self help for', 'handbook for', 'for beginners book', 'made simple book'],
  fiction: ['cozy mystery', 'psychological thriller', 'historical fiction', 'small town mystery', 'horror novel', 'science fiction', 'domestic thriller'],
  romance: ['enemies to lovers', 'small town romance', 'dark romance', 'cowboy romance', 'romantic comedy', 'clean romance', 'sports romance', 'billionaire romance'],
  fantasy: ['litrpg', 'progression fantasy', 'cozy fantasy', 'romantasy', 'dragon fantasy', 'epic fantasy', 'cultivation fantasy'],
};
const MODS = ['women', 'men', 'teens', 'kids', 'seniors', 'adults', 'beginners', 'gift'];
const FAMOUS = /\b(dog man|cat kid|captain underpants|bluey|paw patrol|peppa|pete the cat|harry potter|percy jackson|wimpy kid|pokemon|pok.mon|minecraft|roblox|fortnite|disney|marvel|star wars|barbie|taylor swift|dr\.? seuss|magic tree house|hunger games|twilight|bridgerton|colleen hoover|stephen king|james patterson|brandon sanderson|sarah j\.? maas|rebecca yarros|a dog'?s purpose|cameron|van fleet)\b/i;
const BAD = /\b(free|kindle unlimited|audible|audiobook|best sellers?|bestsellers?|prime|on sale|clearance|used|cheap|\d{4} release|new releases?)\b/i;

function args() {
  const a = process.argv.slice(3), o = {}, rest = [];
  for (let i = 0; i < a.length; i++) { if (a[i].startsWith('--')) o[a[i].slice(2)] = a[++i]; else rest.push(a[i]); }
  return { o, rest };
}

async function doSuggest() {
  const { o } = args();
  const type = SEEDS[o.type] ? o.type : 'lowcontent', mkt = (o.market || 'us').toLowerCase(), alias = o.format === 'kindle' ? 'digital-text' : 'stripbooks';
  const topic = String(o.topic || '').trim().toLowerCase();
  const tail = { lowcontent: ['journal', 'coloring book', 'planner', 'log book', 'puzzle book'], kids: ['workbook for kids', 'activity book for kids', 'book for kids'], nonfiction: ['book', 'for beginners', 'guide', 'training', 'care'], fiction: ['mystery', 'thriller', 'novel'], romance: ['romance'], fantasy: ['fantasy'] }[type];
  // with a topic: only book phrases ("dogs coloring book"), never the bare word (Amazon then suggests dog food)
  const forms = topic ? [...new Set([topic, topic.replace(/s$/, ''), topic.endsWith('s') ? topic : topic + 's'])] : [];
  const seeds = topic ? forms.flatMap(f => tail.flatMap(t => (f.includes(t.split(' ')[0]) ? [f + ' for'] : [`${f} ${t}`, `${t} for ${f}`]))) : SEEDS[type];
  const BOOKISH = { lowcontent: /journal|colou?ring|planner|log ?book|puzzle|notebook|word search|activity|tracker|sudoku|diary|sketch/, kids: /workbook|activity|tracing|handwriting|colou?ring|book|flash ?cards/,
    nonfiction: /book|guide|beginners|handbook|how to|training|cookbook|recipes|101|for dummies/, fiction: /mystery|thriller|novel|fiction|horror|books?/, romance: /romance|books?|novel/, fantasy: /fantasy|litrpg|books?|novel/ }[type];
  const score = new Map();
  const add = (list, seed) => list.forEach((kw, i) => {
    const k = kw.toLowerCase().trim(); if (BAD.test(k) || GOODS.test(k) || FAMOUS.test(k) || (topic && !BOOKISH.test(k))) return;
    const e = score.get(k) || { keyword: k, hits: 0, best: 99, seed }; e.hits++; e.best = Math.min(e.best, i + 1); score.set(k, e);
  });
  // At most ~40 questions and 40 seconds: Amazon answers a flood of questions with almost nothing (one phrase each),
  // and the customer is waiting. A thin harvest is fine: the Director then adds niches of its own.
  const t0 = Date.now(); let asked = 0, got = 0;
  const ask = async (q, seed) => { if (asked >= 40 || Date.now() - t0 > 40000) return; asked++; const r = await suggest(q, mkt, alias); got += r.length; add(r, seed); await sleep(250); };
  for (const seed of [...new Set(seeds)].slice(0, 10)) { await ask(seed, seed); await ask(seed + ' ', seed); }
  const thin = got <= asked * 1.5; // Amazon is holding back
  if (!thin) for (const seed of [...new Set(seeds)].slice(0, 10)) for (const w of MODS.slice(0, 4)) await ask(`${seed} ${w}`, seed);
  const minWords = ['fiction', 'romance', 'fantasy'].includes(type) ? 2 : 3;
  const all = [...score.values()].map(e => ({ ...e, words: e.keyword.split(/\s+/).length, demand: e.hits * 10 + (11 - Math.min(10, e.best)) * 3 }))
    .map(e => ({ ...e, rank: e.demand + (e.words >= 4 ? 15 : 0) })) // long phrases first: they are the real niches
    .filter(e => e.words >= minWords && e.words <= 7 && !seeds.includes(e.keyword));
  // a spread across the seeds, not 40 variants of one phrase: the best few of each seed first
  const bySeed = {}; for (const e of all.sort((x, y) => y.rank - x.rank)) (bySeed[e.seed] = bySeed[e.seed] || []).push(e);
  const out = []; for (let i = 0; out.length < 45 && i < 12; i++) for (const s of Object.keys(bySeed)) if (bySeed[s][i] && out.length < 45) out.push(bySeed[s][i]);
  if (!out.length) { S('DONE 0 search phrases: Amazon is not giving suggestions right now. Do not try again: propose the niches from your own knowledge of what sells in this kind of book; the Amazon scan will prove or kill them.'); return; }
  out.forEach(e => console.log(`${e.demand}\t${e.keyword}`));
  if (out.length < 8) S('only a few phrases: add niches of your own to reach 5');
  S(`DONE ${out.length} search phrases readers type on Amazon (${type}${topic ? ', topic "' + topic + '"' : ''}, ${mkt})`);
}

const MAKE = process.argv[2] === 'make'; // only create the project folders and print them
function doScore() {
  const { o, rest } = args();
  const kws = [...new Set(rest.map(k => k.trim().replace(/\s+/g, ' ')).filter(k => k.length >= 3))].slice(0, 3);
  if (!kws.length) throw new Error('usage: node find.js score --type <kind> "kw1" "kw2" "kw3"');
  const mkt = (o.market || 'us').toLowerCase(), work = path.join(studio(), '.projects');
  const node = (file, dir) => spawnSync(process.execPath, [path.join(__dirname, file), dir], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 12 * 60000, windowsHide: true });
  const rows = [];
  let stop = '';
  // a note while the three scans run (about 15 minutes): `find.js last` reads it, so the Director can always see where the job stands
  const RUN = path.join(work, '.find-running.json'), mark = done => { if (!MAKE) try { writeJ(RUN, { pid: process.pid, at: new Date().toISOString(), done, total: kws.length }); } catch {} };
  if (!MAKE) { fs.mkdirSync(work, { recursive: true }); mark(0); process.on('exit', () => { try { if (readJ(RUN, {}).pid === process.pid) fs.unlinkSync(RUN); } catch {} }); }
  for (const keyword of kws) {
    const base = `${keyword}-${mkt}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'niche';
    const fresh = d => { const pj = readJ(path.join(d, 'project.json'), {}); return pj.found && pj.keyword === keyword && !fs.existsSync(path.join(d, 'books.json')); };
    let slug = base; for (let i = 2; fs.existsSync(path.join(work, slug)) && !fresh(path.join(work, slug)); i++) slug = `${base}-${i}`;
    const dir = path.join(work, slug);
    if (MAKE) { console.log(`find: PROJECT ${dir.replace(/\\/g, '/')} | ${keyword}`); }
    if (!fresh(dir)) writeJ(path.join(dir, 'project.json'), { title: `${keyword.replace(/\b\w/g, c => c.toUpperCase())} (${mkt.toUpperCase()})`, keyword, market: mkt, format: o.format === 'kindle' ? 'kindle' : 'books',
      pages: 1, language: o.lang || 'English', extras: ['platforms', 'ideas', 'trademark', 'reviews'], filters: {}, bookType: SEEDS[o.type] ? o.type : 'lowcontent', found: true });
    const row = { keyword, dir, slug };
    rows.push(row);
    if (MAKE) continue;
    mark(rows.length - 1);
    if (stop) { row.error = stop; continue; }
    S(`scanning "${keyword}" (${rows.length}/${kws.length})`);
    const sc = node('scan.js', dir), text = (sc.stdout || '') + (sc.stderr || '');
    if (sc.status !== 0 || !(readJ(path.join(dir, 'books.json'), {}).books || []).length) {
      row.error = (/scan: ERROR (.*)/.exec(text) || [])[1] || (sc.status === 0 ? 'Amazon shows no book for this phrase' : 'the scan did not finish');
      if (/refusing visits/i.test(row.error)) stop = 'not scanned: Amazon was refusing visits (wait 10 minutes)';
      if (/robot check/i.test(row.error)) stop = 'not scanned: Amazon asked for a robot check on an earlier keyword';
      S(`"${keyword}": ${row.error}`); continue;
    }
    if (node('analyze.js', dir).status !== 0) { row.error = 'not enough data to score'; continue; }
    node('profit.js', dir);
    const s = (readJ(path.join(dir, 'analysis.json'), {}).summary) || {};
    Object.assign(row, { score: s.nicheScore, verdict: s.verdict, medianBsr: s.medianBsr, medianReviews: s.medianReviews, lowReviewSellers: s.lowReviewSellers, sales: s.estSalesMonthTop20, books: s.organic });
    S(`"${keyword}": ${s.nicheScore}/100 · ${s.verdict}`);
  }
  if (MAKE) return;
  const ok = rows.filter(r => r.score != null && !/NOT ENOUGH/.test(r.verdict || '')).sort((a, b) => b.score - a.score || (a.medianReviews || 0) - (b.medianReviews || 0));
  const best = ok[0], win = best && best.score >= 45 ? best : null;
  // the two runners-up get their short report now, so nothing is left half done in "My niches"; the winner gets the full one from the team
  for (const r of rows) if (r !== win && r.score != null) { // (with no winner, all three get it)
    if (node('report.js', r.dir).status === 0) spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'export.js'), r.dir], { stdio: 'ignore', windowsHide: true }); }
  for (const r of rows) if (r.error) { try { fs.rmSync(r.dir, { recursive: true, force: true }); } catch {} }
  const n = v => (v == null ? '–' : Number(v).toLocaleString('en-US'));
  console.log('keyword | score | verdict | median sales rank | median reviews | selling books under 100 reviews | ≈ sales/month (top 20)');
  for (const r of rows) console.log(r.error ? `${r.keyword} | – | ${r.error}` : `${r.keyword} | ${r.score} | ${r.verdict} | ${n(r.medianBsr)} | ${n(r.medianReviews)} | ${n(r.lowReviewSellers)} | ≈${n(r.sales)}`);
  writeJ(path.join(work, '.find-last.json'), { at: new Date().toISOString(), type: o.type, market: mkt, rows: rows.map(({ dir, ...r }) => r), winner: win ? win.slug : null, weak: !win && best ? { keyword: best.keyword, score: best.score } : null });
  if (!best) { S('ERROR none of the niches could be scored' + (stop ? ' — ' + stop.replace(/^not scanned: /, '') : '')); process.exitCode = 1; return; }
  if (!win) { S(`NO WINNER all the niches are weak (best: "${best.keyword}" ${best.score}/100, under 45). Their short reports are in My niches. Do not run the rest of the research: offer three narrower niches instead.`); return; }
  S(`WINNER ${win.dir.replace(/\\/g, '/')}`);
}

// node find.js last   where the last `score` job stands: still running, or its table again (instant, visits nothing)
function doLast() {
  const work = path.join(studio(), '.projects'), run = readJ(path.join(work, '.find-running.json'), null);
  if (run && run.pid) { let alive = false; try { process.kill(run.pid, 0); alive = true; } catch {} if (alive) { console.log(`find: RUNNING ${run.done} of ${run.total} niches scanned so far`); return; } }
  const j = readJ(path.join(work, '.find-last.json'), null);
  if (!j || !j.rows) { console.log('find: NOTHING no finished job found'); return; }
  const n = v => (v == null ? '–' : Number(v).toLocaleString('en-US'));
  console.log(`find: FINISHED ${Math.round((Date.now() - new Date(j.at)) / 60000)} minutes ago`);
  console.log('keyword | score | verdict | median sales rank | median reviews | selling books under 100 reviews | ≈ sales/month (top 20)');
  for (const r of j.rows) console.log(r.error ? `${r.keyword} | – | ${r.error}` : `${r.keyword} | ${r.score} | ${r.verdict} | ${n(r.medianBsr)} | ${n(r.medianReviews)} | ${n(r.lowReviewSellers)} | ≈${n(r.sales)}`);
  console.log(j.winner ? `find: WINNER ${path.join(work, j.winner).split(path.sep).join('/')}` : j.weak ? `find: NO WINNER all the niches are weak (best: "${j.weak.keyword}" ${j.weak.score}/100, under 45). Do not run the rest of the research: offer three narrower niches instead.` : 'find: ERROR none of the niches could be scored');
}

const cmd = process.argv[2];
(cmd === 'last' ? Promise.resolve().then(doLast) : cmd === 'suggest' ? doSuggest() : cmd === 'score' || cmd === 'make' ? Promise.resolve().then(doScore) : Promise.reject(new Error('usage: node find.js suggest|score …')))
  .catch(e => { S('ERROR ' + e.message); process.exitCode = 1; });
