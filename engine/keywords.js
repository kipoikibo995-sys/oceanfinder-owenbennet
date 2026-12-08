#!/usr/bin/env node
// Keyword Researcher's tool: real Amazon search suggestions (autocomplete) for a seed, "alphabet soup" style.
//   node keywords.js "<project>"            seed = project.json keyword (+ extra seeds in "seeds": [...])
//   node keywords.js --seed "gratitude journal" --market uk
// Writes <project>/keywords.json + keywords.csv. Suggestions are ordered by how often Amazon offers them (a demand signal).
const path = require('path'), fs = require('fs');
const { readJ, writeJ, say, sleep, toCsv } = require('./common');
const S = m => say('keywords', m);

const MID = { us: 'ATVPDKIKX0DER', ca: 'A2EUQ1WTGCTBG2', uk: 'A1F83G8C2ARO7P', de: 'A1PA6795UKMFR9', fr: 'A13V1IB3VIYZZH', it: 'APJ6JRA9NG5V4',
  es: 'A1RKKUPIHCS9HS', nl: 'A1805IZSGTT6HS', au: 'A39IBJ37TRP1C6', jp: 'A1VC38T7YXB528' };
const HOST = { us: 'completion.amazon.com', ca: 'completion.amazon.com', uk: 'completion.amazon.co.uk', de: 'completion.amazon.co.uk', fr: 'completion.amazon.co.uk',
  it: 'completion.amazon.co.uk', es: 'completion.amazon.co.uk', nl: 'completion.amazon.co.uk', au: 'completion.amazon.com.au', jp: 'completion.amazon.co.jp' };

async function suggest(prefix, mkt, alias) {
  const u = new URL(`https://${HOST[mkt] || HOST.us}/api/2017/suggestions`);
  Object.entries({ 'session-id': '000-0000000-0000000', mid: MID[mkt] || MID.us, alias, prefix, 'suggestion-type': 'KEYWORD', 'page-type': 'Search', 'site-variant': 'desktop', 'lop': 'en_US' })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  for (let k = 0; k < 3; k++) {
    try {
      const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36', accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (r.ok) return ((await r.json()).suggestions || []).map(s => s.value).filter(Boolean);
    } catch {}
    await sleep(800 * (k + 1));
  }
  return [];
}

// Things that are not books: Amazon's search box mixes them in even inside the Books department.
const GOODS = /\b(t-?shirts?|shirts?|sleeves?|hoodies?|sweatshirts?|socks|hats?|caps?|mugs?|tumblers?|collars?|leash(es)?|harness(es)?|sprays?|stands?|toys?|treats?|chews?|pads?|crates?|cages?|gates?|doors?|fences?|playpens?|beds?|bowls?|feeders?|clippers?|brush(es)?|shampoo|costumes?|blankets?|pillows?|posters?|decor|ornaments?|supplies|equipment|grass|turf|kits?|tools?|bells?|trays?|diapers?|wipes|mats?|cleaners?|litter box(es)?|whistles?|clickers?|pouch(es)?|bags?|backpacks?|totes?|scrubs|badges?|clips?|apparel|stickers? pack|pens?|pencils?|markers?|crayons?|bookmarks?|book ?ends?|book ?shel(f|ves)|book ?covers?|book ?lights?|book ?stands?|box(ed)? sets?|book sets?|collection set|dvd|blu-?ray|video games?|board games?|plush|figures?|lego)\b/i;

async function main() {
  const a = process.argv.slice(2), get = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
  const project = a[0] && !a[0].startsWith('--') ? a[0] : null;
  const p = project ? readJ(path.join(project, 'project.json'), {}) : {};
  const mkt = (get('market') || p.market || 'us').toLowerCase();
  const alias = p.format === 'kindle' ? 'digital-text' : 'stripbooks';
  const seeds = [get('seed') || p.keyword, ...(p.seeds || [])].filter(Boolean);
  if (!seeds.length) throw new Error('usage: node keywords.js "<project>"  or  --seed "<words>"');

  const score = new Map(); // keyword -> {hits, best (position), from}
  let goods = 0, others = 0;
  // who the book is for ("… for dogs"): a suggestion that does not name them is another market, whatever seed gave it
  const AUD = (() => { const w = seeds[0].toLowerCase().split(/\s+/), i = w.indexOf('for'); const a = i >= 0 ? (w.slice(i + 1).find(x => !/^(a|an|the|my|your|all|new)$/.test(x)) || '') : ''; return a.replace(/(es|s)$/, '').length >= 3 ? a.replace(/(es|s)$/, '') : ''; })();
  const add = (list, from) => list.forEach((kw, i) => { const k = kw.toLowerCase().trim(); if (GOODS.test(k)) { goods++; return; } if (AUD && !k.includes(AUD)) { others++; return; } const e = score.get(k) || { keyword: k, hits: 0, best: 99, from }; e.hits++; e.best = Math.min(e.best, i + 1); score.set(k, e); });
  for (const seed of seeds) {
    S(`seed "${seed}" on ${mkt}`);
    add(await suggest(seed, mkt, alias), 'seed');
    add(await suggest(seed + ' ', mkt, alias), 'seed');
    for (const ch of 'abcdefghijklmnopqrstuvwxyz') { add(await suggest(`${seed} ${ch}`, mkt, alias), 'a-z'); await sleep(150); }
    for (const w of ['for', 'with', 'and', 'book', 'kids', 'women', 'men', 'adults', 'teens', 'large print', 'gift']) { add(await suggest(`${seed} ${w}`, mkt, alias), 'modifier'); await sleep(150); }
    for (const w of ['best', 'easy', 'funny', 'simple']) { add(await suggest(`${w} ${seed}`, mkt, alias), 'prefix'); await sleep(150); }
  }
  // A long, exact phrase ("nursing student clinical journal") is often something nobody types word for word, so Amazon
  // suggests nothing. Then ask with the shorter phrases inside it ("nursing student journal", "clinical journal"…) and
  // keep only suggestions that still speak about the topic (two of its words). Marked "broader" so nobody takes them
  // for suggestions of the exact phrase.
  let broader = [];
  if (score.size < 8) {
    const STOPW = new Set(['for', 'and', 'the', 'with', 'a', 'an', 'of', 'to', 'in', 'on']);
    const w = seeds[0].toLowerCase().split(/\s+/).filter(Boolean), key = w.filter(x => x.length > 3 && !STOPW.has(x));
    const cand = new Set();
    for (let n = w.length - 1; n >= 2; n--) for (let i = 0; i + n <= w.length; i++) { const g = w.slice(i, i + n); if (!STOPW.has(g[0]) && !STOPW.has(g[n - 1])) cand.add(g.join(' ')); }
    if (w.length >= 3) { cand.add(`${w[0]} ${w[w.length - 1]}`); cand.add(`${w.slice(0, 2).join(' ')} ${w[w.length - 1]}`); } // audience + product: "nursing student journal"
    // …and that are a book: Amazon also suggests bags and badge reels for "nursing student"
    const BOOK = new RegExp(`\\b(${w[w.length - 1]}|journal|notebook|planner|book|books|log|logbook|workbook|diary|guide|coloring|puzzle|tracker|organizer|novel|stories|handbook|cookbook)s?\\b`), NOTBOOK = /\b(bag|apparel|shirt|badge|clip|mug|pen|pens|stickers?|backpack|tote|scrubs)\b/;
    const zero = score.size === 0;
    // who the book is for ("… for dogs …"): a wider phrase without it is another market ("potty training book" = toddlers)
    const fi = w.indexOf('for'), aud = fi >= 0 ? (w.slice(fi + 1).find(x => !STOPW.has(x)) || '').replace(/(es|s)$/, '') : '';
    const onTopic = kw => key.filter(x => kw.toLowerCase().includes(x)).length >= Math.min(2, key.length) && (!aud || aud.length < 3 || kw.toLowerCase().includes(aud)) && BOOK.test(kw.toLowerCase()) && !NOTBOOK.test(kw.toLowerCase());
    for (const c of [...cand].filter(c => c !== seeds[0].toLowerCase()).slice(0, 8)) {
      const before = score.size;
      add((await suggest(c, mkt, alias)).filter(onTopic), 'broader');
      add((await suggest(c + ' ', mkt, alias)).filter(onTopic), 'broader');
      for (const x of ['for', 'with', 'book', 'log', 'planner', 'notebook']) { add((await suggest(`${c} ${x}`, mkt, alias)).filter(onTopic), 'broader'); await sleep(150); }
      if (score.size > before) broader.push(c);
      if (score.size >= 25) break;
    }
    if (broader.length) S(`the exact phrase gave ${zero ? 'no' : 'few'} suggestions: asked with shorter phrases (${broader.join(' | ')})`);
  }
  const list = [...score.values()].map(e => ({ ...e, words: e.keyword.split(/\s+/).length, demand: Math.round(e.hits * 10 + (11 - Math.min(10, e.best)) * 3) }))
    .sort((x, y) => y.demand - x.demand);
  const out = { market: mkt, seeds, broader: broader.length ? broader : undefined, at: new Date().toISOString(), leftOut: goods + others ? { products: goods, otherAudience: others } : undefined, keywords: list };
  if (project) {
    writeJ(path.join(project, 'keywords.json'), out);
    fs.writeFileSync(path.join(project, 'keywords.csv'), toCsv(list, ['keyword', 'demand', 'hits', 'best', 'words', 'from']));
  } else list.slice(0, 50).forEach(k => console.log(`${k.demand}\t${k.keyword}`));
  if (goods) S(`left out ${goods} suggestions that are products, not books`);
  if (others) S(`left out ${others} suggestions about another audience (they do not say "${AUD}")`);
  if (list.length && list.length < 7) S(`ONLY ${list.length} phrases: fewer than the 7 KDP keyword boxes. Write the ${list.length} real ones and say plainly that Amazon suggested no more; never pad the boxes with phrases about something else.`);
  S(`DONE ${list.length} suggestions` + (list.length ? ` · top: ${list.slice(0, 5).map(k => k.keyword).join(' | ')}` : ' (Amazon returned nothing: try again later)'));
}

module.exports = { suggest, GOODS };
if (require.main === module) main().catch(e => { S('ERROR ' + e.message); process.exitCode = 1; });
