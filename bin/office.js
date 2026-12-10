#!/usr/bin/env node
// Starts the pixel office (KoJi) in the background if it isn't running, then opens it in the browser.
// usage: node office.js [--no-open]
const path = require('path'), http = require('http'), os = require('os');
const { spawn } = require('child_process');
const PORT = +(process.env.OCEANFINDER_OFFICE_PORT || 4849), URL = `http://localhost:${PORT}`;
const OFFICE = path.resolve(__dirname, '..', 'office', 'dist', 'server', 'index.js');

const up = () => new Promise(r => { const q = http.get(URL, res => { res.resume(); r(true); }); q.on('error', () => r(false)); q.setTimeout(1500, () => { q.destroy(); r(false); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
function open(url) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: process.platform === 'win32' }).unref(); } catch {}
}

// the office engine (KoJi) reads HABBLAUD_* variables: a computer that also runs another KoJi office must not
// pass its settings (Telegram bot, departments, language...) to this one
const CLEAN_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^HABBLAUD_/i.test(k)));

(async () => {
  if (!(await up())) {
    for (const d of ['projects', 'sessions']) require('fs').mkdirSync(path.join(os.homedir(), '.claude', d), { recursive: true });
    const child = spawn(process.execPath, [OFFICE], {
      detached: true, stdio: 'ignore', windowsHide: true,
      env: { ...CLEAN_ENV, PORT: String(PORT), HABBLAUD_PORT: String(PORT), HABBLAUD_LANG: 'en', HABBLAUD_MAIN_NAME: process.env.OCEANFINDER_DIRECTOR || 'Director', HABBLAUD_UPDATE_CHECK: '0', HABBLAUD_CODEX: '0', HABBLAUD_PTY: '1',
        HABBLAUD_DATA_DIR: path.join(os.homedir(), '.oceanfinder', 'office-data'),
        HABBLAUD_USAGE_DIR: path.join(os.homedir(), '.oceanfinder', 'office-data', 'usage'), // written by hooks/usage.ts in each Claude session
        OCEANFINDER_STUDIO: require('./studio').current().path, OCEANFINDER_APP: path.resolve(__dirname, '..') },
    });
    child.unref();
    for (let i = 0; i < 40 && !(await up()); i++) await sleep(250);
  }
  if (!(await up())) { console.log('office: ERROR could not start the office at ' + URL); process.exit(1); }
  if (!process.argv.includes('--no-open')) open(URL);
  console.log('office: LIVE at ' + URL);
})();
