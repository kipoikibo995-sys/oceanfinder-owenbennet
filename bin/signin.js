#!/usr/bin/env node
// "Sign in to sites": the sites that only show their results to signed-in visitors. The customer picks one (or all)
// in the office; its sign-in page opens as a tab of the team's Chrome window; they sign in there themselves (the team
// never types a password). The window's profile is kept, so the team stays signed in on the next researches, and
// ~/.oceanfinder/signin.json remembers which sites are done.
//   node signin.js --list            JSON: [{id, name, why, state: "in" | "opened" | "no", at}]
//   node signin.js all               open every site that is not signed in yet
//   node signin.js pinterest,quora   open these
const fs = require('fs'), path = require('path');
if (process.argv[2] === '--list') process.env.OCEANFINDER_LOG = '0'; // the office asks every few seconds: not worth a log line
const { HOME, launch, sleep, say, readJ, writeJ } = require('../engine/common');
const SITES = [
  { id: 'pinterest', name: 'Pinterest', why: 'what people save: coloring, planners, journals, crafts', url: 'https://www.pinterest.com/login/' },
  { id: 'etsy', name: 'Etsy', why: 'printables and planners that sell, bestseller badges', url: 'https://www.etsy.com/signin' },
  { id: 'quora', name: 'Quora', why: 'the questions people ask about the topic', url: 'https://www.quora.com/' },
  { id: 'goodreads', name: 'Goodreads', why: 'reader ratings, lists and genres', url: 'https://www.goodreads.com/user/sign_in' },
  { id: 'gumroad', name: 'Gumroad', why: 'guides and workbooks sold directly', url: 'https://gumroad.com/login' },
  { id: 'storygraph', name: 'The StoryGraph', why: 'reader taste for novels', url: 'https://app.thestorygraph.com/users/sign_in' },
  { id: 'tiktok', name: 'TikTok', why: 'BookTok and viral topics', url: 'https://www.tiktok.com/login' },
];
const FILE = path.join(HOME, 'signin.json');
const state = () => readJ(FILE, {}) || {};
const mark = (id, patch) => { const s = state(); s[id] = { ...(s[id] || {}), ...patch, at: new Date().toISOString() }; try { fs.mkdirSync(HOME, { recursive: true }); writeJ(FILE, s); } catch {} };
const LOGIN = /log-?in|sign-?_?in|\/signup|\/auth/i;
// signed in = the tab has left the sign-in page and shows no password box any more
const signedIn = async page => { try { if (LOGIN.test(new URL(page.url()).pathname)) return false; return (await page.locator('input[type="password"]:visible').count()) === 0; } catch { return false; } };

const arg = process.argv[2] || 'all';
if (arg === '--list') {
  const s = state(), c = readJ(path.join(HOME, 'chrome.json'), {}) || {}, chrome = !!c.connected && Date.now() - new Date(c.at || 0).getTime() < 30 * 864e5;
  console.log(JSON.stringify(SITES.map(x => ({ chrome, id: x.id, name: x.name, why: x.why, state: s[x.id] && s[x.id].signedIn ? 'in' : s[x.id] && s[x.id].opened ? 'opened' : 'no', at: (s[x.id] || {}).at }))));
} else (async () => {
  const s = state(), want = arg === 'all' ? SITES.filter(x => !(s[x.id] && s[x.id].signedIn)) : SITES.filter(x => arg.split(',').includes(x.id));
  if (!want.length) { say('signin', 'DONE nothing to open: every site is signed in already'); return; }
  const ctx = await launch({ headless: false, incognito: false }), open = [];
  for (const x of want) {
    const page = await ctx.newPage();
    await page.goto(x.url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    say('signin', `${x.name}: tab open`); mark(x.id, { opened: true });
    open.push({ x, page, ok: 0 });
    await sleep(1500); // one tab after the other, not a burst
  }
  say('signin', `${open.length} tab${open.length > 1 ? 's' : ''} open: sign in on each one. The team remembers it.`);
  // watch for up to 15 minutes: a tab that has left its sign-in page is remembered as signed in
  for (let i = 0; i < 225 && open.some(o => !o.done && !o.page.isClosed()); i++) {
    await sleep(4000);
    for (const o of open) {
      if (o.done || o.page.isClosed()) continue;
      o.ok = (await signedIn(o.page)) ? o.ok + 1 : 0;
      if (o.ok >= 2) { o.done = true; mark(o.x.id, { signedIn: true }); say('signin', `${o.x.name}: signed in, remembered`); }
    }
  }
  for (const o of open) if (!o.done) mark(o.x.id, { opened: false }); // the tab was closed or time ran out: not signed in, say so
  say('signin', `DONE ${open.filter(o => o.done).length} of ${open.length} signed in`);
  process.exit(0); // the window and its tabs stay open
})().catch(e => { say('signin', 'ERROR ' + e.message.split('\n')[0]); process.exitCode = 1; });
