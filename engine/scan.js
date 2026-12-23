#!/usr/bin/env node
// Market Scout's tool: reads Amazon search result pages (and each book's page) into <project>/books.json + books.csv.
//   node scan.js "<project>"                 uses project.json: keyword, market, pages, format, details
//   node scan.js "<project>" --pages 3       override the number of result pages
// Prints "scan: ..." progress lines and ends with "scan: DONE <n> books" or "scan: ERROR ...".
const path = require('path');
const { market, marketReady, isoDate, count, readJ, writeJ, say, jitter, num, toCsv, launch, HEADLESS, blocked, toFront, amazonGate, amazonDone, humanPause, sorry } = require('./common');
const H = require('./human'), A = require('./amazon');
const S = m => say('scan', m);

const searchUrl = A.searchUrl;

// one search page -> [{asin,title,author,url,price,rating,reviews,format,sponsored,position}]
const readResults = page => page.$$eval('div[data-component-type="s-search-result"][data-asin]', (cards) => cards.map(c => {
  const txt = sel => (c.querySelector(sel)?.textContent || '').trim();
  const title = txt('h2 span') || txt('h2');
  const link = c.querySelector('h2 a, a.a-link-normal.s-no-outline, a[href*="/dp/"]');
  const byline = [...c.querySelectorAll('.a-row.a-size-base.a-color-secondary, .a-row .a-size-base')].map(e => e.textContent.trim()).find(t => /^(by|von|de|di|par|door)\s/i.test(t)) || '';
  const rate = c.querySelector('i[class*="a-icon-star"] span, span[aria-label*="out of 5"]');
  const revEl = c.querySelector('a[href*="customerReviews"] span, span.s-underline-text, [aria-label$="ratings"]');
  const fmtEl = [...c.querySelectorAll('a.a-text-bold, span.a-text-bold, a.a-size-base.a-link-normal')].map(e => e.textContent.trim())
    .find(t => /paperback|hardcover|kindle|spiral|board book|audiobook|audible|taschenbuch|gebunden|broché|relié|poche|tapa blanda|tapa dura|copertina|ペーパーバック|単行本|ハードカバー/i.test(t)) || '';
  return {
    asin: c.getAttribute('data-asin'), title, author: byline.replace(/^(by|von|de|di|par|door)\s+/i, '').split('|')[0].trim(),
    url: link ? link.href.split('?')[0] : '',
    priceText: txt('.a-price:not(.a-text-price) .a-offscreen'),
    ratingText: rate ? (rate.getAttribute('aria-label') || rate.textContent) : '',
    reviewsText: revEl ? (revEl.getAttribute('aria-label') || revEl.textContent) : '',
    format: fmtEl, sponsored: !!c.querySelector('.puis-sponsored-label-text, [aria-label="Sponsored"], .s-sponsored-label-text'),
  };
}));

// a book's own page -> BSR, categories, publication date, pages, publisher, dimensions
const readDetails = page => page.evaluate(() => {
  const box = document.querySelector('#detailBulletsWrapper_feature_div, #detailBullets_feature_div, #productDetails_feature_div, #prodDetails') || document.body;
  const t = box.innerText.replace(/‎|‏/g, '');
  const pick = re => (re.exec(t) || [])[1]?.trim() || '';
  // Labels in English and in the marketplace's own language (de, fr, it, es, nl, jp): Amazon shows either.
  const RANK = /(Best ?Sellers Rank|Amazon Bestseller-Rang|Classement des meilleures ventes d.Amazon|Posizione nella classifica Bestseller di Amazon|Clasificaci[oó]n en los m[aá]s vendidos de Amazon|Plaats in bestsellerlijst|Amazon 売れ筋ランキング)/i;
  const at = t.search(RANK), seg = at >= 0 ? t.slice(at, at + 700) : t;
  let ranks = [...seg.matchAll(/(?:#|Nr\.|n[°º.])?\s?(\d[\d.,\s  ]*?)\s+(?:in|en|dans)\s+([^\n(#]+)/g)].map(m => ({ rank: m[1], cat: m[2].trim() }));
  if (!ranks.length) ranks = [...seg.matchAll(/([^\n\-–:：(]+?)\s*[-–]\s*([\d,]+)位/g)].map(m => ({ rank: m[2], cat: m[1].trim() })); // Japanese: "本 - 1,234位"
  const L = { date: 'Publication date|Erscheinungstermin|Date de publication|Data di pubblicazione|Fecha de publicaci[oó]n|Publicatiedatum|発売日',
    pub: 'Publisher|Herausgeber|[ÉE]diteur|Editore|Editorial|Uitgever|出版社', lang: 'Language|Sprache|Langue|Lingua|Idioma|Taal|言語',
    dim: 'Dimensions|Abmessungen|Dimensioni|Dimensiones|Afmetingen|寸法' };
  return {
    ranks,
    published: pick(new RegExp(`(?:${L.date})\\s*[:：\\n]\\s*([^\\n]+)`, 'i')) || pick(new RegExp(`(?:${L.pub})\\s*[:：\\n]\\s*[^\\n(]*\\(([^)]+)\\)`, 'i')),
    publisher: pick(new RegExp(`(?:${L.pub})\\s*[:：\\n]\\s*([^\\n(;]+)`, 'i')),
    pages: pick(/(\d[\d,.]*)\s*(?:pages|Seiten|pagine|p[aá]ginas|pagina's|ページ)/i),
    language: pick(new RegExp(`(?:${L.lang})\\s*[:：\\n]\\s*([^\\n]+)`, 'i')),
    dimensions: pick(new RegExp(`(?:${L.dim})\\s*[:：\\n]\\s*([^\\n]+)`, 'i')),
    sampleAvailable: !!document.querySelector('#litb-read-frame, #ebooksSitbLogo, #sitbLogo, [id*="read-sample"], #booksImageBlock_feature_div [data-action*="sitb"]'),
  };
});

async function main() {
  const [project, ...rest] = process.argv.slice(2);
  if (!project) throw new Error('usage: node scan.js "<project>" [--pages N] [--no-details]');
  const p = readJ(path.join(project, 'project.json'));
  if (!p || !p.keyword) throw new Error('project.json with a "keyword" is missing in ' + project);
  if (!marketReady(p.market)) throw new Error(`"${p.market}" is not supported yet: this version researches Amazon in the US, UK, Germany, France, Italy, Spain, the Netherlands, Canada and Australia. Start the research again on one of them.`);
  try { writeJ(path.join(project, 'timing.json'), { startedAt: new Date().toISOString(), pages: p.pages || 1, extras: (p.extras || []).length }); } catch {} // how long a research takes: stamped here, closed by report.js
  const m = market(p.market);
  const pi = rest.indexOf('--pages');
  const pages = Math.max(1, Math.min(10, pi >= 0 ? +rest[pi + 1] || 1 : (p.pages || 1)));
  const details = !rest.includes('--no-details') && p.details !== false;
  const maxDetails = p.maxDetails || (pages === 1 ? 20 : 48); // Quick (1 page) reads 20 book pages: enough for a score, fewer visits to Amazon

  S(`searching "${p.keyword}" on ${m.domain} (${pages} page${pages > 1 ? 's' : ''}, ${p.format || 'books'})`);
  await amazonGate('scan');
  const ctx = await launch();
  // Amazon shows prices in the visitor's local currency (e.g. VND when delivering to Vietnam): force the store's own currency
  await ctx.addCookies([{ name: 'i18n-prefs', value: m.cur, domain: '.' + m.domain.replace(/^www\./, ''), path: '/' }]);
  const page = ctx.pages()[0] || await ctx.newPage();
  const books = [], seen = new Set();
  const curOk = t => !t || (m.psym || [m.sym, m.cur]).some(x => t.includes(x));
  let detailsDone = 0, refused = 0, stopDetails = false;
  // one book: click its title on the results page (opens its own tab), read it with the hand moving, close the tab
  const readBook = async b => {
    let tab = null;
    try {
      tab = await A.openFromResults(ctx, page, m, b.asin);
      // Amazon's "Sorry" page = slow down: rest and ask once more; refused twice in a row = stop here, keep what we have
      if (await sorry(tab)) {
        S('Amazon asks to slow down: resting 40 seconds'); await tab.waitForTimeout(40000);
        await tab.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        if (await sorry(tab)) { if (++refused >= 2) { S(`Amazon keeps refusing: stopping book pages at ${detailsDone} (the data so far is kept)`); stopDetails = true; } return; }
      }
      refused = 0;
      if (await blocked(tab)) {
        if (HEADLESS) { S('robot check on a book page: stopping details here (search data is kept)'); stopDetails = true; return; }
        await toFront(tab);
        S('WAITING Amazon shows a robot check in the window that just came to the front: solve it there (waiting up to 5 minutes)');
        let ok = false; for (let i = 0; i < 150 && !ok; i++) { await tab.waitForTimeout(2000); ok = !(await blocked(tab)); }
        if (!ok) { S('robot check not solved: stopping details here (search data is kept)'); stopDetails = true; return; }
      }
      await H.wander(tab, 1500 + Math.random() * 2200);
      const d = await readDetails(tab);
      // The overall rank is the one "in Books" / "in Kindle Store". A new book may show only category ranks
      // ("#532 in Study Skills"): that is NOT a sales rank, reading it as one invents thousands of sales.
      const STORE = /^(books|kindle store|audible|bücher|kindle-shop|livres|boutique kindle|libros|tienda kindle|libri|boeken|本|kindleストア)\b/i;
      const first = d.ranks[0], main = first && STORE.test(first.cat) ? first : null;
      const subs = main ? d.ranks.slice(1) : d.ranks;
      Object.assign(b, {
        bsr: main ? count(main.rank) : null, bsrCategory: main ? main.cat : (first ? first.cat : ''),
        subRanks: subs.map(r => `#${r.rank} ${r.cat}`).join(' | '),
        published: isoDate(d.published), publisher: d.publisher, pageCount: count(d.pages), language: d.language, dimensions: d.dimensions,
        indie: /independently published|createspace|kindle direct/i.test(d.publisher) || !d.publisher,
      });
    } catch (e) { b.error = e.message.split('\n')[0]; }
    finally { if (tab) await tab.close().catch(() => {}); if (require('./common').FRONT) await page.bringToFront().catch(() => {}); }
  };
  try {
    for (let n = 1; n <= pages; n++) {
      const how = n === 1 ? await A.search(page, m, p.keyword, p.format) : await A.nextPage(page, m, p.keyword, n, p.format);
      if (n === 1) S(how === 'typed' ? 'typed the words in Amazon\'s search box' : 'the search box did not show after three tries: opened the search by its link (last resort)');
      if (await blocked(page)) {
        // window hidden: nobody can solve it. Window visible: wait for the customer to solve it right there, then go on.
        if (HEADLESS) throw new Error('Amazon showed a robot check. Run again without OCEANFINDER_HEADLESS=1 and solve it in the window that opens: the scan continues by itself.');
        await toFront(page);
        S('WAITING Amazon shows a robot check in the window that just came to the front: solve it there (waiting up to 5 minutes)');
        let ok = false;
        for (let i = 0; i < 150 && !ok; i++) { await page.waitForTimeout(2000); ok = !(await blocked(page)); }
        if (!ok) throw new Error('the robot check was not solved in 5 minutes. Start again and solve it in the window that opens.');
        if (!/[?&]k=/.test(page.url())) await page.goto(searchUrl(m, p.keyword, n, p.format), { waitUntil: 'domcontentloaded', timeout: 60000 });
      }
      await page.waitForSelector('div[data-component-type="s-search-result"]', { timeout: 20000 }).catch(() => {});
      let rows = await readResults(page);
      // Amazon sometimes answers a burst of visits with its "Sorry! Something went wrong!" page (no captcha, no results).
      // It passes by itself: wait and ask again instead of writing an empty scan that would look like "no demand".
      for (let t = 1; !rows.length && t <= 3 && await sorry(page); t++) {
        S(`Amazon is busy ("Sorry" page): trying again in ${t * 20} seconds (${t}/3)`);
        await page.waitForTimeout(t * 20000);
        if (n === 1 && await A.passSorry(page, m)) await A.search(page, m, p.keyword, p.format); // its own link back home, then the search typed again
        else await page.goto(searchUrl(m, p.keyword, n, p.format), { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.waitForSelector('div[data-component-type="s-search-result"]', { timeout: 20000 }).catch(() => {});
        rows = await readResults(page);
      }
      if (!rows.length && n === 1 && await sorry(page)) throw new Error('Amazon is refusing visits right now (too many scans in a short time). Nothing is wrong with your keyword: wait 10 minutes and start again.');
      const fresh = [];
      for (const r of rows) {
        if (!r.asin || seen.has(r.asin)) continue; seen.add(r.asin);
        if (!curOk(r.priceText)) throw new Error(`prices are not in ${m.cur} ("${r.priceText}"): Amazon ignored the currency setting, so the numbers would be wrong. Open ${m.domain} in the team's window once and set the currency to ${m.cur}.`);
        const b = { position: books.length + 1, page: n, asin: r.asin, title: r.title, author: r.author, url: r.url || `https://${m.domain}/dp/${r.asin}`,
          format: r.format || (p.format === 'kindle' ? 'Kindle' : ''), price: num(r.priceText), rating: parseFloat(((r.ratingText.match(/\d[.,]\d|\d/) || [])[0] || '').replace(',', '.')) || null,
          reviews: count(r.reviewsText) || 0, sponsored: r.sponsored };
        books.push(b); fresh.push(b);
      }
      S(`page ${n}: ${rows.length} results (${books.length} books so far)`);
      if (!rows.length) S(`no results on the page titled "${(await page.title().catch(() => '')).slice(0, 70)}": ${(await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 160)).catch(() => ''))}`);
      if (!rows.length) break;
      await H.wander(page, 2500 + Math.random() * 2500); // look at the page first, like a reader
      if (details && !stopDetails) {
        const todo = fresh.filter(b => !b.sponsored);
        for (const b of todo) {
          if (stopDetails || detailsDone >= maxDetails) break;
          await readBook(b); detailsDone++;
          if (detailsDone % 5 === 0) S(`book pages ${detailsDone} (page ${n})`);
          await humanPause(page, detailsDone);
        }
      }
    }
    if (details) S(`book pages ${detailsDone} read`);
  } finally { amazonDone(); await ctx.close().catch(() => {}); }

  writeJ(path.join(project, 'books.json'), { keyword: p.keyword, market: p.market || 'us', scannedAt: new Date().toISOString(), books });
  const cols = ['position', 'asin', 'title', 'author', 'format', 'price', 'rating', 'reviews', 'bsr', 'bsrCategory', 'published', 'pageCount', 'publisher', 'indie', 'sponsored', 'url'];
  require('fs').writeFileSync(path.join(project, 'books.csv'), toCsv(books, cols));
  S(`DONE ${books.length} books -> books.json`);
}

main().catch(e => { S('ERROR ' + e.message); process.exitCode = 1; });
