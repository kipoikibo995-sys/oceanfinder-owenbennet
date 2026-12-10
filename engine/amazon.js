// How the team walks through Amazon like a visitor: open the home page, choose the Books department, TYPE the words
// in the search box, click a book to open it. A link is only the fallback when the page does not offer the usual way.
const H = require('./human');
const { sleep, sorry } = require('./common');

function searchUrl(m, kw, page, format) {
  const u = new URL(`https://${m.domain}/s`);
  u.searchParams.set('k', kw);
  u.searchParams.set('i', format === 'kindle' ? m.kindle : m.books);
  if (page > 1) u.searchParams.set('page', page);
  return u.href;
}
const BOX = '#twotabsearchtextbox';

/** Amazon's "Click the button below to continue shopping" page: press the button, like anyone would. */
async function passContinue(page) {
  const b = page.locator('button:has-text("Continue shopping"), input[type="submit"][value*="Continue shopping" i]').first();
  if (await b.isVisible().catch(() => false)) { await H.click(page, b); await page.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {}); await sleep(1500); }
}

/** Amazon's error page ("Sorry! Something went wrong", "Tut uns Leid!"): rest a little, then click its own link back to
 *  the home page. Returns true when the page was that error page. */
async function passSorry(page, m) {
  if (!(await sorry(page))) return false;
  await sleep(H.rnd(6000, 11000));
  const link = page.locator('a[href*="cs_503_link"], a[href*="ref=cs_"], a[href="/"], a[href^="https://' + m.domain + '"]').first();
  if (await link.isVisible().catch(() => false)) { await H.click(page, link).catch(() => {}); await page.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {}); }
  else await page.goto(`https://${m.domain}/`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  await sleep(H.rnd(2500, 4500));
  return true;
}

/** Typed search. Returns 'typed' or 'link' (the fallback when the search box could not be used). */
async function search(page, m, keyword, format) {
  const alias = format === 'kindle' ? m.kindle : m.books;
  try {
    if (!(await page.locator(BOX).isVisible().catch(() => false))) {
      // The search is typed, not opened by a link: come back to the home page until its search box is there
      // (three tries, with a rest between them). Amazon's error page is left by its own link.
      for (let k = 0; k < 3; k++) {
        await page.goto(`https://${m.domain}/`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
        await passContinue(page);
        if (await passSorry(page, m)) await passContinue(page);
        if (await page.locator(BOX).isVisible().catch(() => false)) break;
        await sleep(H.rnd(8000, 14000) * (k + 1));
      }
    }
    if (await page.locator(BOX).isVisible().catch(() => false)) {
      await H.wander(page, H.rnd(1200, 2600), { scroll: false });
      // the department list is a real <select> under a styled label: hover the label, then choose "Books" in it
      await H.click(page, '#nav-search-dropdown-card, .nav-search-scope').catch(() => {});
      await page.keyboard.press('Escape').catch(() => {});
      await page.evaluate(v => { const s = document.querySelector('#searchDropdownBox'); if (!s) return; let o = [...s.options].find(o => o.value === v); if (!o) { o = [...s.options].find(o => o.value.startsWith(v)); if (o) o.value = v; } if (o) { s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); } }, 'search-alias=' + alias).catch(() => {});
      await sleep(H.rnd(300, 700));
      if (await H.typeInto(page, BOX, keyword)) {
        await passContinue(page);
        const u = page.url();
        if (/[?&]k=/.test(u) && u.includes('i=' + alias)) return 'typed';
      }
    }
  } catch {}
  await page.goto(searchUrl(m, keyword, 1, format), { waitUntil: 'domcontentloaded', timeout: 60000 });
  return 'link';
}

/** Next page of results: click "Next" at the bottom. */
async function nextPage(page, m, keyword, n, format) {
  const next = page.locator('a.s-pagination-next').first();
  try {
    if (await next.isVisible().catch(() => false)) {
      await Promise.all([page.waitForURL(u => /[?&]page=/.test(String(u)), { timeout: 30000 }), H.click(page, next)]);
      await sleep(H.rnd(900, 1600));
      return 'click';
    }
  } catch {}
  await page.goto(searchUrl(m, keyword, n, format), { waitUntil: 'domcontentloaded', timeout: 60000 });
  return 'link';
}

/** Open a book of the results page in its own tab by clicking its title (Ctrl+click). Returns the new tab. */
async function openFromResults(ctx, page, m, asin) {
  const link = page.locator(`div[data-asin="${asin}"] a:has(h2), div[data-asin="${asin}"] h2 a`).first();
  let tab = null;
  // REUSE (the Mac): no click that opens a new tab; the book opens in a tab the team already has
  if (!require('./common').REUSE && await link.count().catch(() => 0)) {
    const waiter = ctx.waitForEvent('page', { timeout: 9000 }).catch(() => null);
    const clicked = await H.click(page, link, { modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] }).catch(() => false);
    tab = clicked ? await waiter : null;
    // the team shares one window: a tab that just opened may be a teammate's — ours shows Amazon
    if (tab) { await tab.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {}); if (!tab.url().includes(new URL('https://' + m.domain).hostname.replace(/^www\./, ''))) tab = null; else if (ctx.own) ctx.own(tab); }
  }
  if (!tab) { tab = await ctx.newPage(); await tab.goto(`https://${m.domain}/dp/${asin}`, { waitUntil: 'domcontentloaded', timeout: 60000 }); }
  else await tab.waitForLoadState('domcontentloaded', { timeout: 60000 }).catch(() => {});
  if (require('./common').FRONT) await tab.bringToFront().catch(() => {}); // never pull the team's window over the customer's work
  return tab;
}

/** Open one book in the same tab without its link: type its Amazon number in the search box, click the result. */
async function openByNumber(page, m, asin) {
  try {
    if (!(await page.locator(BOX).isVisible().catch(() => false))) { await page.goto(`https://${m.domain}/`, { waitUntil: 'domcontentloaded', timeout: 60000 }); await passContinue(page); }
    if (await H.typeInto(page, BOX, asin)) {
      const link = page.locator(`div[data-asin="${asin}"] a:has(h2), div[data-asin="${asin}"] h2 a`).first();
      await link.waitFor({ timeout: 8000 }).catch(() => {});
      if (await link.count().catch(() => 0)) {
        await H.wander(page, H.rnd(800, 1800), { scroll: false });
        await Promise.all([page.waitForURL(u => String(u).includes(asin) && !/\/s\?/.test(String(u)), { timeout: 30000 }), H.click(page, link)]);
        return 'typed';
      }
    }
  } catch {}
  await page.goto(`https://${m.domain}/dp/${asin}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  return 'link';
}

module.exports = { searchUrl, search, nextPage, openFromResults, openByNumber, passContinue, passSorry };
