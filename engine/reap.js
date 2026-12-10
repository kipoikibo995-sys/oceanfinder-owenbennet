'use strict';
// Closes the team's Chrome window when nobody has used it for a few minutes. Started by every teammate as it leaves
// (common.js); a teammate still at work, or one that arrives meanwhile, keeps the window open.
const PORT = +process.env.OCEANFINDER_PORT || 9333, WAIT = +process.env.OCEANFINDER_REAP_MS || 240000;
const EMPTY = /^(about:blank(#.*)?|chrome:\/\/newtab\/?)$/;
const tabs = async () => (await (await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(3000) })).json()).filter(t => t.type === 'page');
const idle = async () => (await tabs()).every(t => EMPTY.test(t.url));
(async () => {
  await new Promise(r => setTimeout(r, WAIT));
  if (!(await idle())) return;
  await new Promise(r => setTimeout(r, 5000)); // a teammate may be opening its first page right now
  if (!(await idle())) return;
  const { chromium } = require('playwright-core');
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  try { await (await b.newBrowserCDPSession()).send('Browser.close'); } catch {}
  await b.close().catch(() => {});
})().catch(() => {}).finally(() => process.exit(0));
