#!/usr/bin/env node
// How long will this research take? Answers before it starts, from the customer's own past researches.
//   node eta.js "<project>"     -> "eta: about 20 minutes (from your last 3 researches)"
// Every research stamps its start (scan.js) and its end (report.js) in <project>/timing.json. With no past research of the
// same depth yet, a first estimate from the depth and the extras is given, and said to be a first estimate.
const path = require('path'), fs = require('fs');
const { readJ, studio } = require('./common');
const project = process.argv[2], p = project ? readJ(path.join(project, 'project.json'), {}) : {};
const pages = Number(p.pages) || 2, extras = p.extras || ['platforms', 'ideas', 'trademark', 'reviews'];
const past = [];
try {
  const work = path.join(studio(), '.projects');
  for (const d of fs.readdirSync(work)) {
    const t = readJ(path.join(work, d, 'timing.json'), null), pj = readJ(path.join(work, d, 'project.json'), {});
    if (!t || !t.minutes || t.minutes < 3 || t.minutes > 120 || pj.found || (Number(t.pages) || 0) !== pages || Math.abs((t.extras || 0) - extras.length) > 1) continue;
    past.push({ at: t.finishedAt, minutes: t.minutes });
  }
} catch {}
past.sort((a, b) => String(b.at).localeCompare(String(a.at)));
const last = past.slice(0, 5).map(x => x.minutes).sort((a, b) => a - b);
let minutes, why;
if (last.length) { minutes = last[Math.floor(last.length / 2)]; why = `from your last ${last.length} research${last.length > 1 ? 'es' : ''} of this size`; }
else { minutes = ({ 1: 8, 2: 12, 4: 20 }[pages] || 12) + (extras.includes('platforms') ? 6 : 0) + (extras.includes('reviews') ? 5 : 0) + (extras.includes('ideas') ? 2 : 0) + (extras.includes('trademark') ? 2 : 0); why = 'a first estimate: it gets exact after your first research'; }
const round = m => m <= 10 ? m : Math.round(m / 5) * 5;
console.log(`eta: about ${round(minutes)} minutes (${why})`);
