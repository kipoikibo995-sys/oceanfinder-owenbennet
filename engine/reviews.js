#!/usr/bin/env node
// Review Auditor's tool: collects the reviews shown on the top competitors' Amazon pages into <project>/reviews.json.
//   node reviews.js "<project>" [--books 6]
// Picks the best-selling organic books from analysis.json (or books.json). The Review Auditor agent then reads reviews.json.
const path = require('path');
const { market, readJ, writeJ, say, jitter, launch, blocked, amazonGate, amazonDone, humanPause, sorry } = require('./common');
const S = m => say('reviews', m);

async function main() {
  const [project, ...rest] = process.argv.slice(2);
  if (!project) throw new Error('usage: node reviews.js "<project>" [--books N]');
  const i = rest.indexOf('--books'), n = i >= 0 ? +rest[i + 1] || 6 : 6;
  const p = readJ(path.join(project, 'project.json'), {}), m = market(p.market);
  const src = readJ(path.join(project, 'analysis.json')) || readJ(path.join(project, 'books.json'));
  if (!src) throw new Error('run scan.js (and analyze.js) first');
  // Amazon shows single reviews only to signed-in visitors ("Sign in to see customer reviews"). What everybody sees is
  // its "Customers say" summary, the topics and the star split, and only on books with enough reviews. So the books
  // with the MOST reviews are read (ads too: they are in this niche), and a book with under 20 is not worth a visit.
  const seenAsin = new Set();
  const pick = src.books.filter(b => !b.offTopic && (b.reviews || 0) >= 20 && !seenAsin.has(b.asin) && seenAsin.add(b.asin)).sort((a, b) => (b.reviews || 0) - (a.reviews || 0)).slice(0, Math.min(n, 5)); // 5 at most: each visit rests about a minute, and the teammate has 10 minutes
  if (!pick.length) {
    const most = Math.max(0, ...src.books.map(b => b.reviews || 0));
    writeJ(path.join(project, 'reviews.json'), { at: new Date().toISOString(), books: [], tooFew: most });
    S(`DONE 0 reviews · 0 Amazon review summaries from 0 books: no book here has 20 reviews or more (the most is ${most}), so Amazon has nothing to show yet -> reviews.json`);
    return;
  }

  await amazonGate('reviews');
  const ctx = await launch(), page = ctx.pages()[0] || await ctx.newPage();
  const out = [];
  try {
    for (const b of pick) {
      await require('./amazon').openByNumber(page, m, b.asin);
      await require('./human').wander(page, 1500 + Math.random() * 2000);
      if (await blocked(page)) { S('robot check: stopping here'); break; }
      if (await sorry(page)) { S('Amazon asks to slow down: stopping here'); break; }
      const reviews = await page.$$eval('[data-hook="review"]', rs => rs.map(r => ({
        stars: parseFloat((r.querySelector('[data-hook*="review-star-rating"] span, i[class*="a-star"] span')?.textContent || '').replace(',', '.')) || null,
        title: (r.querySelector('[data-hook="review-title"] span:not(.a-icon-alt), [data-hook="review-title"]')?.textContent || '').trim().replace(/^\d[.,]\d out of 5 stars\s*/, ''),
        text: (r.querySelector('[data-hook="review-body"]')?.textContent || '').trim().replace(/\s+/g, ' ').replace(/Read more$/, ''),
      })).filter(r => r.text));
      // Amazon hides single reviews from visitors who are not signed in ("Sign in to see customer reviews"). What it
      // still shows everybody: its own "Customers say" summary of the reviews, the topics readers mention (with how
      // many reviews mention each) and the star split. That is what the audit is built on when no review is visible.
      await page.evaluate(() => { const e = document.querySelector('#reviewsMedley, #customerReviews'); if (e) e.scrollIntoView(); }).catch(() => {});
      // the summary is loaded late, after the review area comes into view: wait for it (up to ~9 seconds), nudging the page
      for (let k = 0; k < 6; k++) {
        await page.waitForTimeout(1500);
        if (await page.evaluate(() => /customers say/i.test((document.querySelector('#reviewsMedley, #customerReviews') || {}).innerText || '')).catch(() => false)) break;
        await page.mouse.wheel(0, k % 2 ? -300 : 500).catch(() => {});
      }
      const say = await page.evaluate(() => {
        const e = document.querySelector('#reviewsMedley, #customerReviews'); if (!e) return null;
        const lines = e.innerText.split(/\n/).map(x => x.trim()).filter(Boolean), i = lines.findIndex(x => /^customers say$/i.test(x));
        const stars = {}; lines.forEach((x, k) => { const m = /^([1-5]) star$/i.exec(x); if (m && /^\d+%$/.test(lines[k + 1] || '')) stars[m[1]] = lines[k + 1]; });
        const topics = lines.map(x => /^(.{2,40})\((\d+)\)$/.exec(x)).filter(Boolean).map(m => ({ topic: m[1].trim(), mentions: +m[2] }));
        return { summary: i >= 0 ? lines[i + 1] : null, topics, stars };
      }).catch(() => null);
      out.push({ asin: b.asin, title: b.title, bsr: b.bsr, rating: b.rating, reviewCount: b.reviews, customersSay: say && say.summary || undefined, topics: say && say.topics.length ? say.topics : undefined, stars: say && Object.keys(say.stars).length ? say.stars : undefined, reviews });
      S(`${b.asin} (${b.reviews} ratings): ${reviews.length ? reviews.length + ' reviews' : 'single reviews are for signed-in visitors only'}${say && say.summary ? ' · Amazon summary + ' + say.topics.length + ' topics' : say && Object.keys(say.stars).length ? ' · star split only' : ''}`);
      await humanPause(page, out.length);
    }
  } finally { amazonDone(); await ctx.close().catch(() => {}); }
  writeJ(path.join(project, 'reviews.json'), { at: new Date().toISOString(), books: out });
  S(`DONE ${out.reduce((x, b) => x + b.reviews.length, 0)} reviews · ${out.filter(b => b.customersSay).length} Amazon review summaries from ${out.length} books -> reviews.json`);
}

main().catch(e => { S('ERROR ' + e.message); process.exitCode = 1; });
