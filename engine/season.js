#!/usr/bin/env node
// Season check: reads the keyword's 5-year Google Trends curve and finds its season.
//   node season.js "<project>"                         uses project.json keyword + market -> season.json
//   node season.js --keyword "valentine coloring book" --market us [--out file.json]
// season.json: { keyword, geo, points:[{date,value}], monthly:[12 averages 0–100], peakMonths, lowMonths, seasonality,
//                trend (last 12 months vs the 12 before, %), publishBy (month to publish: ~2 months before the peak) }
// Prints "season: DONE …" or "season: ERROR …".
const path = require('path');
const { readJ, writeJ, say, launch } = require('./common');
const S = m => say('season', m);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

async function fetchCurve(keyword, geo) {
  const ctx = await launch();
  const page = ctx.pages()[0] || await ctx.newPage();
  let data = null;
  page.on('response', async r => {
    if (data || !/\/trends\/api\/widgetdata\/multiline/.test(r.url())) return;
    try { const t = await r.text(); data = JSON.parse(t.slice(t.indexOf('{'))); } catch {}
  });
  try {
    const u = `https://trends.google.com/trends/explore?date=today%205-y&geo=${geo}&q=${encodeURIComponent(keyword)}&hl=en`;
    for (let i = 0; i < 2 && !data; i++) {
      await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 60000 });
      for (let k = 0; k < 40 && !data; k++) await page.waitForTimeout(500);
      if (!data) await page.waitForTimeout(4000); // Trends often answers 429 the first time
    }
    // the curve is read in two seconds: stay on the page a little so the customer sees the chart, not a window that flashes
    if (data) { await page.mouse.wheel(0, 350).catch(() => {}); await page.waitForTimeout(7000); }
  } finally { await ctx.close().catch(() => {}); }
  if (!data) throw new Error('Google Trends did not answer (try again in a minute, or OCEANFINDER_HEADLESS=0)');
  return (data.default?.timelineData || []).map(p => ({ date: new Date(+p.time * 1000).toISOString().slice(0, 10), value: p.value[0] }));
}

function analyze(points) {
  const sum = Array(12).fill(0), cnt = Array(12).fill(0);
  for (const p of points) { const m = +p.date.slice(5, 7) - 1; sum[m] += p.value; cnt[m]++; }
  const monthly = sum.map((s, i) => cnt[i] ? Math.round(s / cnt[i]) : 0);
  const mean = monthly.reduce((a, b) => a + b, 0) / 12 || 1;
  const order = monthly.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
  const peak = order[0][1];
  const seasonality = Math.round(100 * (Math.max(...monthly) - Math.min(...monthly)) / Math.max(1, Math.max(...monthly)));
  const last = points.slice(-52), prev = points.slice(-104, -52);
  const avg = a => a.reduce((x, p) => x + p.value, 0) / Math.max(1, a.length);
  const trend = prev.length ? Math.round(100 * (avg(last) - avg(prev)) / Math.max(1, avg(prev))) : null;
  return {
    monthly, peakMonths: order.slice(0, 3).filter(x => x[0] >= mean * 1.15).map(x => MONTHS[x[1]]),
    lowMonths: order.slice(-3).map(x => MONTHS[x[1]]),
    seasonality, seasonal: seasonality >= 45,
    trend, trendLabel: trend == null ? 'unknown' : trend >= 20 ? 'rising' : trend <= -20 ? 'falling' : 'stable',
    publishBy: seasonality >= 45 ? MONTHS[(peak + 10) % 12] : null,
  };
}

async function main() {
  const a = process.argv.slice(2), opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
  let keyword = opt('--keyword'), mkt = opt('--market') || 'us', out = opt('--out');
  if (!keyword) {
    const project = a[0]; if (!project) throw new Error('usage: node season.js "<project>" | --keyword "..." [--market us]');
    const p = readJ(path.join(project, 'project.json'), {}); keyword = p.keyword; mkt = p.market || 'us'; out = out || path.join(project, 'season.json');
    if (!keyword) throw new Error('project.json has no keyword');
  }
  const geo = mkt === 'uk' ? 'GB' : mkt.toUpperCase();
  S(`Google Trends, 5 years, ${geo}: "${keyword}"`);
  const thin = pts => !pts.length || pts.filter(p => p.value > 0).length < Math.max(8, pts.length * 0.2);
  let points = await fetchCurve(keyword, geo), used = keyword, loose = '';
  if (thin(points)) {
    // a narrow phrase ("adhd planner for teens") has too few searches: its season is the season of the broader phrase
    // ("adhd planner"). Tried once, and the report says which phrase the curve is for.
    // The broader phrase keeps who the book is for: "potty training for dogs indoor" -> "potty training for dogs", then
    // "dogs potty training". Only when those are thin too, the first words alone ("potty training") are read, and the
    // result is marked loose: that curve also counts people who mean something else (toddlers).
    const words = keyword.trim().split(/\s+/), STOP = /^(for|with|to|about|and|the|a|an|of|in|on)$/i;
    const cutAt = words.findIndex((w, i) => i >= 2 && /^(for|with|to|about|and)$/i.test(w));
    const head = (cutAt > 0 ? words.slice(0, cutAt) : words.slice(0, 2)).join(' ');
    const aud = cutAt > 0 ? words.slice(cutAt + 1).find(w => !STOP.test(w)) : null;
    const tries = [];
    for (let n = words.length - 1; n >= 3; n--) if (!STOP.test(words[n - 1])) tries.push([words.slice(0, n).join(' '), false]);
    if (aud) tries.push([`${aud} ${head}`, false]);
    tries.push([head, !!aud && !head.toLowerCase().split(/\s+/).includes(aud.toLowerCase())]);
    const seen = new Set([keyword.toLowerCase()]);
    for (const [phrase, isLoose] of tries.filter(t => t[0] && !seen.has(t[0].toLowerCase()) && seen.add(t[0].toLowerCase())).slice(0, 4)) {
      if (words.length <= 2) break;
      S(`too few searches for the exact phrase: reading the broader phrase "${phrase}"`);
      await new Promise(r => setTimeout(r, 5000));
      const p2 = await fetchCurve(phrase, geo).catch(() => []);
      if (!thin(p2)) { points = p2; used = phrase; loose = isLoose ? aud : ''; break; }
    }
  }
  if (thin(points)) { const r = { keyword, geo, points, noData: true }; if (out) writeJ(out, r); S('DONE not enough search volume on Google Trends'); return; }
  const r = { keyword, geo, checkedAt: new Date().toISOString(), points, ...analyze(points), ...(used !== keyword ? { broader: used } : {}), ...(loose ? { broaderLoose: loose } : {}) };
  if (out) writeJ(out, r); else console.log(JSON.stringify(r, null, 2));
  if (r.broader) S(`season of the broader phrase "${r.broader}"` + (r.broaderLoose ? ` · LOOSE: this phrase does not say "${r.broaderLoose}", so it also counts other people's searches. Treat the season as a rough guide only.` : ''));
  S(`DONE ${r.seasonal ? 'seasonal, peaks ' + r.peakMonths.join('/') + ', publish by ' + r.publishBy : 'all-year'} · trend ${r.trendLabel}${r.trend != null ? ' (' + r.trend + '%)' : ''}`);
}

main().catch(e => { S('ERROR ' + e.message); process.exitCode = 1; });
