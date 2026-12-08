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

/** Current studio folder and whether the customer has chosen it. */
function current() {
  const c = readConfig();
  const cur = process.env.OCEANFINDER_STUDIO || c.studio || DEFAULT;
  return { path: cur, chosen: !!c.studioChosen, studios: [...new Set([cur, ...(c.studios || [])])] };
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
  const c = readConfig();
  writeConfig({ ...c, studio: dir, studioChosen: true, studios: [...new Set([dir, ...(c.studio ? [c.studio] : []), ...(c.studios || [])])].slice(0, 20) });
  return dir;
}

module.exports = { current, prepare, choose, resolveChoice, DEFAULT };

if (require.main === module) {
  try {
    const arg = process.argv[2];
    console.log(arg ? choose(arg) : current().path);
  } catch (e) { console.error('studio: ERROR ' + e.message); process.exit(1); }
}
