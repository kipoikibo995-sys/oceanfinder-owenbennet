#!/usr/bin/env node
// Book Maker: turns <project>/book.json (what the Book Maker teammate decided) into a link that opens the
// Book Makers web page with the book already filled in, and opens it in the customer's browser.
// The customer looks at the preview, changes what they like and presses Download themselves.
//   node bookmaker.js "<project>"            build the link and open it
//   node bookmaker.js "<project>" --no-open  build the link only
//   node bookmaker.js --left                 how many books are left
//   node bookmaker.js --key "<upgrade key>"   turn on an upgrade: Pro (20 books) or Unlimited
// OceanFinder includes 3 books; the Pro upgrade makes it 20, the Unlimited upgrade removes the limit.
// A book is one kind of book for one niche: opening it again after a change is free.
// book.json: { "kind": "logbook|journal|puzzle|coloring|workbook|activity", "title": "...", "author": "...", ...options of that kind }
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process');
const { readJ, writeJ, say, HOME } = require('./common');

const USED = path.join(HOME, 'books.json'), LICENSE = path.join(HOME, 'license.json');
const used = () => { const u = readJ(USED, []); return Array.isArray(u) ? u : []; };
// Upgrade keys: one per plan, shown on that upgrade's download page. Only the SHA-256 of each key is kept here.
const PLANS = {
  '293704a5e22d50e0dee9f95ad6d404e8b8a73f127465be53ae635d39925eb025': { name: 'Pro', limit: 20 },
  '77bcf46f633442fa284f9a5d9ab68cc283ed0789250754c148bdcc543a947df8': { name: 'Unlimited', limit: Infinity },
};
const planOfKey = k => PLANS[crypto.createHash('sha256').update(String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex')];
const keys = () => { const l = readJ(LICENSE, {}); return Array.isArray(l && l.keys) ? l.keys : []; };
const plan = () => keys().map(planOfKey).filter(Boolean).reduce((a, b) => b.limit > a.limit ? b : a, { name: '', limit: 3 });
const PLAN = plan(), LIMIT = PLAN.limit, BOOKS = PLAN.name ? `books (${PLAN.name})` : 'included books';
const left = () => LIMIT === Infinity ? 'LEFT unlimited (Unlimited)' : `LEFT ${Math.max(0, LIMIT - used().length)} of ${LIMIT}${PLAN.name ? ' (' + PLAN.name + ')' : ''}`;
if (process.argv.includes('--left')) { say('book', left()); process.exit(0); }
if (process.argv.includes('--key')) {
  const k = String(process.argv[process.argv.indexOf('--key') + 1] || '').trim(), p = planOfKey(k);
  if (!p) { say('book', 'KEY ERROR this is not a valid upgrade key. Copy it again from your upgrade download page, with every letter and number.'); process.exit(1); }
  const all = keys(); if (!all.some(x => planOfKey(x) === p)) all.push(k.toUpperCase());
  try { fs.mkdirSync(HOME, { recursive: true }); writeJ(LICENSE, { keys: all }); } catch (e) { say('book', 'KEY ERROR could not save the key: ' + e.message); process.exit(1); }
  const now = plan(), n = used().length;
  say('book', `KEY OK ${p.name} is on${now !== p ? ' (you already have ' + now.name + ', which is higher)' : ''}: ${now.limit === Infinity ? 'no limit on books' : now.limit + ' books, ' + Math.max(0, now.limit - n) + ' left'}`);
  process.exit(0);
}

const SITE = (process.env.OCEANFINDER_BOOKMAKERS_URL || 'https://oceanfindergit.kojilaunch.com').replace(/\/+$/, '');
const EVERY = ['title', 'subtitle', 'author', 'year', 'about', 'alsoBy', 'howTo', 'trim'];
// the options each page reads from its address (README of the Book Makers, "Open a book already filled in")
const KINDS = {
  logbook: { name: 'log book', keys: ['preset', 'fields', 'columns', 'pages', 'rows'], need: ['columns'] },
  journal: { name: 'journal or planner', keys: ['preset', 'style', 'prompts', 'spacing', 'weekStart', 'dateLine', 'pages'], need: ['style'] },
  puzzle: { name: 'puzzle book', keys: ['type', 'difficulty', 'count', 'lists', 'seed'], need: ['type'] },
  coloring: { name: 'coloring book', keys: ['source', 'level', 'count', 'sides', 'border', 'numbers', 'seed'], need: ['source'] },
  workbook: { name: 'kids workbook', keys: ['type', 'size', 'each', 'case', 'upto', 'words', 'level', 'count', 'answers', 'seed'], need: ['type'] },
  activity: { name: 'kids activity book', keys: ['activities', 'level', 'count', 'lists', 'answers', 'seed'], need: [] },
};
const LIST = { fields: ';', columns: ';', prompts: ';', lists: ';', alsoBy: ';', about: '|', howTo: '|', words: ', ', activities: ',' };
const MAX = 12000; // longer addresses are refused by the site's host

const fail = m => { say('book', 'ERROR ' + m); process.exit(1); };
const project = process.argv[2], noOpen = process.argv.includes('--no-open');
if (!project || !fs.existsSync(project)) fail('give the project folder');
const spec = readJ(path.join(project, 'book.json'), null);
if (!spec) fail('book.json is missing or is not valid JSON');
const kind = KINDS[spec.kind];
if (!kind) fail(`"kind" must be one of: ${Object.keys(KINDS).join(', ')}`);
if (!String(spec.title || '').trim()) fail('"title" is missing');
for (const k of kind.need) if (spec[k] == null || spec[k] === '' || (Array.isArray(spec[k]) && !spec[k].length)) fail(`"${k}" is missing for a ${kind.name}`);

// the included books: a new niche or a new kind takes one; the same book again does not
const key = path.resolve(project).toLowerCase() + '|' + spec.kind, books = used(), isNew = !books.some(b => b.key === key);
if (isNew && books.length >= LIMIT) { say('book', `LIMIT all ${LIMIT} ${BOOKS} are used (${books.map(b => '"' + b.title + '"').join(', ')}). Nothing was opened.`); process.exit(3); }

const warnings = [], q = [];
const allowed = new Set([...EVERY, ...kind.keys]);
for (const [k, v0] of Object.entries(spec)) {
  if (k === 'kind' || v0 == null || v0 === '') continue;
  if (!allowed.has(k)) { warnings.push(`"${k}" is not an option of a ${kind.name}: left out`); continue; }
  let v = v0;
  if (Array.isArray(v)) {
    const sep = LIST[k] || ';';
    v = v.map(s => String(s).trim()).filter(Boolean);
    // the separator inside one item would split it in two on the page
    if (sep.trim() === ';' || sep.trim() === '|') v = v.map(s => s.split(sep.trim()).join(sep.trim() === ';' ? ',' : '/'));
    v = v.join(sep);
  } else if (typeof v === 'boolean') v = v ? '1' : '0';
  q.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v).trim()));
}
if (!spec.author) warnings.push('no author name: the copyright line will have no name');
const url = `${SITE}/${spec.kind}/index.html?${q.join('&')}`;
if (url.length > MAX) fail(`the book is too long for a link (${url.length} characters, ${MAX} at most): use fewer or shorter word lists; the customer can add the rest on the page`);

// A small page in the project that sends the browser on: a link with "&" in it cannot be handed to Windows directly.
const page = path.join(project, 'Open book maker.html');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><title>Opening the book maker…</title>
<body style="font:16px system-ui;margin:40px"><p>Opening the book maker for <b>${esc(spec.title)}</b>…</p>
<p><a id="go" href="${esc(url)}">Click here if it does not open</a></p>
<script>location.replace(document.getElementById('go').href);</script></body>\n`);
fs.writeFileSync(path.join(project, 'book-link.txt'), url + '\n');

if (isNew) { books.push({ key, kind: spec.kind, title: String(spec.title).slice(0, 120), at: new Date().toISOString() }); try { fs.mkdirSync(HOME, { recursive: true }); writeJ(USED, books); } catch (e) { say('book', 'WARNING could not save the book count: ' + e.message); } }
say('book', (LIMIT === Infinity ? `USED ${books.length} books (Unlimited: no limit)` : `USED ${books.length} of ${LIMIT} ${BOOKS}`) + (isNew ? '' : ' (this book was already counted)'));
for (const w of warnings) say('book', 'WARNING ' + w);
say('book', `LINK ${url}`);
if (noOpen) { say('book', `DONE ${kind.name} · not opened`); process.exit(0); }
const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', page]] : process.platform === 'darwin' ? ['open', [page]] : ['xdg-open', [page]];
try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' }).unref(); say('book', `DONE ${kind.name} · opened in the browser`); }
catch (e) { say('book', `DONE ${kind.name} · could not open the browser (${e.message}): give the customer the link`); }
