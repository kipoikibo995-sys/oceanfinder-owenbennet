#!/usr/bin/env node
// First-run setup: research engine packages (playwright-core, no browser download), the office terminal, Chrome check.
// Safe to run again (skips what's done). Prints "setup: READY" when everything is in place, or "setup: ERROR ...".
// Lines "@@ <percent>|<title>|<detail>" drive the setup window (bin/start.ps1, bin/start.sh).
const fs = require('fs'), path = require('path'), os = require('os');
const { execSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), ENGINE = path.join(ROOT, 'engine'), OFFICE = path.join(ROOT, 'office');
const HOME = process.env.OCEANFINDER_HOME || path.join(os.homedir(), '.oceanfinder');
const READY = path.join(HOME, 'ready.json');
const log = m => console.log('setup: ' + m);
const step = (pct, title, detail = '') => console.log(`@@ ${pct}|${title}|${detail}`);
// tool installs are noisy: their output goes to a log file, the window only shows friendly steps
const LOGFILE = path.join(HOME, 'setup.log');
const quiet = () => { fs.mkdirSync(HOME, { recursive: true }); const fd = fs.openSync(LOGFILE, 'a'); return ['ignore', fd, fd]; };

function findBrowser() {
  const c = [process.env.OCEANFINDER_CHROME, '/opt/pw-browsers/chromium',
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app', '/Applications/Microsoft Edge.app',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  return c.filter(Boolean).find(p => fs.existsSync(p));
}

// node setup.js --chrome-profile "<name>"   remember the customer's Chrome profile (the one the office is open in,
// where they are signed in to Pinterest, Etsy…): the Trend Scout reads sign-in sites there through Claude in Chrome.
const CONFIG = path.join(HOME, 'config.json'), conf = () => { try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { return {}; } };
{ const i = process.argv.indexOf('--chrome-profile'); if (i > 0) { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(CONFIG, JSON.stringify({ ...conf(), chromeProfile: String(process.argv[i + 1] || '').trim() }, null, 2)); log('CHROME PROFILE ' + conf().chromeProfile); process.exit(0); } }
// node setup.js --own-chrome on|off   may the team open tabs in the customer's everyday Chrome (through Claude in
// Chrome) to read sites they are signed in to? ON unless the customer turns it off (those tabs open in their own Chrome).
{ const i = process.argv.indexOf('--own-chrome'); if (i > 0) { const on = /^(on|yes|1|true)$/i.test(String(process.argv[i + 1] || '')); fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(CONFIG, JSON.stringify({ ...conf(), ownChrome: on }, null, 2)); log('OWN CHROME ' + (on ? 'ON' : 'OFF')); process.exit(0); } }
try {
  const [maj, min] = process.versions.node.split('.').map(Number);
  if (maj < 22 || (maj === 22 && min < 12)) { log(`ERROR Node ${process.versions.node} is too old; need Node 22.12+ (https://nodejs.org)`); process.exit(2); }
  fs.mkdirSync(HOME, { recursive: true });

  if (Object.keys(require(path.join(ENGINE, 'package.json')).dependencies).some(d => !fs.existsSync(path.join(ENGINE, 'node_modules', d)))) {
    step(40, 'Installing the research tools', 'One time, about a minute');
    execSync('npm install --omit=dev --no-audit --no-fund --loglevel=error', { cwd: ENGINE, stdio: quiet(), windowsHide: true, env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1' } });
  } else step(60, 'Research tools ready', '');

  // office terminal (lets the office run Claude Code in a window): node-pty ships prebuilt binaries for Windows/macOS
  if (fs.existsSync(path.join(OFFICE, 'dist')) && !fs.existsSync(path.join(OFFICE, 'node_modules', 'node-pty'))) {
    step(65, 'Setting up your office', 'One time');
    const pty = process.platform === 'linux' ? 'node-pty@npm:@lydell/node-pty@1.2.0-beta.18' : 'node-pty@1.1.0';
    try { execSync(`npm install --no-save --no-audit --no-fund --loglevel=error ${pty} @xterm/headless@6.0.0 @xterm/addon-serialize@0.14.0`, { cwd: OFFICE, stdio: quiet(), windowsHide: true }); }
    catch { log('WARN office terminal unavailable (you can still use Claude Code directly)'); }
  } else step(85, 'Office ready', '');

  step(92, 'Checking your browser', 'The team reads Amazon with Chrome or Edge');
  if (!findBrowser()) {
    log('ERROR Google Chrome (or Microsoft Edge) is needed: install it, or set OCEANFINDER_CHROME to its path.');
    step('error', 'Please install Google Chrome', 'The research team reads Amazon with Chrome or Edge.'); process.exit(1);
  }
  if (process.platform !== 'win32') {
    try {
      const pre = path.join(OFFICE, 'node_modules', 'node-pty', 'prebuilds');
      for (const d of fs.existsSync(pre) ? fs.readdirSync(pre) : []) { const h = path.join(pre, d, 'spawn-helper'); if (fs.existsSync(h)) fs.chmodSync(h, 0o755); }
    } catch {}
  }
  // Can the team save in the reports folder from here? On some Windows computers a program may read Documents but not save
  // in it (ransomware protection, an antivirus), and it depends on who started the program: the office may save there while
  // the team's tools, started by Claude, read a whole niche and then lose it. The Director runs this file first, in the same
  // place the tools run, so the test is made here. Blocked → the reports move to a folder that works and the office is told
  // (it starts the research again there, see /api/ba/studio/moved).
  {
    const studio = require('./studio'), cur = studio.current().path;
    let t = studio.canSave(cur);
    for (let i = 0; !t.ok && i < 2; i++) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 700); t = studio.canSave(cur); } // a folder can be busy for a moment
    if (!t.ok) {
      const to = studio.safe(cur);
      if (to) {
        log(`REPORTS FOLDER MOVED ${to}`);
        log(`(this computer does not let the team save in ${cur}: ${t.error})`);
        const port = process.env.HABBLAUD_PORT || process.env.OCEANFINDER_OFFICE_PORT || '4849';
        try {
          require('child_process').execFileSync(process.execPath, ['-e', `fetch('http://127.0.0.1:${port}/api/ba/studio/moved',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({from:process.argv[1],to:process.argv[2]}),signal:AbortSignal.timeout(4000)}).catch(()=>{})`, cur, to], { timeout: 8000, stdio: 'ignore', windowsHide: true });
        } catch {}
      } else log(`WARN the team cannot save in the reports folder ${cur} (${t.error}): choose another folder in the office`);
    }
  }
  fs.writeFileSync(READY, JSON.stringify({ at: new Date().toISOString(), root: ROOT, browserOk: true }, null, 2));
  if (conf().chromeProfile) log('CHROME PROFILE ' + conf().chromeProfile);
  { const n = String(conf().customerName || '').replace(/[\u0000-\u001f"<>`\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40); if (n) log('CUSTOMER NAME ' + n); } // asked once by the guide in the office
  { let l = 'LEFT 3 of 3'; try { l = require('child_process').execFileSync(process.execPath, [path.join(__dirname, '..', 'engine', 'bookmaker.js'), '--left'], { encoding: 'utf8' }).trim().replace(/^book: /, ''); } catch {} log('BOOKS ' + l); } // the Book Maker's books: 3 included, Pro 20, Unlimited (engine/bookmaker.js)
  if (conf().ownChrome !== false) log('OWN CHROME ON'); // on unless the customer turned it off
  log('READY');
} catch (e) { log('ERROR ' + e.message); step('error', 'Setup could not finish', e.message); process.exit(1); }
