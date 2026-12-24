#!/usr/bin/env node
// The studio = the folder where the customer's niche reports are saved (chosen on first run, changeable in the office).
//   node studio.js                 print the current studio folder
//   node studio.js <folder>        use <folder> (an "OceanFinder" subfolder is made inside it) -> prints the final path
// Remembered in ~/.oceanfinder/config.json. Every studio gets pre-approved permissions for the team's own commands.
const fs = require('fs'), path = require('path'), os = require('os');
const APP = path.resolve(__dirname, '..');
const CONFIG = path.join(process.env.OCEANFINDER_HOME || path.join(os.homedir(), '.oceanfinder'), 'config.json');
const DEFAULT = path.join(os.homedir(), 'Documents', 'OceanFinder');
const PORT = process.env.HABBLAUD_PORT || process.env.OCEANFINDER_OFFICE_PORT || '4849';

function readConfig() { try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { return {}; } }
function writeConfig(c) { fs.mkdirSync(path.dirname(CONFIG), { recursive: true }); fs.writeFileSync(CONFIG, JSON.stringify(c, null, 2)); }

const low = s => (process.platform === 'win32' ? String(s).toLowerCase() : String(s));
const same = (a, b) => low(path.resolve(String(a))) === low(path.resolve(String(b)));

/** Current studio folder and whether the customer has chosen it. */
function current() {
  const c = readConfig();
  let cur = process.env.OCEANFINDER_STUDIO || c.studio || DEFAULT;
  // setup moved the reports folder (this computer would not let the team save in the old one, see safe() below): the old
  // folder means the new one, also for a Claude window that was opened in the old folder and still carries its path
  if (c.moved && c.moved.from && c.moved.to && same(cur, c.moved.from)) cur = c.moved.to;
  return { path: cur, chosen: !!c.studioChosen, studios: [...new Set([cur, ...(c.studios || [])])] };
}

/** Can a program started from here really create a file in this reports folder? Some Windows computers refuse it for
 *  Documents (ransomware protection, an antivirus) while reading stays allowed: the tools then read a whole niche and
 *  cannot save it. The answer depends on who started the program, so the team asks it where its tools run (bin/setup.js). */
function canSave(dir) {
  const probe = path.join(dir, '.projects', `.save-test-${process.pid}.json`);
  try { fs.mkdirSync(path.dirname(probe), { recursive: true }); fs.writeFileSync(probe, '{}'); fs.unlinkSync(probe); return { ok: true }; }
  catch (e) { try { fs.unlinkSync(probe); } catch {} return { ok: false, error: e.message }; }
}

/** The team cannot save in `from`: make a reports folder that works on this computer (outside Documents), bring the working
 *  files along (reading the old folder is still allowed) and remember the move. Returns the new folder, or null. */
function safe(from) {
  for (const dir of [path.join(os.homedir(), 'OceanFinder'), path.join(path.dirname(CONFIG), 'reports', 'OceanFinder')]) {
    if (same(dir, from)) continue;
    try { prepare(dir); } catch { continue; }
    if (!canSave(dir).ok) continue;
    // researches in My niches stay, and the research that was just started goes on in the new folder
    try {
      for (const n of fs.readdirSync(path.join(from, '.projects'))) {
        const a = path.join(from, '.projects', n), b = path.join(dir, '.projects', n);
        if (!/^\.save-test-/.test(n) && !fs.existsSync(b)) { try { fs.cpSync(a, b, { recursive: true }); } catch {} }
      }
    } catch {}
    const c = readConfig();
    writeConfig({ ...c, studio: dir, studioChosen: true, studios: [...new Set([dir, from, ...(c.studios || [])])].slice(0, 20), moved: { from, to: dir, at: new Date().toISOString() } });
    return dir;
  }
  return null;
}

/** "D:\KDP" -> "D:\KDP\OceanFinder" (unless the folder already is an OceanFinder folder). */
function resolveChoice(folder) {
  const abs = path.resolve(folder.replace(/^~(?=$|[\\/])/, os.homedir()));
  return /^oceanfinder$/i.test(path.basename(abs)) ? abs : path.join(abs, 'OceanFinder');
}

/** Create the folder + its Claude Code settings (permissions, env). */
function prepare(dir) {
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  const sf = path.join(dir, '.claude', 'settings.json');
  let st = {}; try { st = JSON.parse(fs.readFileSync(sf, 'utf8')); } catch {}
  const allow = new Set([...(st.permissions?.allow || []), 'Bash(node:*)', 'Read', 'Write', 'Edit', 'Glob', 'Agent', 'Task', 'WebSearch', 'WebFetch', 'mcp__claude-in-chrome']);
  st.permissions = { ...(st.permissions || {}), allow: [...allow] };
  st.env = { ...(st.env || {}), OCEANFINDER_APP: APP, OCEANFINDER_STUDIO: dir, HABBLAUD_PORT: String(PORT) };
  fs.writeFileSync(sf, JSON.stringify(st, null, 2));
  // the customer's folder shows only their finished reports: working files go to the hidden .projects folder
  fs.mkdirSync(path.join(dir, '.projects'), { recursive: true });
  try { fs.unlinkSync(path.join(dir, 'CLAUDE.md')); } catch {}
  if (process.platform === 'win32') {
    for (const h of ['.claude', '.projects']) { try { require('child_process').execFileSync('attrib', ['+h', path.join(dir, h)], { windowsHide: true, stdio: 'ignore' }); } catch {} }
  }
  // test that we can really write here (USB drive unplugged, read-only folder...)
  const probe = path.join(dir, '.write-test'); fs.writeFileSync(probe, 'ok'); fs.unlinkSync(probe);
  return dir;
}

/** Customer picked a folder: prepare it and remember it. */
function choose(folder) {
  const dir = prepare(resolveChoice(folder));
  const { moved, ...c } = readConfig(); // the customer's own choice ends an earlier automatic move
  writeConfig({ ...c, studio: dir, studioChosen: true, studios: [...new Set([dir, ...(c.studio ? [c.studio] : []), ...(c.studios || [])])].slice(0, 20) });
  return dir;
}

module.exports = { current, prepare, choose, resolveChoice, canSave, safe, DEFAULT };

if (require.main === module) {
  try {
    const arg = process.argv[2];
    console.log(arg ? choose(arg) : current().path);
  } catch (e) { console.error('studio: ERROR ' + e.message); process.exit(1); }
}
