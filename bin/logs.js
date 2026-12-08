#!/usr/bin/env node
// Collects everything needed to check how a research went into one folder (for support, or to improve the team):
//   node logs.js            -> ~/.oceanfinder/logs/runs/<date-time>/   (prints "logs: DONE <folder>")
// Inside: engine logs (what each command did), the office and setup logs, the last conversations with the Director
// and every teammate (what they were asked, the commands they ran, what they answered, how long, how many tokens),
// and the state of each project (which files exist). No passwords or sign-in data are copied.
const fs = require('fs'), path = require('path'), os = require('os');
const HOME = process.env.OCEANFINDER_HOME || path.join(os.homedir(), '.oceanfinder');
const studio = require('./studio').current().path;
const pad = n => String(n).padStart(2, '0'), d = new Date();
const out = path.join(HOME, 'logs', 'runs', `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`);
fs.mkdirSync(out, { recursive: true });
const copy = (f, as) => { try { fs.copyFileSync(f, path.join(out, as || path.basename(f))); } catch {} };

// 1) plain logs
for (const f of ['office.log', 'office.log.1', 'setup.log']) copy(path.join(HOME, f));
try { for (const f of fs.readdirSync(path.join(HOME, 'logs')).filter(f => f.endsWith('.log')).sort().slice(-3)) copy(path.join(HOME, 'logs', f), 'engine-' + f); } catch {}

// 2) conversations: one readable timeline per session (Director + teammates)
const conv = path.join(os.homedir(), '.claude', 'projects', studio.replace(/[^a-zA-Z0-9]/g, '-'));
const short = (s, n = 700) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
function timeline(file, who) {
  const lines = []; let tokensIn = 0, tokensOut = 0, first = 0, last = 0, tools = 0, errors = 0;
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    let e; try { e = JSON.parse(raw); } catch { continue; }
    const t = e.timestamp ? new Date(e.timestamp) : null; if (t) { first = first || +t; last = +t; }
    const at = t ? `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}` : '--:--:--';
    const u = e.message?.usage; if (u) { tokensIn += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0); tokensOut += u.output_tokens || 0; }
    const content = e.message?.content;
    if (e.type === 'user' && typeof content === 'string') lines.push(`${at} ${who} <- ${short(content)}`);
    for (const c of Array.isArray(content) ? content : []) {
      if (c.type === 'text' && c.text?.trim()) lines.push(`${at} ${who} ${e.type === 'user' ? '<-' : 'says:'} ${short(c.text)}`);
      else if (c.type === 'tool_use') { tools++; lines.push(`${at} ${who} runs ${c.name}: ${short(c.input?.command || c.input?.prompt || c.input?.file_path || c.input?.url || JSON.stringify(c.input), 400)}`); }
      else if (c.type === 'tool_result') {
        const txt = short(Array.isArray(c.content) ? c.content.map(x => x.text || '').join(' ') : c.content, 400);
        const bad = c.is_error || /\bERROR\b|ROBOT CHECK|NOT READ|not found|Traceback/i.test(txt); if (bad) errors++;
        lines.push(`${at} ${who} ${bad ? '!! result' : '   result'}: ${txt}`);
      }
    }
  }
  return { lines, tokensIn, tokensOut, seconds: Math.round((last - first) / 1000), tools, errors };
}
const summary = [];
try {
  const sessions = fs.readdirSync(conv).filter(f => f.endsWith('.jsonl')).map(f => ({ f, m: fs.statSync(path.join(conv, f)).mtimeMs })).sort((a, b) => b.m - a.m).slice(0, 5);
  for (const { f } of sessions) {
    const id = f.slice(0, -6), parts = [['Director', path.join(conv, f)]];
    const subDir = path.join(conv, id, 'subagents');
    try {
      for (const s of fs.readdirSync(subDir).filter(x => x.endsWith('.jsonl'))) {
        let name = s.slice(0, -6);
        try { const meta = JSON.parse(fs.readFileSync(path.join(subDir, name + '.meta.json'), 'utf8')); name = (meta.agentType || meta.description || name).replace(/^oceanfinder:/, ''); } catch {}
        parts.push([name, path.join(subDir, s)]);
      }
    } catch {}
    const all = []; summary.push(`\n== conversation ${id}`);
    for (const [who, file] of parts) {
      const t = timeline(file, who); all.push(...t.lines);
      summary.push(`${who.padEnd(20)} ${String(t.seconds).padStart(5)}s  ${String(t.tools).padStart(3)} commands  ${String(t.errors).padStart(2)} problems  tokens in ${t.tokensIn} / out ${t.tokensOut}`);
    }
    fs.writeFileSync(path.join(out, `conversation-${id.slice(0, 8)}.txt`), all.sort().join('\n') + '\n');
  }
} catch (e) { summary.push('conversations: ' + e.message); }

// 3) projects: which files each research has (shows where it stopped)
try {
  const work = path.join(studio, '.projects'); summary.push('\n== projects');
  for (const p of fs.readdirSync(work).filter(x => !x.startsWith('_'))) {
    let files = []; try { files = fs.readdirSync(path.join(work, p)).map(f => `${f} (${fs.statSync(path.join(work, p, f)).size})`); } catch {}
    summary.push(`${p}: ${files.join(', ')}`);
    for (const f of ['project.json', 'platforms.json', 'verdict.md', 'platforms.md']) copy(path.join(work, p, f), `${p}__${f}`);
  }
} catch {}
fs.writeFileSync(path.join(out, 'SUMMARY.txt'), `OceanFinder logs · ${d.toString()}\nstudio: ${studio}\n` + summary.join('\n') + '\n');
console.log('logs: DONE ' + out);
