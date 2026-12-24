// Shared helpers: marketplaces, folders, browser launch, JSON files, CSV.
const fs = require('fs'), path = require('path'), os = require('os');

const HOME = process.env.OCEANFINDER_HOME || path.join(os.homedir(), '.oceanfinder');
const CONFIG = path.join(HOME, 'config.json');
const DEFAULT_STUDIO = path.join(os.homedir(), 'Documents', 'OceanFinder');

// The reports folder can have been moved by setup, because this computer would not let the team save in the old one
// (bin/setup.js, bin/studio.js). A Claude window that was opened in the old folder still hands out paths inside it:
// they mean the same place in the new folder. Done first, so every tool and the activity log see the real folder.
(function movedStudio() {
  try {
    const m = JSON.parse(fs.readFileSync(CONFIG, 'utf8')).moved;
    if (!m || !m.from || !m.to) return;
    const low = s => (process.platform === 'win32' ? s.toLowerCase() : s), from = path.resolve(m.from);
    const fix = p => {
      if (typeof p !== 'string' || !path.isAbsolute(p)) return p;
      const a = path.resolve(p);
      return low(a) === low(from) || low(a).startsWith(low(from) + path.sep) ? path.join(m.to, a.slice(from.length)) : p;
    };
    process.argv = process.argv.map((a, i) => (i < 2 ? a : fix(a)));
    if (process.env.OCEANFINDER_STUDIO) process.env.OCEANFINDER_STUDIO = fix(process.env.OCEANFINDER_STUDIO);
  } catch {}
})();

// Activity log: every engine command (what was run, what it printed, how it ended, how long it took) goes to
// ~/.oceanfinder/logs/YYYY-MM-DD.log, so a research that went wrong can be checked afterwards. Kept 30 days.
// OCEANFINDER_LOG=0 turns it off. Logging must never break a command: every step is best effort.
const LOG_DIR = path.join(HOME, 'logs');
(function activityLog() {
  if (process.env.OCEANFINDER_LOG === '0' || !require.main) return;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const pad = n => String(n).padStart(2, '0'), now = () => new Date();
    const d0 = now(), day = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`, file = path.join(LOG_DIR, day + '.log');
    const name = path.basename(require.main.filename, '.js'), t0 = Date.now(), id = process.pid;
    const put = line => { try { fs.appendFileSync(file, `${pad(now().getHours())}:${pad(now().getMinutes())}:${pad(now().getSeconds())} [${name} ${id}] ${String(line).slice(0, 600)}\n`); } catch {} };
    put('START ' + process.argv.slice(2).map(a => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ').replace(/\bOF(PRO|UNL)-[A-Z0-9-]+/gi, 'OF$1-<key>'));
    for (const k of ['log', 'error', 'warn']) {
      const orig = console[k].bind(console);
      console[k] = (...a) => { orig(...a); for (const l of a.map(String).join(' ').split('\n').slice(0, 40)) if (l.trim()) put((k === 'log' ? '' : k.toUpperCase() + ' ') + l); };
    }
    process.on('uncaughtException', e => { put('CRASH ' + (e && e.stack || e)); console.error(e); process.exit(1); });
    process.on('exit', code => put(`END code=${code} ${((Date.now() - t0) / 1000).toFixed(1)}s`));
    // old days out (once per command is cheap: a handful of files)
    for (const f of fs.readdirSync(LOG_DIR)) if (/^\d{4}-\d{2}-\d{2}\.log$/.test(f) && Date.now() - new Date(f.slice(0, 10)).getTime() > 30 * 864e5) { try { fs.unlinkSync(path.join(LOG_DIR, f)); } catch {} }
  } catch {}
})();

// domain, currency, Books department node, sales-curve multiplier (US = 1)
const MARKETS = {
  us: { domain: 'www.amazon.com', cur: 'USD', sym: '$', books: 'stripbooks', kindle: 'digital-text', mult: 1 },
  uk: { domain: 'www.amazon.co.uk', cur: 'GBP', sym: '£', books: 'stripbooks', kindle: 'digital-text', mult: 0.28 },
  de: { domain: 'www.amazon.de', cur: 'EUR', sym: '€', books: 'stripbooks', kindle: 'digital-text', mult: 0.25 },
  fr: { domain: 'www.amazon.fr', cur: 'EUR', sym: '€', books: 'stripbooks', kindle: 'digital-text', mult: 0.12 },
  it: { domain: 'www.amazon.it', cur: 'EUR', sym: '€', books: 'stripbooks', kindle: 'digital-text', mult: 0.1 },
  es: { domain: 'www.amazon.es', cur: 'EUR', sym: '€', books: 'stripbooks', kindle: 'digital-text', mult: 0.1 },
  ca: { domain: 'www.amazon.ca', cur: 'CAD', sym: 'C$', psym: ['$', 'CAD'], books: 'stripbooks', kindle: 'digital-text', mult: 0.12 },
  au: { domain: 'www.amazon.com.au', cur: 'AUD', sym: 'A$', psym: ['$', 'AUD'], books: 'stripbooks', kindle: 'digital-text', mult: 0.06 },
  jp: { domain: 'www.amazon.co.jp', cur: 'JPY', sym: '¥', psym: ['¥', '￥', 'JPY'], books: 'stripbooks', kindle: 'digital-text', mult: 0.15 },
  nl: { domain: 'www.amazon.nl', cur: 'EUR', sym: '€', books: 'stripbooks', kindle: 'digital-text', mult: 0.04 },
};
// Marketplaces a customer may research: each one was scanned for real and its ranks, dates, pages and prices checked.
// The others stay in the table (their numbers are right) but are not offered until they pass the same check.
const READY = ['us', 'uk', 'de', 'fr', 'it', 'es', 'nl', 'ca', 'au']; // scanned and checked 2026-12-07; Japan (jp) is not: its pages and KDP rules are untested
const marketReady = id => READY.includes(String(id || 'us').toLowerCase()) || process.env.OCEANFINDER_ALL_MARKETS === '1';
// "15. März 2024", "15 mars 2024", "15 de marzo de 2024", "15 maart 2024", "2024/3/15" -> "2024-03-15" (English dates are left as they are)
const MONTHS = { jan: 1, ene: 1, gen: 1, feb: 2, fev: 2, 'fév': 2, mar: 3, 'mär': 3, mrt: 3, maa: 3, apr: 4, abr: 4, avr: 4, may: 5, mai: 5, mag: 5, mei: 5, jun: 6, giu: 6, jui: 6, jul: 7, lug: 7, aug: 8, ago: 8, 'aoû': 8, aou: 8, sep: 9, set: 9, oct: 10, okt: 10, ott: 10, nov: 11, dec: 12, dez: 12, dic: 12, 'déc': 12 };
function isoDate(s) {
  s = String(s || '').trim(); if (!s) return s;
  let m = /(\d{4})[\/年.-]\s?(\d{1,2})[\/月.-]\s?(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  m = /(\d{1,2})\.?\s+(?:de\s+)?([a-zà-ÿ]+)\.?\s+(?:de\s+)?(\d{4})/i.exec(s);
  if (m) { const w = m[2].toLowerCase(), mo = /^juil/.test(w) ? 7 : /^juin/.test(w) ? 6 : MONTHS[w.slice(0, 3)]; if (mo) return `${m[3]}-${String(mo).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`; }
  return s;
}
// a count shown on a page: "1,234", "1.234" (German), "1 234" (French), "(1.2K)" -> a whole number
function count(s) {
  s = String(s == null ? '' : s); const k = /([\d.,]+)\s*k\b/i.exec(s);
  if (k) return Math.round(parseFloat(k[1].replace(',', '.')) * 1000);
  const d = (s.match(/\d[\d.,\s\u00a0\u202f]*/) || [''])[0].replace(/\D/g, '');
  return d ? +d : null;
}
const market = id => MARKETS[(id || 'us').toLowerCase()] || (() => { throw new Error('unknown marketplace ' + id + ' (use ' + Object.keys(MARKETS).join(', ') + ')'); })();

const readJ = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJ = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2)); };
const say = (tag, msg) => console.log(`${tag}: ${msg}`);
const slug = s => String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'niche';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jitter = (a, b) => sleep(a + Math.random() * (b - a));

function studio() { return process.env.OCEANFINDER_STUDIO || readJ(CONFIG, {}).studio || DEFAULT_STUDIO; }

// "1,234" / "1.234" / "$12.99" / "12,99 €" -> number
function num(s) {
  if (s == null) return null;
  let t = String(s).replace(/[^\d.,]/g, '');
  if (!t) return null;
  if (/,\d{2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.'); else t = t.replace(/,/g, '');
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = parseFloat(t); return Number.isFinite(n) ? n : null;
}

function toCsv(rows, cols) {
  const esc = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '﻿' + [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n');
}

// The customer's own Chrome/Edge with OceanFinder's own profile (so Amazon sees a normal browser, cookies stay between runs).
/** Where Chrome or Edge is installed (for opening private windows for the customer). */
function browserExe() {
  const c = [process.env.OCEANFINDER_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  return c.filter(Boolean).find(f => fs.existsSync(f));
}

// The team's browser is a normal browser with its own kept profile (~/.oceanfinder/browser-profile): cookies, sign-ins
// and solved robot checks stay between runs, so sites that want a login or a captcha are asked only once.
// Several teammates work at the same time and Chrome allows one window per profile, so a teammate who finds the
// profile busy takes the next one (browser-profile-2, -3…), kept too. OCEANFINDER_INCOGNITO=1 = empty profile every time.
const MINE = new Set(); // profiles this process already has a window on, or found in use by a Chrome we did not start
function takeProfile() {
  for (let n = 1; n <= 8; n++) {
    const dir = path.join(HOME, 'browser-profile' + (n > 1 ? '-' + n : '')), lock = path.join(dir, '.oceanfinder-lock');
    fs.mkdirSync(dir, { recursive: true });
    const pid = +(() => { try { return fs.readFileSync(lock, 'utf8'); } catch { return 0; } })();
    if (MINE.has(dir)) continue;
    let busy = false; if (pid && pid !== process.pid) { try { process.kill(pid, 0); busy = true; } catch {} }
    if (busy) continue;
    try { fs.writeFileSync(lock, String(process.pid)); } catch {}
    MINE.add(dir);
    return { dir, free: () => { MINE.delete(dir); try { if (+fs.readFileSync(lock, 'utf8') === process.pid) fs.unlinkSync(lock); } catch {} } };
  }
  return null;
}
// The window is VISIBLE by default: the customer watches the team work (and can solve a robot check on the spot),
// and sites trust a real window more than a hidden one. OCEANFINDER_HEADLESS=1 hides it.
const HEADLESS = process.env.OCEANFINDER_HEADLESS === '1';
// The team's window stays where the customer left it (behind their work, or minimized): the team never pulls it to the
// front. OCEANFINDER_FRONT=1 brings back the old way (each tab comes forward while it is read).
const FRONT = process.env.OCEANFINDER_FRONT === '1';
// macOS puts Chrome in front of everything each time a tab OPENS, background tab or not. So on the Mac the team
// opens as few tabs as it can: a finished tab is not closed but emptied (about:blank) and the next job takes it
// over. A new tab opens only when no empty one is left. OCEANFINDER_REUSE_TABS=1/0 forces it on/off.
const REUSE = !FRONT && (process.env.OCEANFINDER_REUSE_TABS ? process.env.OCEANFINDER_REUSE_TABS === '1' : process.platform === 'darwin');
// ONE Chrome window for the whole team: every teammate works in a tab of its own, at the same time (Amazon in one tab,
// Pinterest in another, Google Trends in a third…). One window = one profile (a sign-in or a solved robot check serves
// everybody) and far less memory than a window per teammate. The first teammate starts Chrome, the others join it;
// the last one out closes it. Anything going wrong here falls back to a window of one's own (launchOwn).
const PORT = +process.env.OCEANFINDER_PORT || 9333;
const sharedUp = async () => { try { return (await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; } };
async function launchShared() {
  const { chromium } = require('playwright-core');
  let started = false;
  if (!(await sharedUp())) {
    const lock = path.join(HOME, 'browser.starting');
    try { if (Date.now() - fs.statSync(lock).mtimeMs > 30000) fs.unlinkSync(lock); } catch {}
    try { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); started = true; } catch {}
    if (started) {
      const exe = browserExe(), dir = path.join(HOME, 'browser-profile');
      if (!exe) { try { fs.unlinkSync(lock); } catch {} return null; }
      fs.mkdirSync(dir, { recursive: true });
      const flags = [`--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--lang=en-US', '--window-size=1400,950',
        '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank',
        // The window starts with ONE tab and a tab is added only when a teammate needs it, so the customer sees the team
        // arrive one by one (12 empty tabs at once looked like a fault). OCEANFINDER_SPARE_TABS=11 brings the old way back.
        ...(REUSE ? Array(Math.max(0, Math.min(20, +process.env.OCEANFINDER_SPARE_TABS || 0))).fill('about:blank') : [])];
      // macOS: "open -g" starts the team's Chrome BEHIND the customer's work (starting the program directly puts it in front)
      const app = process.platform === 'darwin' && !FRONT ? (exe.match(/^(.*\.app)\/Contents\/MacOS\//) || [])[1] : null;
      const cp = require('child_process');
      (app ? cp.spawn('open', ['-g', '-n', '-a', app, '--args', ...flags], { detached: true, stdio: 'ignore' }) : cp.spawn(exe, flags, { detached: true, stdio: 'ignore' })).on('error', () => {}).unref();
    }
    for (let i = 0; i < 40 && !(await sharedUp()); i++) await sleep(500);
    if (started) { try { fs.unlinkSync(lock); } catch {} }
    if (!(await sharedUp())) return null;
  }
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  if (process.platform === 'darwin') { try { require('child_process').spawn(process.execPath, [path.join(__dirname, 'frontlog.js')], { detached: true, stdio: 'ignore' }).unref(); } catch {} } // support: what was in front, when
  if (started) console.log('browser: started the team\'s Chrome window' + (REUSE ? ' (tabs are reused)' : ''));
  const ctx = browser.contexts()[0];
  if (!ctx) { await browser.close().catch(() => {}); return null; }
  await require('./human').install(ctx);
  const mine = new Set(), own = pg => {
    mine.add(pg); pg.on('close', () => mine.delete(pg));
    // REUSE: "closing" a tab hands it back empty for the next job instead of closing it
    if (REUSE && !pg.__reuse) { pg.__reuse = true; pg.close = async () => { mine.delete(pg); await pg.goto('about:blank', { timeout: 15000 }).catch(() => {}); }; }
    return pg;
  };
  // take over an empty tab a teammate left (teammates start in the same second: wait a random moment, mark it, check twice)
  const claim = async () => {
    await sleep(Math.random() * 1500);
    for (const pg of ctx.pages()) {
      if (pg.url() !== 'about:blank' || mine.has(pg)) continue;
      const mark = 'of' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      try {
        await pg.evaluate(m => { location.hash = m; }, mark);
        await sleep(300 + Math.random() * 300);
        if (!pg.url().endsWith('#' + mark)) continue;
        await sleep(300);
        if (pg.url().endsWith('#' + mark)) return pg;
      } catch {}
    }
    return null;
  };
  let blank = started && !REUSE ? ctx.pages().find(pg => pg.url() === 'about:blank') : null; // the tab Chrome opened with: the starter's first tab
  // A new tab opens in the BACKGROUND: the ordinary way brings the team's window in front of whatever the customer is
  // doing, every time. The tab is found again by a mark in its address (teammates open tabs in the same window).
  const quietPage = async () => {
    if (FRONT) return ctx.newPage();
    if (REUSE) { const free = await claim(); if (free) { console.log('browser: took over an empty tab'); return free; } console.log('browser: no empty tab, opening a new one'); }
    try {
      const mark = 'of' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const s = await browser.newBrowserCDPSession();
      const made = await s.send('Target.createTarget', { url: 'about:blank#' + mark, background: true });
      for (let i = 0; i < 50; i++) { const pg = ctx.pages().find(x => x.url().endsWith('#' + mark)); if (pg) { await s.detach().catch(() => {}); return pg; } await sleep(100); }
      // not found (seen on the Mac): never leave that empty tab behind
      console.log('browser: the background tab did not show up, closing it');
      await s.send('Target.closeTarget', { targetId: made.targetId }).catch(() => {});
      await s.detach().catch(() => {});
    } catch {}
    return ctx.newPage();
  };
  return {
    shared: true, own,
    pages: () => [...mine],
    newPage: async () => { if (blank && !blank.isClosed()) { const b = blank; blank = null; return own(b); } return own(await quietPage()); },
    waitForEvent: (n, o) => ctx.waitForEvent(n, o), // a new tab is NOT ours until the caller has checked it (own)
    addCookies: c => ctx.addCookies(c), addInitScript: f => ctx.addInitScript(f), on: () => {},
    close: async () => {
      // The window STAYS OPEN between teammates: closing it after every job made Chrome start again for the next one,
      // and each start put the window in front of the customer's work. An empty tab keeps it alive; a small helper
      // (reap.js) closes the window a few minutes after the last teammate left. OCEANFINDER_FRONT=1: the old way.
      const EMPTY = /^(about:blank(#.*)?|chrome:\/\/newtab\/?)$/;
      if (FRONT) {
        for (const pg of [...mine]) await pg.close().catch(() => {});
        if (!ctx.pages().some(pg => !EMPTY.test(pg.url()))) { try { await (await browser.newBrowserCDPSession()).send('Browser.close'); } catch {} }
      } else if (REUSE) {
        for (const pg of [...mine]) await pg.close().catch(() => {}); // emptied, kept for the next job
        try { require('child_process').spawn(process.execPath, [path.join(__dirname, 'reap.js')], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch {}
      } else {
        if (!ctx.pages().some(pg => !mine.has(pg))) await quietPage().catch(() => {});
        for (const pg of [...mine]) await pg.close().catch(() => {});
        try { require('child_process').spawn(process.execPath, [path.join(__dirname, 'reap.js')], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch {}
      }
      await browser.close().catch(() => {});
    },
  };
}
async function launch(o = {}) {
  const headless = o.headless === undefined ? HEADLESS : o.headless, incognito = o.incognito === undefined ? process.env.OCEANFINDER_INCOGNITO === '1' : o.incognito;
  if (!headless && !incognito && process.env.OCEANFINDER_SHARED !== '0') {
    try { const c = await launchShared(); if (c) return c; } catch {}
  }
  return launchOwn({ headless, incognito });
}
async function launchOwn({ headless = HEADLESS, incognito = process.env.OCEANFINDER_INCOGNITO === '1' } = {}) {
  const { chromium } = require('playwright-core');
  const tries = [];
  if (process.env.OCEANFINDER_CHROME) tries.push({ executablePath: process.env.OCEANFINDER_CHROME });
  tries.push({ channel: 'chrome' }, { channel: 'msedge' });
  for (const p of ['/opt/pw-browsers/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser']) if (fs.existsSync(p)) tries.push({ executablePath: p });
  let last;
  // A kept profile that turns out to be open in a Chrome window already (left from an earlier run): take the next one.
  for (let turn = 0; turn < 9; turn++) {
    const kept = incognito ? null : takeProfile();
    if (!kept) incognito = true;
    const dir = kept ? kept.dir : fs.mkdtempSync(path.join(os.tmpdir(), 'oceanfinder-private-'));
    fs.mkdirSync(dir, { recursive: true });
    const wipe = () => { if (kept) kept.free(); else { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch {} } };
    let inUse = false;
    for (const o of tries) {
      try {
        const ctx = await chromium.launchPersistentContext(dir, { headless, viewport: { width: 1366, height: 900 }, locale: 'en-US', ...o });
        ctx.on('close', () => setTimeout(wipe, 500));
        await require('./human').install(ctx);
        process.on('exit', wipe);
        return ctx;
      } catch (e) { last = e; if (/existing browser session|already in use/i.test(e.message)) { inUse = true; break; } }
    }
    if (kept && inUse) { try { fs.unlinkSync(path.join(dir, '.oceanfinder-lock')); } catch {} continue; } // stays in MINE: not tried again
    wipe();
    break;
  }
  throw new Error('No Chrome/Edge found. Install Google Chrome or set OCEANFINDER_CHROME. ' + (last && last.message.split('\n')[0]));
}

// Anti-spam pacing for Amazon. A site sees one visitor: pages one after the other in the same tab, a human pause
// between them, a longer rest every few pages, and never two bursts back to back (the end of the last Amazon job is
// remembered in ~/.oceanfinder/amazon-pace.json, the next job waits until 45 seconds have passed).
const PACE = path.join(HOME, 'amazon-pace.json');
async function amazonGate(tag = 'scan') {
  const last = (readJ(PACE, {}).last) || 0, wait = 45000 - (Date.now() - last);
  if (wait > 1000 && wait <= 45000) { say(tag, `resting ${Math.round(wait / 1000)} seconds before visiting Amazon again (anti-spam)`); await sleep(wait); }
}
const amazonDone = () => { try { writeJ(PACE, { last: Date.now() }); } catch {} };
/** Pause after page number k of a series: the hand keeps moving 2.5–6 s, and a 12–22 s rest every 8 pages. */
async function humanPause(page, k) {
  const H = require('./human');
  await H.wander(page, 2500 + Math.random() * 3500);
  if (k % 8 === 0) await H.wander(page, 12000 + Math.random() * 10000);
}
const SORRY = /sorry|something went wrong|tut uns leid|d[ée]sol[ée]|toutes nos excuses|une erreur|lo sentimos|spiacenti|ci dispiace|het spijt ons|申し訳/i; // "Tut uns Leid!", "Désolé", "Lo sentimos"…
const sorry = async page => SORRY.test(await page.title().catch(() => ''));

// Amazon showed a robot check page?
async function blocked(page) {
  if (await sorry(page)) return false; // Amazon's own error page ("Sorry", "Tut uns Leid"): it passes by itself, nothing to solve
  const t = (await page.title().catch(() => '')) + ' ' + (await page.content().catch(() => '')).slice(0, 20000);
  return /captcha|Robot Check|Enter the characters you see|api-services-support@amazon|Check the box to continue|I am human/i.test(t);
}

// A robot check is the ONE moment the team's window may come in front of the customer's work: only they can solve it.
// Tab forward, window out of the taskbar, then (Windows) the window itself: Windows does not let a background program
// take the front by asking Chrome, so the window is found by a mark in its title and raised with the system's own call.
async function toFront(page) {
  try {
    await page.bringToFront();
    const s = await page.context().newCDPSession(page);
    const { windowId, bounds } = await s.send('Browser.getWindowForTarget');
    if (bounds && bounds.windowState === 'minimized') await s.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
    await s.detach().catch(() => {});
    if (process.platform !== 'win32') return;
    const mark = 'OceanFinder ' + Date.now().toString(36), old = await page.title().catch(() => '');
    await page.evaluate(t => { document.title = t; }, mark + ' - ' + old).catch(() => {});
    await new Promise(r => setTimeout(r, 600));
    const ps = `Add-Type 'using System;using System.Runtime.InteropServices;public class OFW{[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);[DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr h,int c);[DllImport("user32.dll")]public static extern bool IsIconic(IntPtr h);[DllImport("user32.dll")]public static extern void keybd_event(byte k,byte s,uint f,UIntPtr e);}';` +
      `$p=Get-Process|Where-Object{$_.MainWindowTitle -like '${mark}*'}|Select-Object -First 1;if($p){$h=$p.MainWindowHandle;if([OFW]::IsIconic($h)){[void][OFW]::ShowWindow($h,9)};[OFW]::keybd_event(0x87,0,0,[UIntPtr]::Zero);[OFW]::keybd_event(0x87,0,2,[UIntPtr]::Zero);[void][OFW]::SetForegroundWindow($h)}`;
    await new Promise(r => require('child_process').execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 15000 }, () => r()));
    await page.evaluate(t => { document.title = t; }, old).catch(() => {});
  } catch (e) { /* the window stays where it is: the customer can still click it in the taskbar */ }
}

module.exports = { toFront, marketReady, isoDate, count, HOME, CONFIG, LOG_DIR, MARKETS, market, readJ, writeJ, say, slug, sleep, jitter, studio, num, toCsv, launch, HEADLESS, FRONT, REUSE, blocked, browserExe, amazonGate, amazonDone, humanPause, sorry };
