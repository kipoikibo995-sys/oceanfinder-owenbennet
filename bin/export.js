#!/usr/bin/env node
// Copies the finished report and tables from the hidden project folder to <studio>/<Niche>/ for the customer,
// and remembers that folder's name in project.json ("folder") so the office can open it.
const fs = require('fs'), path = require('path');
const { readJ, writeJ, studio } = require('../engine/common');
const project = process.argv[2], pj = path.join(project, 'project.json'), p = readJ(pj, {});
const name = p.folder || (p.title || p.keyword || 'Niche').replace(/[<>:"/\\|?*]/g, '').replace(/\.+$/, '').trim() || 'Niche';
const dest = path.join(studio(), name);
fs.mkdirSync(dest, { recursive: true });
const files = { 'report.html': 'Niche report.html', 'analysis.csv': 'Books.csv', 'keywords.csv': 'Keywords.csv', 'ideas.md': 'Title ideas.md', 'trademark.md': 'Trademark check.md', 'review-audit.md': 'Review audit.md', 'platforms.md': 'Across platforms.md' };
for (const [a, b] of Object.entries(files)) if (fs.existsSync(path.join(project, a))) if (/\.md$/.test(a) && fs.statSync(path.join(project, a)).size < 200) { try { fs.unlinkSync(path.join(dest, b)); } catch {} } else fs.copyFileSync(path.join(project, a), path.join(dest, b));
if (p.folder !== name) writeJ(pj, { ...p, folder: name });
console.log('export: DONE ' + dest);
