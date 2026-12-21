#!/usr/bin/env node
// OceanFinder problem report: one text file with everything support needs to see why something does not work
// (versions, what is installed, what the hidden Claude window shows, the last lines of the logs).
// No passwords, tokens or cookies are read; e-mail addresses and the user name are blanked out.
//   node diagnose.js            write the report on the Desktop and show it in the file manager
//   node diagnose.js --quiet    write it, print "report: <file>", open nothing
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http');
const { spawnSync, spawn } = require('child_process');
const HOME = process.env.OCEANFINDER_HOME || path.join(os.homedir(), '.oceanfinder');
const APP = path.resolve(__dirname, '..');
const PORT = +(process.env.OCEANFINDER_OFFICE_PORT || 4849);
const WIN = process.platform === 'win32';
const out = [];
const sec = t => out.push('', '== ' + t + ' ' + '='.repeat(Math.max(3, 60 - t.length)));
const line = (k, v) => out.push(`${k}: ${v}`);
const yes = b => (b ? 'yes' : 'NO');
const tail = (file, n) => { try { return fs.readFileSync(file, 'utf8').split(/\r?\n/).slice(-n).join('\n'); } catch (e) { return `(not there: ${e.code || e.message})`; } };
const sh = (cmd, args, ms = 15000) => { try { const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: ms, shell: WIN, windowsHide: true }); return ((r.stdout || '') + (r.stderr || '')).trim() || (r.error ? `(failed: ${r.error.code || r.error.message})` : '(no output)'); } catch (e) { return `(failed: ${e.message})`; } };
const get = (p, ms = 4000) => new Promise(res => { const q = http.get({ host: 'localhost', port: PORT, path: p, headers: { accept: 'application/json' } }, r => { let d = ''; r.on('data', c => { d += c; }); r.on('end', () => res({ status: r.statusCode, body: d })); }); q.on('error', e => res({ error: e.code || e.message })); q.setTimeout(ms, () => { q.destroy(); res({ error: 'timeout' }); }); });
// the first thing the terminal stream sends is the saved screen of that hidden Claude window
const screen = id => new Promise(res => { let d = ''; const done = () => { try { q.destroy(); } catch {} res(d); }; const q = http.get({ host: 'localhost', port: PORT, path: `/api/pty/${encodeURIComponent(id)}/stream`, headers: { accept: 'text/event-stream' } }, r => { r.on('data', c => { d += c; if (d.length > 400000) done(); }); r.on('end', done); }); q.on('error', done); setTimeout(done, 2500); });
const plain = s => s.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b[()][0-9A-B]/g, '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
const user = os.userInfo().username;
const clean = s => String(s)
  .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
  .replace(/sk-ant-[A-Za-z0-9_-]+/g, '<key>').replace(/\bOF(PRO|UNL)-[A-Z0-9-]+/gi, '<upgrade key>').replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|[A-Za-z0-9_-]{60,})\b/g, '<long value>')
  .split(os.homedir()).join('~').split(os.homedir().replace(/\\/g, '/')).join('~')
  .replace(new RegExp(`([\\\\/])${user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([\\\\/])`, 'g'), '$1<user>$2');

(async () => {
  out.push('OCEANFINDER PROBLEM REPORT', new Date().toISOString());
  out.push('Send this file to support. It holds no password, token or cookie; e-mail addresses and your user name are blanked out.');

  sec('Computer');
  line('system', `${process.platform} ${os.release()} ${process.arch}` + (process.platform === 'darwin' ? ' · macOS ' + sh('sw_vers', ['-productVersion'], 4000) : ''));
  line('node (running this report)', `${process.version} at ${process.execPath}`);
  line('memory free / total', `${Math.round(os.freemem() / 1e9 * 10) / 10} / ${Math.round(os.totalmem() / 1e9 * 10) / 10} GB`);
  line('shell PATH', process.env.PATH || '');

  sec('OceanFinder');
  let ver = '?'; try { ver = require(path.join(APP, '.claude-plugin', 'plugin.json')).version; } catch {}
  line('version', ver); line('app folder', APP);
  line('home folder ' + HOME, yes(fs.existsSync(HOME)));
  try { line('in the home folder', fs.readdirSync(HOME).join(', ')); } catch {}
  line('engine tools installed', yes(fs.existsSync(path.join(APP, 'engine', 'node_modules', 'playwright-core'))));
  line('office built', yes(fs.existsSync(path.join(APP, 'office', 'dist', 'server', 'index.js'))));
  const browsers = WIN ? ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'), 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']
    : ['/Applications/Google Chrome.app', '/Applications/Microsoft Edge.app', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  line('browser found', browsers.filter(b => fs.existsSync(b)).join(', ') || 'NO (Google Chrome is needed)');
  for (const f of ['studio.json', 'config.json', 'chrome.json']) { try { line(f, fs.readFileSync(path.join(HOME, f), 'utf8').trim().slice(0, 400)); } catch {} }

  sec('Claude Code');
  line('claude found at', sh(WIN ? 'where' : 'which', ['claude'], 5000));
  line('claude version', sh('claude', ['--version'], 20000));
  line('plugins', sh('claude', ['plugin', 'list'], 25000).split(/\r?\n/).filter(l => /oceanfinder|book-agency|error|no plugins/i.test(l)).join(' | ') || '(oceanfinder not in the list)');
  const cache = path.join(os.homedir(), '.claude', 'plugins', 'cache', 'oceanfinder', 'oceanfinder');
  try { line('plugin cache versions', fs.readdirSync(cache).join(', ')); } catch { line('plugin cache', 'NOT THERE: the plugin is not installed in Claude'); }
  try { // is the copy Claude works from the same as the app? (an update that never reached Claude explains "the fix did not work")
    const crypto = require('crypto'), sum = f => { try { return crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex').slice(0, 8); } catch { return 'missing'; } };
    for (const v of fs.readdirSync(cache)) for (const f of ['commands/oceanfinder.md', 'agents/trend-scout.md', 'hooks/hooks.json', 'hooks/usage.ts']) {
      const a = sum(path.join(APP, f)), c = sum(path.join(cache, v, f));
      line(`  Claude's copy ${v} · ${f}`, a === c ? `same as the app (${a})` : `DIFFERENT: app ${a}, Claude's copy ${c}`);
    }
  } catch {}
  try { const u = path.join(os.homedir(), '.oceanfinder', 'office-data', 'usage'); line('usage files', fs.readdirSync(u).map(f => `${f} (${Math.round((Date.now() - fs.statSync(path.join(u, f)).mtimeMs) / 60000)} min old)`).join(', ') || 'none yet'); } catch { line('usage files', 'none yet (written after the Director\'s first answer)'); }
  try { // flags only: never the account or its tokens
    const j = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8'));
    line('claude first-run screens finished (hasCompletedOnboarding)', String(j.hasCompletedOnboarding));
    line('claude signed in (an account is stored)', yes(!!j.oauthAccount));
    const pr = j.projects || {}; line('folders Claude knows', Object.keys(pr).length);
    for (const k of Object.keys(pr)) if (/oceanfinder/i.test(k)) line('  trust accepted for ' + k, String(pr[k].hasTrustDialogAccepted));
  } catch (e) { line('~/.claude.json', `not readable (${e.code || e.message}): Claude has never been opened on this computer`); }
  for (const d of ['projects', 'sessions']) line(`~/.claude/${d}`, yes(fs.existsSync(path.join(os.homedir(), '.claude', d))));

  sec('The office terminal (node-pty)');
  const ptyDir = path.join(APP, 'office', 'node_modules', 'node-pty');
  line('node-pty installed', yes(fs.existsSync(ptyDir)));
  try { line('node-pty version', require(path.join(ptyDir, 'package.json')).version); } catch {}
  for (const sub of ['prebuilds', path.join('build', 'Release')]) {
    const d = path.join(ptyDir, sub); if (!fs.existsSync(d)) continue;
    const walk = (x, depth) => { for (const f of fs.readdirSync(x)) { const p = path.join(x, f), st = fs.statSync(p); if (st.isDirectory()) { if (depth < 2 && (depth > 0 || sub !== 'prebuilds' || f.startsWith(process.platform))) walk(p, depth + 1); } else out.push(`  ${path.relative(ptyDir, p)}  mode ${(st.mode & 0o777).toString(8)}  ${st.size} bytes`); } };
    try { walk(d, 0); } catch (e) { out.push('  ' + e.message); }
  }
  await new Promise(res => { // does a terminal really start here?
    let done = false; const end = m => { if (done) return; done = true; line('test: start a small terminal', m); res(); };
    if (WIN) return end('not run on Windows');
    try {
      const pty = require(ptyDir); let got = '';
      const p = pty.spawn(WIN ? 'cmd.exe' : '/bin/sh', WIN ? ['/c', 'echo pty-ok'] : ['-c', 'echo pty-ok'], { cols: 80, rows: 24, cwd: os.homedir(), env: process.env });
      p.onData(d => { got += d; }); p.onExit(() => end(/pty-ok/.test(got) ? 'works' : 'started but printed nothing: ' + JSON.stringify(got.slice(0, 200))));
      setTimeout(() => { try { p.kill(); } catch {} end('NO ANSWER after 5 s'); }, 5000);
    } catch (e) { end('FAILED: ' + (e && e.message)); }
  });

  sec('The office (http://localhost:' + PORT + ')');
  const st = await get('/api/pty');
  if (st.error) line('office', 'NOT RUNNING (' + st.error + ')');
  else {
    line('office', 'running'); let j = {}; try { j = JSON.parse(st.body); } catch {}
    line('terminal feature', JSON.stringify(j.status));
    const ptys = j.ptys || []; line('Claude windows open', ptys.length);
    const snap = await get('/api/snapshot'); let agents = [];
    try { agents = JSON.parse(snap.body).agents || []; } catch {}
    line('agents the office sees', agents.length + (agents.length ? ': ' + agents.map(a => `${a.name || a.id} [${a.status || a.state || '?'}]`).join(', ') : ''));
    const auth = await get('/api/ba/auth'); line('claude sign-in as the office sees it', auth.error ? auth.error : String(auth.body).slice(0, 300));
    for (const p of ptys) {
      out.push('', `--- Claude window ${p.id}: ${JSON.stringify({ ...p, id: undefined })}`);
      const raw = await screen(p.id);
      let text = ''; for (const m of raw.matchAll(/^data: (.*)$/gm)) { try { const v = JSON.parse(m[1]); text += typeof v === 'string' ? v : (v.data || v.screen || ''); } catch { text += m[1]; } }
      const rows = plain(text || raw).split(/\r?\n/).map(l => l.replace(/\s+$/, '')).filter((l, i, a) => l || a[i - 1]);
      out.push('what this window shows (last 45 lines):', ...rows.slice(-45).map(l => '  | ' + l));
    }
  }

  sec('Setup log (last 60 lines)'); out.push(tail(path.join(HOME, 'setup.log'), 60));
  sec('Office log (last 80 lines)'); out.push(tail(path.join(HOME, 'office.log'), 80));
  sec('Previous office log (last 30 lines)'); out.push(tail(path.join(HOME, 'office.log.1'), 30));
  const logs = path.join(HOME, 'logs'); let all = [];
  try { all = fs.readdirSync(logs).filter(f => /\.log$/.test(f)).sort(); } catch {}
  const office = all.filter(f => /^office-/.test(f)).pop(), team = all.filter(f => /^\d{4}-/.test(f)).pop();
  sec('Office activity log ' + (office || '(none yet)') + ' (last 200 lines): what was pressed, what the office saw'); if (office) out.push(tail(path.join(logs, office), 200));
  { const fr = all.filter(f => /^front-/.test(f)).sort().pop(); if (fr) { sec('Front log ' + fr + ' (last 150 lines): which program was in front, and when a tab opened in the team window'); out.push(tail(path.join(logs, fr), 150)); } }
  sec('Team log ' + (team || '(none yet)') + ' (last 120 lines): what the research tools did'); if (team) out.push(tail(path.join(logs, team), 120));

  const desk = path.join(os.homedir(), 'Desktop'), dir = fs.existsSync(desk) ? desk : os.homedir();
  const file = path.join(dir, 'OceanFinder-problem-report.txt');
  fs.writeFileSync(file, clean(out.join('\n')) + '\n');
  console.log('report: ' + file);
  if (!process.argv.includes('--quiet')) {
    const c = WIN ? ['explorer', ['/select,', file]] : process.platform === 'darwin' ? ['open', ['-R', file]] : ['xdg-open', [dir]];
    try { spawn(c[0], c[1], { detached: true, stdio: 'ignore' }).unref(); } catch {}
  }
})().catch(e => { console.log('report: ERROR ' + e.message); process.exit(1); });
