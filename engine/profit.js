#!/usr/bin/env node
// KDP Profit Calculator (amazon.com, USD). Approximate KDP rates; always confirm in KDP's own calculator before publishing.
//   node profit.js --format paperback --pages 120 --price 9.99 [--ink bw|standard|premium] [--trim regular|large] [--bsr 50000]
//   node profit.js --format ebook --price 4.99 --mb 2 [--bsr 30000]
//   node profit.js --format hardcover --pages 200 --price 19.99
// Prints a JSON line after "profit:".
const { salesPerMonth } = require('./estimate');

// KDP's own tables per marketplace, in that marketplace's currency (KDP help pages "Paperback printing cost",
// "Hardcover printing cost", "Paperback royalty", "eBook list price requirements", "Digital book pricing"; read 2026-12-07).
// [regular trim, large trim]; large = wider than 6.12 in or taller than 9 in. fix = flat cost up to 108 pages (premium: up to 40);
// run = [fixed, per page regular, per page large] above that. hc null = KDP prints no hardcover there. thr = list price from
// which the royalty is 60% (below it 50%). e70 = eBook list prices that get 70%; mb = delivery cost per MB.
const EU = { pb: { bwFix: [2.05, 2.48], bw: [0.75, 0.012, 0.016], std: [0.75, 0.024, 0.035], premFix: [2.85, 3.61], prem: [0.75, 0.0525, 0.0715] },
  hc: { bwFix: [5.95, 6.35], bw: [4.65, 0.012, 0.016], prem: [4.65, 0.057, 0.072] }, thr: 9.99, e70: [2.69, 12.99], mb: 0.12 };
const KDP = {
  us: { pb: { bwFix: [2.30, 2.84], bw: [1.00, 0.012, 0.017], std: [1.00, 0.0255, 0.0402], premFix: [3.60, 4.20], prem: [1.00, 0.065, 0.08] },
    hc: { bwFix: [6.80, 7.49], bw: [5.65, 0.012, 0.017], prem: [5.65, 0.065, 0.08] }, thr: 9.99, e70: [2.99, 12.99], mb: 0.15 },
  uk: { pb: { bwFix: [1.93, 2.15], bw: [0.85, 0.010, 0.012], std: [0.85, 0.020, 0.027], premFix: [2.59, 3.24], prem: [0.85, 0.0435, 0.0598] },
    hc: { bwFix: [5.23, 5.45], bw: [4.15, 0.010, 0.012], prem: [4.15, 0.045, 0.060] }, thr: 7.99, e70: [1.77, 12.99], mb: 0.10 },
  de: EU, fr: EU, it: EU, es: EU, nl: EU,
  ca: { pb: { bwFix: [2.99, 3.53], bw: [1.26, 0.016, 0.021], std: [1.26, 0.037, 0.052], premFix: [4.66, 5.26], prem: [1.26, 0.085, 0.10] }, hc: null, thr: 13.99, e70: [2.99, 12.99], mb: 0.15 },
  au: { pb: { bwFix: [4.74, 5.28], bw: [2.42, 0.022, 0.027], std: null, premFix: [5.82, 6.42], prem: [2.42, 0.085, 0.10] }, hc: null, thr: 13.99, e70: [3.99, 15.99], mb: 0.15 },
  jp: { pb: { bwFix: [422, 530], bw: [206, 2, 3], std: [206, 3.5, 4.5], premFix: [475, 475], prem: [206, 4, 5] }, hc: null, thr: 1000, e70: [250, 1650], mb: 1 },
};
const kdp = m => KDP[String(m || 'us').toLowerCase()] || KDP.us;

/** Print cost per copy in the marketplace's currency, or null when KDP does not print that there (hardcover in CA/AU/JP,
 *  standard colour in AU). trim: regular (≤6.12x9") or large. */
function printCost({ format = 'paperback', pages = 100, ink = 'bw', trim = 'regular', market = 'us' }) {
  pages = Math.max(24, Math.round(pages));
  const k = kdp(market), L = trim === 'large' ? 1 : 0;
  if (format === 'hardcover') {
    const h = k.hc; if (!h) return null;
    if (ink === 'premium') return h.prem[0] + h.prem[1 + L] * pages;
    if (ink === 'standard') return k.pb.std ? h.bw[0] + k.pb.std[1 + L] * pages : null; // KDP lists no standard-colour hardcover: an estimate
    return pages <= 108 ? h.bwFix[L] : h.bw[0] + h.bw[1 + L] * pages;
  }
  const p = k.pb;
  if (ink === 'premium') return pages <= 40 ? p.premFix[L] : p.prem[0] + p.prem[1 + L] * pages;
  if (ink === 'standard') return !p.std ? null : pages <= 72 ? p.premFix[L] : p.std[0] + p.std[1 + L] * pages;
  return pages <= 108 ? p.bwFix[L] : p.bw[0] + p.bw[1 + L] * pages;
}

/** Royalty per sale in the marketplace's currency. Print: 60% of the list price (50% under the marketplace's threshold:
 *  $9.99, £7.99, €9.99, C$13.99, A$13.99, ¥1000) minus the print cost. eBook: 70% inside the marketplace's 70% price
 *  band minus delivery, otherwise 35%. Returns null when KDP does not print that format there. */
function royalty({ format = 'paperback', price, pages, ink, trim, mb = 1, market = 'us' }) {
  const k = kdp(market);
  if (format === 'ebook' || format === 'kindle') {
    const seventy = price >= k.e70[0] && price <= k.e70[1];
    return { rate: seventy ? 0.7 : 0.35, cost: seventy ? k.mb * mb : 0, royalty: seventy ? 0.7 * price - k.mb * mb : 0.35 * price };
  }
  const rate = price < k.thr ? 0.5 : 0.6, cost = printCost({ format, pages, ink, trim, market });
  if (cost == null) return null;
  return { rate, cost: +cost.toFixed(2), royalty: rate * price - cost, minPrice: +(cost / rate).toFixed(2) };
}

function calc(o) {
  const r = royalty(o);
  if (!r) return null; // KDP does not print this format in this marketplace
  const est = { marketId: o.market || 'us', format: o.format === 'ebook' ? 'kindle' : o.format };
  const out = { format: o.format, price: o.price, pages: o.pages, ink: o.ink || 'bw', trim: o.trim || 'regular', royaltyRate: r.rate,
    printCost: r.cost, royaltyPerSale: +r.royalty.toFixed(2), minListPrice: r.minPrice };
  if (o.bsr) {
    const m = salesPerMonth(o.bsr, est);
    out.bsr = o.bsr; out.salesPerMonth = +m.toFixed(1); out.royaltyPerMonth = +(m * r.royalty).toFixed(2);
  }
  // monthly earnings at a few typical BSRs, so the customer sees the curve
  out.byBsr = [1000, 5000, 10000, 30000, 50000, 100000, 200000, 500000].map(b => {
    const m = salesPerMonth(b, est);
    return { bsr: b, salesPerMonth: +m.toFixed(1), royaltyPerMonth: +(m * r.royalty).toFixed(2) };
  });
  return out;
}

module.exports = { printCost, royalty, calc };

// project mode: scenarios built from the niche's own median price and page count -> <project>/profit.json
function forProject(project) {
  const path = require('path'), { readJ, writeJ, market: mk } = require('./common');
  const a = readJ(path.join(project, 'analysis.json'));
  if (!a) throw new Error('analysis.json is missing: run analyze.js first');
  const market = ((a.summary && a.summary.market) || (readJ(path.join(project, 'project.json'), {}) || {}).market || 'us').toLowerCase(), sym = mk(market).sym, yen = market === 'jp';
  const med = (xs) => { const s = xs.filter(x => x).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
  const pb = a.books.filter(b => b.fmt === 'paperback' && !b.notKdp), eb = a.books.filter(b => b.fmt === 'ebook');
  const pages = Math.round((med(pb.map(b => b.pageCount)) || 120) / 10) * 10 || 120, pbPriced = pb.filter(b => b.price > 0).length, price0 = med(pb.map(b => b.price)) || (yen ? 1500 : 9.99), ePrice = med(eb.map(b => b.price)) || (yen ? 500 : 4.99);
  const round = x => yen ? Math.max(100, Math.round(x / 10) * 10) : Math.max(0.99, Math.round(x) - 0.01); // yen prices have no cents
  const up = yen ? 300 : 2, hcUp = yen ? 1200 : 8;
  const price = round(price0); // $13.36 on one book becomes $12.99: a price ends in .99
  const trim = (a.summary && a.summary.commonTrim) || 'regular', other = trim === 'large' ? 'regular' : 'large';
  const tn = t => t === 'large' ? 'large trim, e.g. 8.5 x 11' : 'regular trim, up to 6 x 9';
  const scenarios = [
    { label: `Paperback at niche median (${tn(trim)})`, format: 'paperback', price: +price.toFixed(2), pages, trim },
    { label: `Same book +${sym}${up}`, format: 'paperback', price: round(price + up), pages, trim },
    { label: `Paperback, ${tn(other)}`, format: 'paperback', price: +price.toFixed(2), pages, trim: other },
    { label: 'Same book, standard colour ink', format: 'paperback', price: +price.toFixed(2), pages, trim, ink: 'standard' },
    { label: 'Hardcover', format: 'hardcover', price: round(price + hcUp), pages, trim },
    { label: 'eBook', format: 'ebook', price: +ePrice.toFixed(2), mb: 2 },
  ].map(o => { const c = calc({ ...o, market }); return c && { label: o.label, ...c }; }).filter(Boolean); // formats KDP does not print in this marketplace are left out
  const recommend = { size: trim === 'large' ? '8.5 x 11 inches' : '6 x 9 inches', trim, pages, price: +price.toFixed(2), priceFrom: pbPriced, ink: 'black and white', royaltyPerSale: scenarios[0].royaltyPerSale };
  writeJ(path.join(project, 'profit.json'), { market, currency: mk(market).cur, medianPages: pages, trim, recommend, scenarios });
  console.log(`profit: DONE ${scenarios.length} scenarios (${market.toUpperCase()}: median paperback ${pages} pages at ${sym}${price}) -> profit.json`);
}
module.exports.forProject = forProject;

if (require.main === module) {
  if (process.argv[2] && !process.argv[2].startsWith('--')) { try { forProject(process.argv[2]); } catch (e) { console.log('profit: ERROR ' + e.message); process.exitCode = 1; } return; }
  const a = process.argv.slice(2), get = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const o = { format: get('format', 'paperback'), price: +get('price', 9.99), pages: +get('pages', 120), ink: get('ink', 'bw'), trim: get('trim', 'regular'), mb: +get('mb', 1), bsr: +get('bsr', 0) || null };
  console.log('profit: ' + JSON.stringify(calc(o)));
}
