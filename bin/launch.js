#!/usr/bin/env node
// OceanFinder launcher core (called by START after Node + Claude Code exist).
// 1) install/refresh the plugin in Claude Code  2) tools (setup.js)  3) studio folder + permissions
// 4) start the office with the in-office terminal on  5) open it in the browser
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http');
const { spawn, execFileSync, spawnSync } = require('child_process');
const APP = path.resolve(__dirname, '..');
const CLAUDE = process.env.OCEANFINDER_CLAUDE || 'claude';
const studio = require('./studio');
let STUDIO = studio.current().path; // chosen by the customer in the office on first run (default Documents/OceanFinder)
const PORT = +(process.env.OCEANFINDER_OFFICE_PORT || 4849), URL = `http://localhost:${PORT}`;
const say = m => console.log('  ' + m);
// progress for the setup window: "@@ <percent>|<title>|<detail>" ("@@ done|..." / "@@ error|..." at the end)
const step = (pct, title, detail = '') => console.log(`@@ ${pct}|${title}|${detail}`);
// with shell:true arguments are not quoted: a path like C:\Users\John Smith\... would split in two
const quote = a => process.platform === 'win32' && /[\s&()^|<>]/.test(a) ? `"${a}"` : a;
const run = (args) => {
  const r = spawnSync(quote(CLAUDE), args.map(quote), { encoding: 'utf8', shell: process.platform === 'win32', windowsHide: true });
  if (r.status) say(`claude ${args.slice(0, 2).join(' ')}: ${String(r.stderr || r.stdout || '').trim().split('\n').pop()}`);
  return r;
};

function up() { return new Promise(r => { const q = http.get(URL, res => { res.resume(); r(true); }); q.on('error', () => r(false)); q.setTimeout(1500, () => { q.destroy(); r(false); }); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
function openUrl(u) {
  const c = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', u]] : process.platform === 'darwin' ? ['open', [u]] : ['xdg-open', [u]];
  try { spawn(c[0], c[1], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: process.platform === 'win32' }).unref(); } catch {}
}

// the office engine (KoJi) reads HABBLAUD_* variables: a computer that also runs another KoJi office must not
// pass its settings (Telegram bot, departments, language...) to this one
const CLEAN_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^HABBLAUD_/i.test(k)));

(async () => {
  // 1) plugin
  // the 4 plugin commands take 10-15 s: only when this version isn't in Claude's plugin cache yet
  const VER = require(path.join(APP, '.claude-plugin', 'plugin.json')).version;
  const added = () => fs.existsSync(path.join(os.homedir(), '.claude', 'plugins', 'cache', 'oceanfinder', 'oceanfinder', VER));
  const addPlugin = () => {
    run(['plugin', 'marketplace', 'add', APP]); run(['plugin', 'marketplace', 'update', 'oceanfinder']);
    run(['plugin', 'install', 'oceanfinder@oceanfinder']); run(['plugin', 'update', 'oceanfinder@oceanfinder']);
  };
  if (!added()) {
    step(32, 'Connecting your research team', 'Adding OceanFinder to Claude');
    addPlugin();
    // an older Claude Code refuses a folder as the plugin source ("Invalid marketplace source format") and has no
    // sign-in command the office can use: bring Claude up to date once, then add the plugin again
    if (!added()) {
      step(36, 'Updating Claude', 'Your Claude Code is an older version. One time, about a minute');
      const u = spawnSync(quote(CLAUDE), ['update'], { encoding: 'utf8', shell: process.platform === 'win32', windowsHide: true, timeout: 300000 });
      say('claude update: ' + (String(u.stdout || u.stderr || '').trim().split('\n').pop() || (u.error ? u.error.message : 'done')));
      step(40, 'Connecting your research team', 'Adding OceanFinder to Claude');
      addPlugin();
      if (!added()) say('OceanFinder could not be added to Claude. Open a terminal, run "claude update", then start OceanFinder again.');
    }
  }
  // Claude works from its OWN copy of the plugin (the cache folder of this version), made when the plugin was first
  // added: an update of the app with the same version number never reached it (new team rules, the usage reader...).
  // Bring that copy up to date with the app at every start; a few small text files.
  try {
    const CACHE = path.join(os.homedir(), '.claude', 'plugins', 'cache', 'oceanfinder', 'oceanfinder', VER);
    if (fs.existsSync(CACHE)) for (const d of ['agents', 'commands', 'skills', 'hooks', '.claude-plugin']) {
      if (fs.existsSync(path.join(APP, d))) fs.cpSync(path.join(APP, d), path.join(CACHE, d), { recursive: true, force: true });
    }
  } catch { /* Claude keeps the copy it has */ }

  // 2) tools (research engine + office terminal; no browser download: the customer's own Chrome or Edge is used)
  const r = spawnSync(process.execPath, [path.join(APP, 'bin', 'setup.js')], { stdio: 'inherit', windowsHide: true });
  if (r.status !== 0) { step('error', 'Setup could not finish', 'See the details below'); process.exit(1); }
  STUDIO = studio.current().path; // setup moves the reports folder when this computer does not let the team save in it

  // 3) studio folder, pre-approved permissions for the team's own commands
  // the office only watches a Claude folder that already has projects/ + sessions/ (fresh machines don't yet)
  for (const d of ['projects', 'sessions']) fs.mkdirSync(path.join(os.homedir(), '.claude', d), { recursive: true });
  // a folder can be briefly busy (antivirus, OneDrive, the old office just stopped): try a few times before warning
  for (let i = 1; ; i++) {
    try { studio.prepare(STUDIO); break; }
    catch (e) {
      if (i < 4) { await sleep(700 * i); continue; }
      say('Could not use the reports folder ' + STUDIO + ' (' + e.message + '). You can pick another one in the office.');
      break;
    }
  }

  // 4) office (restart so it picks up the terminal settings)
  step(96, 'Opening your office', 'Almost there…');
  let claudeBin = CLAUDE;
  // `where` may list an npm shim without an extension first: prefer the real claude.exe
  try { const found = execFileSync(process.platform === 'win32' ? 'where' : 'which', [CLAUDE]).toString().split(/\r?\n/).map(s => s.trim()).filter(Boolean); claudeBin = found.find(s => /\.exe$/i.test(s)) || found.find(s => /\.cmd$/i.test(s)) || found[0] || CLAUDE; } catch {}
  if (!(await up())) {
    // the office's own messages and any crash go to ~/.oceanfinder/office.log (the previous run's log is kept as .1)
    const LOG = path.join(os.homedir(), '.oceanfinder', 'office.log');
    try { if (fs.existsSync(LOG)) fs.renameSync(LOG, LOG + '.1'); } catch {}
    let out = 'ignore'; try { out = fs.openSync(LOG, 'a'); fs.writeSync(out, `--- office started ${new Date().toISOString()}\n`); } catch {}
    const child = spawn(process.execPath, [path.join(APP, 'office', 'dist', 'server', 'index.js')], {
      detached: true, stdio: ['ignore', out, out], windowsHide: true, cwd: fs.existsSync(STUDIO) ? STUDIO : os.homedir(), // the reports folder may be on an unplugged drive
      env: { ...CLEAN_ENV, HABBLAUD_PORT: String(PORT), HABBLAUD_LANG: 'en', HABBLAUD_MAIN_NAME: 'Director', HABBLAUD_UPDATE_CHECK: '0',
        HABBLAUD_PTY: '1', HABBLAUD_CLAUDE_BIN: claudeBin, HABBLAUD_CODEX: '0', HABBLAUD_DATA_DIR: path.join(os.homedir(), '.oceanfinder', 'office-data'),
        HABBLAUD_USAGE_DIR: path.join(os.homedir(), '.oceanfinder', 'office-data', 'usage'), // written by hooks/usage.ts; same line in office.js
        OCEANFINDER_STUDIO: STUDIO, OCEANFINDER_APP: APP },
    });
    child.on('error', e => say('Could not start the office: ' + e.message));
    child.unref();
    for (let i = 0; i < 60 && !(await up()); i++) await sleep(250);
  }
  if (!(await up())) { step('error', 'The office did not start', 'Try START again, or restart your computer'); process.exit(1); }
  if (!process.env.OCEANFINDER_NO_BROWSER) openUrl(URL);
  console.log('');
  step('done', 'Your office is open', 'It opened in your browser: ' + URL);
})().catch(e => { step('error', 'Something went wrong', e.message); process.exit(1); });
