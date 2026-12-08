#!/usr/bin/env node
// Data Analyst's tool: books.json -> analysis.json (per-book sales & revenue estimates + niche score) and a short summary.
//   node analyze.js "<project>"
// Optional filters in project.json "filters" — see applyFilters below.
const path = require('path'), fs = require('fs');
const { readJ, writeJ, say, toCsv } = require('./common');
const { salesPerDay } = require('./estimate');
const { royalty } = require('./profit');
const S = m => say('analyze', m);

const median = a => { const s = a.filter(x => x != null && !Number.isNaN(x)).sort((x, y) => x - y); if (!s.length) return null; const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const avg = a => { const s = a.filter(x => x != null); return s.length ? s.reduce((x, y) => x + y, 0) / s.length : null; };
const clamp = (x, a = 0, b = 100) => Math.max(a, Math.min(b, x));
// KDP filter (project.json "filters"): format paperback|hardcover|ebook (or a list), minBsr, maxBsr, minPrice, maxPrice,
// maxReviews, minRating, language (e.g. "English"), publishedAfter / publishedBefore (YYYY-MM-DD), minPages, maxPages, indieOnly, noAds
function applyFilters(books, f = {}) {
  const fmts = f.format ? [].concat(f.format).map(x => String(x).toLowerCase()) : null;
  const t = d => Date.parse(d);
  return books.filter(b =>
    (!fmts || fmts.includes(b.fmt)) &&
    (!f.minBsr || (b.bsr && b.bsr >= f.minBsr)) && (!f.maxBsr || (b.bsr && b.bsr <= f.maxBsr)) &&
    (!f.minPrice || (b.price || 0) >= f.minPrice) && (!f.maxPrice || (b.price != null && b.price <= f.maxPrice)) &&
    (f.maxReviews == null || (b.reviews || 0) <= f.maxReviews) && (!f.minRating || (b.rating || 0) >= f.minRating) &&
    (!f.language || new RegExp(f.language, 'i').test(b.language || '')) &&
    (!f.publishedAfter || t(b.published) >= t(f.publishedAfter)) && (!f.publishedBefore || t(b.published) <= t(f.publishedBefore)) &&
    (!f.minPages || (b.pageCount || 0) >= f.minPages) && (!f.maxPages || (b.pageCount != null && b.pageCount <= f.maxPages)) &&
    (!f.indieOnly || b.indie) && (!f.noAds || !b.sponsored));
}
// KDP print cost has two trims: regular (up to 6.12 x 9 in) and large. Amazon's product page gives the dimensions.
const trimOf = dim => { const n = (String(dim || '').match(/\d+(?:\.\d+)?/g) || []).map(Number).sort((x, y) => y - x); if (n.length < 2) return null; const cm = /cm/i.test(dim) ? 2.54 : 1, h = n[0] / cm, w = n[1] / cm; return w > 6.12 || h > 9 ? 'large' : 'regular'; };
const ageMonths = d => { const t = Date.parse(d); return Number.isFinite(t) ? (Date.now() - t) / (30.44 * 864e5) : null; };

function main() {
  const project = process.argv[2];
  if (!project) throw new Error('usage: node analyze.js "<project>"');
  const p = readJ(path.join(project, 'project.json'), {}), data = readJ(path.join(project, 'books.json'));
  if (!data) throw new Error('books.json is missing: run scan.js first');
  const f = p.filters || {};
  const mkt = data.market || 'us';

  // 1. A rank outside the book store is not a book sales rank: another department ("Office Products": a spiral
  //    notebook from a stationery brand) or only a category rank ("#532 in Study Skills"). Such a book keeps its row,
  //    but it has no sales estimate and proves nothing.
  // 2. A product a KDP publisher cannot make (spiral-bound, stationery) is never a proof book and gets no KDP royalty.
  // 3. The same book listed twice (two ASINs, same title and author) counts once.
  const STORE = /^(books|kindle store|audible|bücher|kindle-shop|livres|boutique kindle|libros|tienda kindle|libri|boeken|本|kindleストア)\b/i;
  const DEPT = /^(office products|toys|arts, crafts|home & kitchen|clothing|health & household|electronics|stationery|handmade|sports|beauty|baby|tools|pet supplies|grocery|cell phones|automotive|patio|industrial)/i;
  const raw = data.books.map(b => {
    b = { ...b };
    const cat = b.bsrCategory || '';
    if (b.bsr && cat && !STORE.test(cat)) {
      b.rankNote = DEPT.test(cat) ? `ranked in ${cat}, not in Books` : `only a category rank (#${Number(b.bsr).toLocaleString('en-US')} in ${cat}): no overall sales rank yet`;
      b.subRanks = [`#${Number(b.bsr).toLocaleString('en-US')} ${cat}`, b.subRanks].filter(Boolean).join(' | '); b.bsr = null;
    }
    const spiral = /spiral/i.test(b.format || '') || (!b.format && /spiral|notepad|sticky notes/i.test(b.title || ''));
    if (DEPT.test(cat) || spiral) b.notKdp = spiral ? 'spiral-bound: KDP cannot print it' : `a ${cat} product, not a book`;
    return b;
  });
  // The same book listed twice counts once: same title and the same author (two ASINs: paperback and hardcover, or a
  // sponsored row and its organic row). A row with no author shown is the same book as its namesake. Two different
  // authors with the same plain title ("Prayer Journal for Women") stay two books.
  const tn = b => String(b.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), an = b => String(b.author || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const kept = [], byTitle = new Map(); let duplicates = 0;
  for (const b of raw) {
    const t = tn(b), list = t ? (byTitle.get(t) || byTitle.set(t, []).get(t)) : null;
    const k = list ? list.findIndex(o => !an(o) || !an(b) || an(o) === an(b)) : -1;
    if (k < 0) { if (list) list.push(b); kept.push(b); continue; }
    duplicates++;
    const o = list[k], keep = (b.bsr || Infinity) < (o.bsr || Infinity) ? b : o, other = keep === b ? o : b;
    keep.editions = (o.editions || 1) + 1;
    if (!keep.author) keep.author = other.author; if (keep.reviews == null) keep.reviews = other.reviews; if (keep.rating == null) keep.rating = other.rating;
    if (keep.sponsored && !other.sponsored) { keep.sponsored = false; keep.position = other.position; } // it is on the page without paying, too
    list[k] = keep; kept[kept.indexOf(o)] = keep;
  }
  let books = kept.sort((x, y) => (x.position || 0) - (y.position || 0)).map(b => {
    const fmt = /kindle|ebook/i.test(b.format) ? 'ebook' : /hardcover|gebunden|reli[ée]|tapa dura|rigida|ハードカバー|単行本/i.test(b.format) ? 'hardcover' : 'paperback';
    const day = salesPerDay(b.bsr, { marketId: mkt, format: b.format });
    const trim = fmt === 'ebook' ? null : trimOf(b.dimensions);
    // black-and-white ink is assumed: Amazon does not show the ink, and a colour interior earns much less per copy
    const roy = b.price && !b.notKdp ? (royalty({ format: fmt, price: b.price, pages: b.pageCount || 120, trim: trim || 'regular', mb: 1, market: mkt }) || {}).royalty ?? null : null;
    return { ...b, fmt, trim, salesDay: day == null ? null : +day.toFixed(2), salesMonth: day == null ? null : Math.round(day * 30),
      revenueMonth: day != null && b.price ? Math.round(day * 30 * b.price) : null,
      royaltyMonth: day != null && roy != null ? Math.round(day * 30 * Math.max(0, roy)) : null, ageMonths: ageMonths(b.published) };
  });
  const before = books.length;
  books = applyFilters(books, f);
  if (before !== books.length) S(`filters kept ${books.length}/${before} books`);

  // Amazon pads a search page with general bestsellers that are not the niche ("Jesus Calling" on a prayer-journal
  // search). They would fake a huge demand, so a book whose title shares fewer than half of the keyword's main words
  // is marked offTopic and left out of the score (only when enough on-topic books remain to judge the niche).
  const STOPW = new Set(['book', 'books', 'for', 'and', 'the', 'with', 'from', 'your', 'that']);
  const kws = String(data.keyword || p.keyword || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOPW.has(w));
  const stem = w => w.replace(/(ing|ers|er|es|s)$/, '').slice(0, 6);
  const need = Math.max(1, Math.ceil(kws.length / 2));
  for (const b of books) {
    const tw = new Set(String(b.title || '').toLowerCase().split(/[^a-z0-9]+/).map(stem));
    b.offTopic = kws.length ? kws.filter(w => tw.has(stem(w))).length < need : false;
  }
  const onTopic = books.filter(b => !b.sponsored && !b.offTopic);
  const useTopic = onTopic.length >= 10;
  if (!useTopic) for (const b of books) b.offTopic = false;
  const organic = useTopic ? onTopic : books.filter(b => !b.sponsored), top = organic.slice(0, 20), ranked = top.filter(b => b.bsr);
  // A rank that says hundreds of sales a month with almost no reviews, on a book older than two months, is a spike or
  // a mistake, not a market: it stays in the table with a warning and proves nothing.
  // 300 sales a month with 0–2 reviews, or 1,000 with under 10: readers who buy that much leave reviews. The row stays
  // in the table with a warning; it is never a proof book and its rank is left out of every number of the score.
  for (const b of books) if (b.bsr && (((b.salesMonth || 0) >= 300 && (b.reviews || 0) < 3) || ((b.salesMonth || 0) >= 1000 && (b.reviews || 0) < 10))) b.doubt = 'this rank means about ' + Number(b.salesMonth).toLocaleString('en-US') + ' sales a month with ' + (b.reviews || 0) + ' reviews: likely a short spike, not steady sales';
  const solid = b => !b.notKdp && !b.doubt; // a book a newcomer can copy the success of
  const doubtful = ranked.filter(b => b.doubt).length, sure = ranked.filter(b => !b.doubt); // ranks the score may trust
  const s = {
    keyword: data.keyword, market: mkt, duplicates: duplicates || undefined, notKdp: books.filter(b => b.notKdp).length || undefined, books: books.length, organic: organic.length, withBsr: sure.length, doubtful: doubtful || undefined,
    offTopic: books.filter(b => b.offTopic && !b.sponsored).length,
    medianBsr: (x => x == null ? x : Math.round(x))(median(sure.map(b => b.bsr))), bestBsr: sure.length ? Math.min(...sure.map(b => b.bsr)) : null,
    under100k: sure.filter(b => b.bsr <= 100000).length, under30k: sure.filter(b => b.bsr <= 30000).length,
    medianReviews: Math.round(median(top.map(b => b.reviews || 0)) ?? 0),
    // reviews of the books that actually sell (rank under 100k): what a newcomer has to match. Dead books with 0–3 reviews pull
    // the page median down and would make every quiet niche look wide open.
    sellerMedianReviews: (x => x == null ? null : Math.round(x))(median(sure.filter(b => b.bsr <= 100000).map(b => b.reviews || 0))), avgReviews: Math.round(avg(top.map(b => b.reviews || 0)) || 0),
    lowReviewSellers: ranked.filter(b => solid(b) && b.bsr <= 100000 && (b.reviews || 0) < 100).length,
    medianPrice: median(top.map(b => b.price).filter(x => x > 0)), freeBooks: top.filter(b => b.price === 0).length || undefined, avgRating: +(avg(top.map(b => b.rating)) || 0).toFixed(2),
    indieShare: ranked.length ? Math.round(100 * ranked.filter(b => b.indie).length / ranked.length) : null,
    newSellers: ranked.filter(b => solid(b) && b.bsr <= 100000 && b.ageMonths != null && b.ageMonths <= 12).length,
    newBooks: ranked.filter(b => b.ageMonths != null && b.ageMonths <= 12).length, // every ranked book published in the last 12 months

    sponsoredShare: books.length ? Math.round(100 * books.filter(b => b.sponsored).length / books.length) : 0,
    estSalesMonthTop20: Math.round(ranked.filter(b => !b.doubt).reduce((x, b) => x + (b.salesMonth || 0), 0)),
    estRevenueMonthTop20: Math.round(ranked.filter(b => !b.doubt).reduce((x, b) => x + (b.revenueMonth || 0), 0)),
  };

  // Score 0–100. A blue ocean needs BOTH: readers buying (demand) AND room for a new book (weak competition, proof
  // that books with few reviews already sell). High demand alone is a red ocean: the top is owned by books with
  // thousands of reviews. So competition weighs most, and two caps stop demand from carrying the score by itself.
  const selling = ranked.filter(b => solid(b) && b.bsr <= 100000);
  // new books (12 months or less) that sell without a pile of reviews: the clearest sign a newcomer can get in
  s.newLowReviewSellers = selling.filter(b => b.ageMonths != null && b.ageMonths <= 12 && (b.reviews || 0) < 300).length;
  const demand = clamp(s.under100k / Math.max(1, sure.length) * 100);
  // median reviews of the top 20: 30 or fewer = wide open (100), 1,500 or more = closed (0), log scale in between
  const lg = x => Math.log10(1 + x);
  s.reviewsToBeat = selling.length >= 2 ? Math.max(s.medianReviews || 0, s.sellerMedianReviews || 0) : (s.medianReviews || 0);
  const weak = clamp(100 * (1 - (lg(s.reviewsToBeat) - lg(30)) / (lg(1500) - lg(30))));
  const opening = clamp(s.lowReviewSellers * 15 + s.newLowReviewSellers * 8 + (s.indieShare || 0) * 0.15);
  const ads = clamp(100 - s.sponsoredShare * 2);
  s.scores = { demand: Math.round(demand), weakCompetition: Math.round(weak), opening: Math.round(opening), adPressure: Math.round(ads) };
  let score = 0.3 * demand + 0.35 * weak + 0.25 * opening + 0.1 * ads;
  const caps = [];
  if (s.lowReviewSellers < 3 || demand < 40) { if (score > 64) caps.push('no blue ocean without demand and at least 3 selling books under 100 reviews'); score = Math.min(score, 64); }
  if (weak < 50 && score > 64) { caps.push(`the typical top book already has ${s.medianReviews} reviews: there is room, but it is not an open field`); score = 64; }
  if ((s.medianReviews || 0) >= 1000 && s.lowReviewSellers < 3) { if (score > 44) caps.push('top books have 1,000+ reviews and almost no low-review book sells'); score = Math.min(score, 44); }
  if (!selling.length) { caps.push('no book a newcomer could make sells here today (none under sales rank 100,000): demand is not proven'); score = Math.min(score, 34); }
  s.proof = selling.length; // books that prove the niche: KDP-makeable, real overall rank under 100,000
  if (caps.length) s.scoreCaps = caps;
  s.nicheScore = Math.round(score);
  s.verdict = s.withBsr < 5 ? 'NOT ENOUGH DATA' : s.nicheScore >= 65 ? 'BLUE OCEAN — promising' : s.nicheScore >= 45 ? 'WORTH A LOOK — find an angle' : 'RED OCEAN — crowded or no demand';

  // books that prove the niche: selling well with few reviews
  s.winners = ranked.filter(b => solid(b) && b.bsr <= 150000).sort((a, b) => (a.reviews || 0) - (b.reviews || 0) || a.bsr - b.bsr).slice(0, 8)
    .map(b => ({ asin: b.asin, title: b.title, bsr: b.bsr, reviews: b.reviews, price: b.price, salesMonth: b.salesMonth, published: b.published }));

  const trims = ranked.filter(b => b.trim && !b.notKdp).map(b => b.trim);
  s.commonTrim = trims.length ? (trims.filter(t => t === 'large').length * 2 >= trims.length ? 'large' : 'regular') : null;
  // Phrases of 2–4 words that at least two ranked books use in their titles, best-selling first. Not search data:
  // it is what the sellers chose to put in front of the reader, a fair source for the keyword boxes.
  {
    const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'for', 'to', 'of', 'in', 'on', 'with', 'your', 'you', 'by', 'at', 'from', 'that', 'this', 'is', 'it', 'how']);
    const grams = new Map();
    for (const b of ranked) {
      const seen = new Set();
      // a phrase never runs across punctuation: "Students: Undated" is two ideas, not the phrase "students undated"
      for (const part of String(b.title || '').toLowerCase().split(/[^a-z0-9&' -]+|\s[-–—]\s/)) { const w = part.split(/\s+/).filter(Boolean);
      for (let n = 4; n >= 2; n--) for (let i = 0; i + n <= w.length; i++) {
        const g = w.slice(i, i + n); if (STOP.has(g[0]) || STOP.has(g[n - 1])) continue;
        const k = g.join(' '); if (seen.has(k)) continue; seen.add(k);
        const e = grams.get(k) || { phrase: k, books: 0, sales: 0, words: n }; e.books++; e.sales += b.salesMonth || 0; grams.set(k, e);
      } }
    }
    const picked = [];
    for (const e of [...grams.values()].filter(e => e.books >= 2).sort((x, y) => y.sales * (1 + 0.5 * (y.words - 2)) - x.sales * (1 + 0.5 * (x.words - 2)))) {
      const ws = e.phrase.split(' ').filter(x => !STOP.has(x));
      if (!/^[a-z0-9' -]+$/.test(e.phrase) || picked.some(q => { const qs = new Set(q.phrase.split(' ')); return ws.filter(x => qs.has(x)).length * 2 >= ws.length; })) continue; // new words, not the same phrase again
      picked.push(e); if (picked.length >= 12) break;
    }
    s.titlePhrases = picked;
  }
  s.filters = f;
  writeJ(path.join(project, 'analysis.json'), { summary: s, books });
  fs.writeFileSync(path.join(project, 'analysis.csv'), toCsv(books, ['position', 'asin', 'title', 'author', 'fmt', 'price', 'rating', 'reviews', 'bsr', 'salesDay', 'salesMonth', 'revenueMonth', 'royaltyMonth', 'published', 'pageCount', 'indie', 'sponsored', 'url']));
  S(`DONE score ${s.nicheScore}/100 (${s.verdict}) · median BSR ${s.medianBsr ?? '–'} · median reviews ${s.medianReviews ?? '–'} · ${s.under100k}/${s.withBsr} under 100k · ~${s.estSalesMonthTop20} sales/month across the ${s.withBsr} ranked books` + (doubtful ? ` · ${doubtful} doubtful rank${doubtful > 1 ? 's' : ''} left out (many sales, almost no reviews)` : '') + (duplicates ? ` · ${duplicates} duplicate listing${duplicates > 1 ? 's' : ''} merged` : ''));
}

if (require.main === module) try { main(); } catch (e) { S('ERROR ' + e.message); process.exitCode = 1; }
module.exports = { applyFilters };
