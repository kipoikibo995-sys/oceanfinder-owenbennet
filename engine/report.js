#!/usr/bin/env node
// Report Writer's tool: builds <project>/report.html (one-page niche dashboard: score ring, charts with hover, sortable
// tables, export CSV; light and dark) from the team's files:
// analysis.json, keywords.json, profit.json, verdict.md, ideas.md, trademark.md, review-audit.md (any missing file is skipped).
//   node report.js "<project>"     -> prints "report: DONE <path>"
const path = require('path'), fs = require('fs');
const { readJ, writeJ, say } = require('./common');
const S = m => say('report', m);

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtN = n => n == null ? '–' : Number(n).toLocaleString('en-US');
const readMd = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };

// small markdown -> HTML (headings, lists, bold, tables, paragraphs)
function md(src) {
  const lines = src.replace(/\r/g, '').split('\n'), out = []; let list = null, table = null;
  const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>').replace(/\*(.+?)\*/g, '<i>$1</i>');
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } if (table) { out.push('</table>'); table = null; } };
  for (const l of lines) {
    let m;
    if (/^\s*\|/.test(l)) {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(l)) continue;
      const cells = l.trim().replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim())).map(c => { const m = /^(?:<b>)?(Strong|High|Medium|Weak|Low|\?)(?:<\/b>)?$/i.exec(c); return m ? `<span class="lv lv-${m[1] === '?' ? 'q' : m[1].toLowerCase()}">${m[1] === '?' ? 'not read' : m[1]}</span>` : c; });
      if (!table) { close(); out.push('<table class="md">'); table = 1; out.push('<tr>' + cells.map(c => `<th>${c}</th>`).join('') + '</tr>'); }
      else out.push('<tr>' + cells.map(c => `<td>${c}</td>`).join('') + '</tr>');
    } else if ((m = /^(#{1,4})\s+(.*)/.exec(l))) { close(); const h = Math.min(4, m[1].length + 2); out.push(`<h${h}>${inline(m[2])}</h${h}>`); }
    else if ((m = /^\s*[-*]\s+(.*)/.exec(l))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = /^\s*\d+[.)]\s+(.*)/.exec(l))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if (!l.trim()) close();
    else { close(); out.push(`<p>${inline(l)}</p>`); }
  }
  close(); return out.join('\n');
}

function main() {
  const project = process.argv[2];
  if (!project) throw new Error('usage: node report.js "<project>"');
  const p = readJ(path.join(project, 'project.json'), {}), a = readJ(path.join(project, 'analysis.json'));
  if (!a) throw new Error('analysis.json is missing: run analyze.js first');
  const s = a.summary, kw = readJ(path.join(project, 'keywords.json')), pr = readJ(path.join(project, 'profit.json'));
  const sym = { uk: '£', de: '€', fr: '€', it: '€', es: '€', nl: '€', ca: 'C$', au: 'A$', jp: '¥' }[s.market] || '$';
  const cut = (t, n) => { t = String(t || ''); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
  const tidy = t => t.replace(/\(?(?:page\.\w+: )?Execution context was destroyed[^)|\n]*\)?/g, 'the page did not load').replace(/(^|[.!?]\s+)[^.!?\n|]*\b[\w-]+\.(?:md|json|txt)\b[^.!?\n|]*[.!?]?/gm, '$1').replace(/^_?First screen only[^\n]*$/gm, '_A first screen, not legal advice: check the USPTO (tmsearch.uspto.gov) or a lawyer before you publish._').replace(/ {2,}/g, ' ');
  const mdOf = file => { const t = readMd(path.join(project, file)); return t && t.trim() ? md(tidy(t)) : ''; };
  const blocks = (html, drop = false) => {
    if (!html) return '';
    const parts = html.split(/(?=<h[3-5]>)/), out = [];
    let intro = '';
    for (const part of parts) {
      const m = /^<h[3-5]>(.*?)<\/h[3-5]>\s*/.exec(part);
      if (!m) { intro += part; continue; }
      const rest = part.slice(m[0].length).trim();
      if (!rest) { if (!out.length && !drop) intro += `<p class="bhead">${m[1]}</p>`; continue; } // a heading with nothing under it: a title line
      out.push({ wide: /<table/.test(rest), go: /next (step|move)/i.test(m[1]), html: `<h3>${m[1]}</h3>${rest}` });
    }
    // no half-empty rows: a block left alone on its row takes the whole row (its list then runs in two columns)
    for (let i = 0, run = 0; i <= out.length; i++) { if (i < out.length && !out[i].wide) { run++; continue; } if (run % 2) out[i - 1].wide = true; run = 0; }
    return (intro.trim() ? `<div class="intro">${intro}</div>` : '') + (out.length ? `<div class="bgrid">${out.map(b => `<div class="blk${b.wide ? ' wide' : ''}${b.go ? ' go' : ''}">${b.html}</div>`).join('')}</div>` : '');
  };
  const { salesPerDay } = require('./estimate');
  // every headline number says whether it is good news: [tone, word]; tone = good | ok | bad
  const tone = (v, good, ok, words, lowIsGood = false) => v == null ? null : (lowIsGood ? v <= good : v >= good) ? ['good', words[0]] : (lowIsGood ? v <= ok : v >= ok) ? ['ok', words[1]] : ['bad', words[2]];
  const mark = t => ({ good: '✓', ok: '–', bad: '✗' })[t[0]];
  const tag = t => t ? `<span class="tg tg-${t[0]}">${mark(t)} ${esc(t[1])}</span>` : '';
  // the trademark screen's answer for each proposed title, shown next to the title (clear names first, risky ones dropped)
  const withTrademark = (ideas, tmRaw) => {
    if (!ideas || !tmRaw) return ideas;
    const tm = tmRaw.split('\n').filter(l => /^\|/.test(l)).map(l => l.split('|').map(c => c.trim())).filter(c => /^(low|medium|high)$/i.test(c[2] || '')).map(c => ({ term: c[1].replace(/\(.*?\)/g, '').replace(/\*/g, '').trim().toLowerCase(), risk: c[2][0].toUpperCase() + c[2].slice(1).toLowerCase(), safer: c[4] || '' }));
    const lines = ideas.split('\n'), out = []; let inT = false, rows = [];
    const flush = () => { const rank = { Low: 0, Medium: 1 }; rows.filter(r => r.risk !== 'High').sort((x, y) => (rank[x.risk] ?? 0.5) - (rank[y.risk] ?? 0.5)).forEach(r => out.push(r.line)); rows = []; inT = false; };
    for (const l of lines) {
      if (/^\|\s*Title\s*\|/i.test(l)) { inT = true; out.push(l.replace(/\|\s*$/, '| Trademark |')); continue; }
      if (inT && /^\|[\s:|-]+\|\s*$/.test(l)) { out.push(l.replace(/\|\s*$/, '|---|')); continue; }
      if (inT && /^\|/.test(l)) { const title = l.split('|')[1].replace(/\*/g, '').trim().toLowerCase(); const hit = tm.find(t => t.term && (title.includes(t.term) || t.term.includes(title)));
        rows.push({ risk: hit ? hit.risk : '', line: l.replace(/\|\s*$/, `| ${hit ? hit.risk : 'not screened'} |`) }); continue; }
      if (inT) flush();
      out.push(l);
    }
    if (inT) flush();
    return out.join('\n').replace(/^Check each title against the Amazon trademark search before using it\.?\s*$/m, 'Titles the trademark screen rated High are left out. Details in the Trademark tab.');
  };
  const covers = readJ(path.join(project, 'covers.json'), {}) || {};
  const real = a.books.filter(b => !b.offTopic), isWin = b => b.bsr && b.bsr <= 100000 && (b.reviews || 0) < 100 && !b.offTopic && !b.notKdp && !b.doubt;
  // The report reads like a chart-room log: numbered parts, a margin label, hairlines instead of boxes.
  let part = 0;
  const sec = (id, label, title, body, lede = '', fold = false) => body ? `<section id="${id}"${fold ? ' class="fs"' : ''}><div class="mg"><span class="no">${String(++part).padStart(2, '0')}</span><span class="lb">${esc(label)}</span></div><div class="bd"><h2${fold ? ' tabindex="0" role="button"' : ''}>${esc(title)}</h2><div class="fb">${lede ? `<p class="lede">${lede}</p>` : ''}${body}</div></div></section>` : '';
  const fig = (v, label, hint = '', t = null) => `<div class="fig"><div class="fv">${v}</div>${tag(t)}<div class="fl">${esc(label)}</div>${hint ? `<div class="fh">${esc(hint)}</div>` : ''}</div>`;

  // ---------- charts (inline SVG / HTML, hover text in data-tip). One accent = books in the opening zone, everywhere. ----------
  const scatter = (() => {
    const pts = real.filter(b => b.bsr);
    if (pts.length < 3) return '';
    const W = 860, H = 400, L = 64, Rm = 250, T = 18, B = 46, pw = W - L - Rm, ph = H - T - B, lg = Math.log10;
    const xMax = Math.max(2, Math.ceil(lg(Math.max(...pts.map(b => (b.reviews || 0) + 1)))));
    const yLo = Math.floor(lg(Math.min(...pts.map(b => b.bsr)))), yHi = Math.max(yLo + 1, Math.ceil(lg(Math.max(...pts.map(b => b.bsr)))));
    const rMax = Math.max(...pts.map(b => b.reviews || 0)), lin = rMax < 200, xTop = Math.max(100, Math.ceil(rMax / 50) * 50);
    const X = r => lin ? L + Math.min(1, (r || 0) / xTop) * pw : L + lg((r || 0) + 1) / xMax * pw, Y = bsr => T + (lg(bsr) - yLo) / (yHi - yLo) * ph;
    const short = n => n >= 1e6 ? n / 1e6 + 'M' : n >= 1e3 ? n / 1e3 + 'k' : String(n);
    let g = '';
    for (let e = yLo; e <= yHi; e++) g += `<line class="grid" x1="${L}" x2="${L + pw}" y1="${Y(10 ** e)}" y2="${Y(10 ** e)}"/><text class="tick" x="${L - 10}" y="${Y(10 ** e) + 4}" text-anchor="end">${short(10 ** e)}</text>`;
    if (lin) for (let v = 0; v <= xTop; v += xTop / 4) g += `<line class="grid" x1="${X(v)}" x2="${X(v)}" y1="${T}" y2="${T + ph}"/><text class="tick" x="${X(v)}" y="${T + ph + 18}" text-anchor="middle">${v}</text>`;
    else for (let e = 0; e <= xMax; e++) g += `<line class="grid" x1="${X(10 ** e - 1)}" x2="${X(10 ** e - 1)}" y1="${T}" y2="${T + ph}"/><text class="tick" x="${X(10 ** e - 1)}" y="${T + ph + 18}" text-anchor="middle">${e === 0 ? '0' : short(10 ** e)}</text>`;
    const zx = X(99), zy = Math.min(T + ph, Y(100000));
    const zone = `<rect class="zone" x="${L}" y="${T}" width="${zx - L}" height="${Math.max(0, zy - T)}"/><text class="zonel" x="${L + 10}" y="${T + 18}">SELLS WITH UNDER 100 REVIEWS</text>`;
    const wins = pts.filter(isWin).sort((x, y) => x.bsr - y.bsr);
    // direct labels for the books in the opening (at most 4), stacked in the right margin with a leader line
    const two = (t, n) => { const w = String(t || '').split(/\s+/); let l1 = ''; while (w.length && (l1 + ' ' + w[0]).trim().length <= n) l1 = (l1 + ' ' + w.shift()).trim(); return [l1, cut(w.join(' '), n)]; };
    const labels = wins.slice(0, 4).map((b, i) => { const ly = T + 14 + i * 58, x = X(b.reviews), y = Y(b.bsr), [l1, l2] = two(b.title, 36);
      return `<path class="lead" d="M${x + 7} ${y}L${L + pw + 8} ${ly - 4}"/><text class="dl" x="${L + pw + 12}" y="${ly}">${esc(l1)}</text><text class="dl" x="${L + pw + 12}" y="${ly + 15}">${esc(l2)}</text><text class="dl2" x="${L + pw + 12}" y="${ly + 30}">rank ${short(Math.round(b.bsr / 100) * 100)} · ${b.reviews || 0} reviews${b.price != null ? ' · ' + sym + b.price.toFixed(2) : ''}</text>`; }).join('');
    const dots = pts.map(b => `<circle class="dot ${isWin(b) ? 'hi' : 'lo'}" cx="${X(b.reviews).toFixed(1)}" cy="${Y(b.bsr).toFixed(1)}" r="${isWin(b) ? 7 : 5.5}" data-tip="${esc(cut(b.title, 70))}|Sales rank ${fmtN(b.bsr)} · ${fmtN(b.reviews || 0)} reviews · ≈${fmtN(b.salesMonth)} sales/mo"/>`).join('');
    return `<figure class="plate"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Books by reviews and sales rank">${zone}${g}${labels}${dots}
<text class="axis" x="${L + pw / 2}" y="${H - 6}" text-anchor="middle">NUMBER OF REVIEWS — right = harder to beat</text><text class="axis" transform="translate(14 ${T + ph / 2}) rotate(-90)" text-anchor="middle">SALES RANK — higher up = sells more</text></svg>
<figcaption><span><i class="sw hi"></i>Sells with under 100 reviews (${wins.length})</span><span><i class="sw lo"></i>Other books (${pts.length - wins.length})</span><span class="fn">Each dot is one book. Each step up the rank axis sells roughly 10× more. Hover a dot for the book.</span></figcaption></figure>`;
  })();
  const hbars = (items, unit = '') => { const mx = Math.max(1, ...items.map(x => x.value)); return `<div class="hbars">${items.map(x => `<div class="hb${x.hi ? ' hi' : ''}" data-tip="${esc(x.tip || x.label)}"><span class="hl"><span class="h2l">${esc(x.label)}</span>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span><span class="ht"><i style="width:${Math.max(1.5, x.value / mx * 100).toFixed(1)}%"></i></span><span class="hv">${unit}${fmtN(x.value)}</span></div>`).join('')}</div>`; };
  const top = real.filter(b => b.salesMonth).sort((x, y) => y.salesMonth - x.salesMonth).slice(0, 8);
  const topSellers = top.length ? `<div class="chart"><h3>Who takes the sales</h3><p class="cap">Estimated copies per month (≈, from sales rank). Yellow = sells with under 100 reviews.</p>${hbars(top.map(b => ({ label: cut(b.title, 86), sub: [b.price === 0 ? 'free' : b.price != null ? sym + b.price.toFixed(2) : '', b.pageCount ? b.pageCount + ' pages' : '', (b.reviews || 0) + ' reviews'].filter(Boolean).join(' · '), value: b.salesMonth, hi: isWin(b), tip: `${cut(b.title, 70)}|≈${fmtN(b.salesMonth)} sales/mo · ${fmtN(b.reviews || 0)} reviews · ${b.price != null ? sym + b.price.toFixed(2) : ''}` })))}</div>` : '';
  const cols = (items, title, cap) => {
    if (!items.some(x => x.value)) return '';
    const W = 420, H = 200, L = 6, Rm = 6, T = 22, B = 30, pw = W - L - Rm, ph = H - T - B, mx = Math.max(...items.map(x => x.value)), step = pw / items.length, bw = Math.min(46, step - 10);
    const bars = items.map((x, i) => { const h = x.value / mx * ph, cx = L + step * i + step / 2, y = T + ph - h;
      return `<rect class="col" x="${cx - bw / 2}" y="${y}" width="${bw}" height="${h}" data-tip="${esc(x.label)}|${x.value} book${x.value === 1 ? '' : 's'}"/>${x.value ? `<text class="val" x="${cx}" y="${y - 6}" text-anchor="middle">${x.value}</text>` : ''}<text class="tick" x="${cx}" y="${T + ph + 16}" text-anchor="middle">${esc(x.label)}</text>`; }).join('');
    return `<div class="chart"><h3>${esc(title)}</h3><p class="cap">${esc(cap)}</p><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}"><line class="base" x1="${L}" x2="${W - Rm}" y1="${T + ph}" y2="${T + ph}"/>${bars}</svg></div>`;
  };
  const bucket = (edges, labels, get) => labels.map((label, i) => ({ label, value: real.filter(b => { const v = get(b); return v != null && v >= edges[i] && v < edges[i + 1]; }).length }));
  const revChart = cols(bucket([0, 11, 51, 101, 501, Infinity], ['0–10', '11–50', '51–100', '101–500', '500+'], b => b.reviews || 0), 'Reviews per book', 'Books by review count. More books on the left = easier for a new book.');
  const prices = real.map(b => b.price).filter(v => v != null);
  const priceChart = (() => {
    if (prices.length < 4) return '';
    const lo = Math.floor(Math.min(...prices)), hi = Math.ceil(Math.max(...prices)), w = Math.max(1, Math.ceil((hi - lo) / 6));
    const edges = [], labels = []; for (let v = lo; v < hi + w && labels.length < 7; v += w) { edges.push(v); labels.push(`${sym}${v}–${v + w}`); } edges.push(Infinity);
    return cols(bucket(edges, labels, b => b.price), 'List price', `Books by price. Median ${sym}${s.medianPrice != null ? s.medianPrice.toFixed(2) : '–'}.`);
  })();
  const small = [revChart, priceChart].filter(Boolean);

  // ---------- the prize: what winning looks like in this niche, from the books that already did it ----------
  const prize = (() => {
    const winners = real.filter(isWin).sort((x, y) => x.bsr - y.bsr), best = winners.filter(b => b.royaltyMonth != null).sort((x, y) => y.royaltyMonth - x.royaltyMonth)[0] || winners[0] || real.filter(b => b.salesMonth && !b.notKdp && !b.doubt).sort((x, y) => y.salesMonth - x.salesMonth)[0];
    if (!best || !best.salesMonth || (!winners.length && best.bsr > 100000)) return ''; // nobody sells: there is no prize to show
    const money = b => b.royaltyMonth != null ? b.royaltyMonth : null;
    const newest = winners.filter(b => b.ageMonths != null).sort((x, y) => x.ageMonths - y.ageMonths)[0];
    const cards = [
      (() => { const m = winners.map(money).filter(x => x != null).sort((x, y) => x - y); return m.length > 1 && m[0] !== m[m.length - 1]
        ? [`≈${sym}${fmtN(m[0])}–${fmtN(m[m.length - 1])}`, 'royalty a month, each', `what the ${m.length} low-review sellers earn; the best is “${cut(best.title, 40)}” at rank ${fmtN(best.bsr)}`]
        : [`≈${sym}${fmtN(money(best) ?? Math.round(best.salesMonth * (best.price || 0) * 0.35))}`, 'royalty a month', `what “${cut(best.title, 48)}” earns at rank ${fmtN(best.bsr)} (≈${fmtN(best.salesMonth)} copies)`]; })(),
      winners.length ? [String(winners.length), winners.length === 1 ? 'book sells with under 100 reviews' : 'books sell with under 100 reviews', `together ≈${fmtN(winners.reduce((x, b) => x + (b.salesMonth || 0), 0))} copies a month`] : ['0', 'low-review books selling yet', 'the best seller here has ' + fmtN(best.reviews || 0) + ' reviews'],
      newest ? [newest.ageMonths < 1.5 ? 'weeks' : `${String(Math.round(newest.ageMonths * 2) / 2)} months`, 'old and already selling', `“${cut(newest.title, 48)}”, published ${esc(newest.published)}, rank ${fmtN(newest.bsr)} with ${fmtN(newest.reviews || 0)} reviews`] : null,
    ].filter(Boolean);
    return `<div class="prize"><div class="ph">What a winning book earns here<span>Measured on the books that already sell in this niche. Estimates (≈) from sales rank; royalty at each book’s real trim size, black-and-white ink assumed (a colour interior earns less).</span></div><div class="pg">${cards.map(c => `<div class="pc"><div class="pv">${c[0]}</div><div class="pl">${esc(c[1])}</div><div class="pn">${esc(c[2])}</div></div>`).join('')}</div></div>`;
  })();

  // ---------- tables ----------
  const rows = [...a.books].sort((x, y) => (y.salesMonth ?? -1) - (x.salesMonth ?? -1)).map(b => `<tr data-fmt="${esc(b.fmt)}" data-bsr="${b.bsr ?? ''}" data-rev="${b.reviews ?? 0}" data-pub="${Date.parse(b.published) || ''}" data-indie="${b.indie ? 1 : 0}" data-ad="${b.sponsored ? 1 : 0}"${isWin(b) ? ' class="win"' : ''}><td class="n">${b.position}</td><td class="cv">${covers[b.asin] ? `<img alt="" class="cvi" src="${covers[b.asin]}">` : '<span class="nocv">no cover</span>'}</td><td class="t"><a href="${esc(b.url)}" target="_blank" title="${esc(b.title)}">${esc(b.title)}</a><div class="au">${esc(b.fmt)} · ${esc(b.author)}${b.sponsored ? ' · <span class="ad">ad</span>' : ''}${b.indie ? ' · indie' : ''}${b.offTopic ? ' · <span class="off">off-topic</span>' : ''}${b.notKdp ? ` · <span class="off" title="${esc(b.notKdp)}">not a KDP book</span>` : ''}${b.rankNote && !b.notKdp ? ` · <span class="off" title="${esc(b.rankNote)}">no overall sales rank yet</span>` : ''}${b.doubt ? ` · <span class="off" title="${esc(b.doubt)}">rank looks like a spike</span>` : ''}${b.editions > 1 ? ` · ${b.editions} listings` : ''}</div></td>
    <td class="n" data-v="${b.price ?? ''}">${b.price != null ? sym + b.price.toFixed(2) : '–'}</td><td class="n" data-v="${b.bsr ?? ''}">${fmtN(b.bsr)}</td>
    <td class="n" data-v="${b.salesMonth ?? ''}">${fmtN(b.salesMonth)}</td><td class="n" data-v="${b.royaltyMonth ?? ''}">${b.royaltyMonth != null ? '≈' + sym + fmtN(b.royaltyMonth) : '–'}</td>
    <td class="n" data-v="${b.reviews ?? ''}">${fmtN(b.reviews)}</td><td class="n">${b.rating ?? '–'}</td><td data-v="${b.ageMonths ?? ''}">${esc(b.published || '–')}</td><td class="n">${b.notKdp ? '–' : fmtN(b.pageCount)}</td></tr>`).join('\n');
  const kwTop = kw ? kw.keywords.slice(0, 12) : [];
  const kwRows = kw ? kw.keywords.slice(0, 60).map(k => `<tr><td>${esc(k.keyword)}</td><td class="n" data-v="${k.demand}">${k.demand}</td><td class="n">${k.words}</td></tr>`).join('') : '';
  const sc = pr ? (pr.scenarios || [pr]) : [], maxRoy = Math.max(1, ...sc.map(x => +x.royaltyPerSale || 0));
  const winR = real.filter(isWin).sort((x, y) => x.bsr - y.bsr)[0];
  const rk = [winR ? ['the best low-review seller', winR.bsr] : null, ['rank 100,000', 100000], s.medianBsr ? ['this niche’s median', Math.round(s.medianBsr)] : null].filter(Boolean);
  const perMonth = (x, bsr) => { const d = salesPerDay(bsr, { marketId: s.market, format: x.format === 'ebook' ? 'kindle' : x.format }); return d == null ? null : Math.round(d * 30 * (+x.royaltyPerSale || 0)); };
  const prRows = sc.map((x, i) => `<tr class="${i ? (x.format === 'ebook' ? '' : 'more') : 'main'}"><td class="sn">${esc(x.label || x.format)}</td><td class="n">${sym}${(+x.price).toFixed(2)}</td><td class="n">${x.printCost != null ? sym + (+x.printCost).toFixed(2) : '–'}</td><td class="n"><b>${sym}${(+x.royaltyPerSale).toFixed(2)}</b><div class="rb"><i style="width:${Math.max(3, (+x.royaltyPerSale || 0) / maxRoy * 100).toFixed(0)}%"></i></div></td>${rk.map(r => { const m = perMonth(x, r[1]); return `<td class="n">${m == null ? '–' : '≈' + sym + fmtN(m)}</td>`; }).join('')}</tr>`).join('');
  const prHead = rk.map(r => `<th class="n">a month at ${esc(r[0])}<small>rank ${fmtN(r[1])}</small></th>`).join('');

  // ---------- season ----------
  const se = readJ(path.join(project, 'season.json'));
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const seasonBody = !se ? '' : se.noData ? '' : (() => {
    const W = 860, H = 190, T = 10, pts = se.points, n = pts.length, X = i => i / Math.max(1, n - 1) * W, Y = v => T + (H - T) - v / 100 * (H - T);
    const line = pts.map((q, i) => `${X(i).toFixed(1)},${Y(q.value).toFixed(1)}`).join(' ');
    const years = [...new Set(pts.map(q => q.date.slice(0, 4)))].map(y => { const i = pts.findIndex(q => q.date.startsWith(y)); return `<line class="grid" x1="${X(i).toFixed(0)}" x2="${X(i).toFixed(0)}" y1="${T}" y2="${H}"/><text class="tick" x="${(X(i) + 4).toFixed(0)}" y="${H + 16}">${y}</text>`; }).join('');
    const hits = pts.map((q, i) => `<rect class="hit" x="${(X(i) - W / n / 2).toFixed(1)}" y="0" width="${(W / n).toFixed(1)}" height="${H}" data-tip="${esc(q.date)}|Search interest ${q.value}/100"/>`).join('');
    const mx = Math.max(1, ...se.monthly);
    const bars = se.monthly.map((v, i) => `<div class="mb${se.peakMonths.includes(MON[i]) ? ' pk' : ''}" data-tip="${MON[i]}|Average interest ${Math.round(v)}/100${se.peakMonths.includes(MON[i]) ? ' · peak month' : ''}"><div style="height:${Math.max(2, Math.round(v / mx * 84))}px"></div><span>${MON[i]}</span></div>`).join('');
    return `<div class="figs four">${fig(se.seasonal ? 'Seasonal' : 'All year', 'season', se.seasonal ? 'peaks ' + se.peakMonths.join(', ') : 'sells the whole year')}${fig(se.publishBy || '–', 'publish by', se.publishBy ? 'about 2 months before the peak' : '')}${fig(esc(se.trendLabel), 'trend, 12 months', se.trend != null ? (se.trend > 0 ? '+' : '') + se.trend + '% vs the year before' : '')}${fig(se.lowMonths.join(', ') || '–', 'quiet months')}</div>
<figure class="plate"><svg viewBox="0 0 ${W} ${H + 22}">${years}<line class="base" x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}"/><polygon class="area" points="0,${Y(0)} ${line} ${W},${Y(0)}"/><polyline class="line" points="${line}"/>${hits}</svg><figcaption><span class="fn">Search interest on Google, 0–100, five years (${esc(se.geo)})${se.broader ? `, for the broader phrase “${esc(se.broader)}”: the exact phrase has too few searches` : ''}. Interest, not book sales.${se.broaderLoose ? ` <b>Rough guide only:</b> “${esc(se.broader)}” does not say “${esc(se.broaderLoose)}”, so it also counts searches by other people.` : ''}</span></figcaption></figure>
<h3>The year, month by month</h3><div class="months">${bars}</div><p class="cap">Coloured = peak months.</p>`;
  })();

  // ---------- platforms + the written parts ----------
  const pl = readJ(path.join(project, 'platforms.json'));
  const plRows = (readMd(path.join(project, 'platforms.md')) || '').split('\n').filter(l => /^\|/.test(l)).map(l => l.split('|').map(c => c.replace(/\*/g, '').trim()));
  const inMd = x => plRows.some(c => (c[1] || '').toLowerCase().includes(String(x.name).toLowerCase()) && /^(strong|medium|weak|low)$/i.test(c[2] || ''));
  // every platform name in the table opens that platform's own search for this topic
  const linkPl = html => !pl ? html : html.replace(/<tr><td>([\s\S]*?)<\/td>/g, (m0, cell) => {
    let out = cell; const marks = [];
    for (const x of [...pl.platforms].filter(x => x.url && x.name).sort((a, b) => b.name.length - a.name.length)) {
      const nm = esc(x.name), i = out.toLowerCase().indexOf(nm.toLowerCase()); if (i < 0) continue; // the cell is HTML: "Barnes &amp; Noble"
      marks.push(`<a href="${esc(x.url)}" target="_blank" rel="noopener" data-tip="${esc(x.name)}|Open this search on ${esc(x.name)}">${out.slice(i, i + nm.length)} ↗</a>`);
      out = out.slice(0, i) + `\u0001${marks.length - 1}\u0002` + out.slice(i + nm.length);
    }
    return '<tr><td>' + out.replace(/\u0001(\d+)\u0002/g, (_, n) => marks[+n]) + '</td>';
  });
  const plState = x => /covered by|tab only/i.test(x.note || '') ? 'skip' : inMd(x) ? 'ok' : x.ok && (x.topicHits || 0) > 0 && !/sign-in|no results/i.test(x.note || '') ? 'ok' : /no results/i.test(x.note || '') ? 'none' : 'no';
  const plAll = pl ? pl.platforms.filter(x => plState(x) !== 'skip') : [], plRead = plAll.filter(x => plState(x) === 'ok'), plNone = plAll.filter(x => plState(x) === 'none');
  const chips = pl ? `<h3>${plRead.length} of ${plAll.length} platforms had this topic</h3><p class="cap">${plNone.length ? plNone.length + ' answered “nothing here”. ' : ''}${plAll.length - plRead.length - plNone.length} could not be read (sign-in, blocked or did not load): open those yourself.</p><div class="chips">${plAll.map(x => `<a class="chip ${plState(x) === 'ok' ? 'ok' : 'no'}" href="${esc(x.url)}" target="_blank" data-tip="${esc(x.name)}|${plState(x) === 'ok' ? 'Read by the team' : plState(x) === 'none' ? 'Searched: nothing on this topic' : 'Not read' + (x.note ? ': ' + esc(/Execution context|net::|Timeout|page\.|Target/i.test(x.note) ? 'the page did not load' : x.note) : '')} · click to open">${esc(x.name)}</a>`).join('')}</div><p class="cap">Every name is a link: it opens that platform’s own search for this topic. Solid = the topic is there. Dashed = nothing found or not read: click to look yourself.</p>` : '';
  const foldRows = (html, keep, what) => html.replace(/<table class="md">([\s\S]*?)<\/table>/, (m0, inner) => {
    const rows = inner.match(/<tr>[\s\S]*?<\/tr>/g) || []; if (rows.length - 1 <= keep + 1) return m0;
    const rank = r => /lv-strong/.test(r) ? 0 : /lv-medium/.test(r) ? 1 : 2, data = rows.slice(1).map((r, i) => [r, i]).sort((x, y) => rank(x[0]) - rank(y[0]) || x[1] - y[1]).map(x => x[0]);
    return `<div class="fold"><table class="md">${rows[0]}${data.map((r, i) => i < keep ? r : r.replace('<tr>', '<tr class="more">')).join('')}</table></div><button class="morebtn" data-more="Show ${data.length - keep} more ${what}" data-less="Show fewer">Show ${data.length - keep} more ${what}</button>`; });
  const tabs = [['Other platforms', (plRead.length ? foldRows(linkPl(mdOf('platforms.md')).replace(/<tr>(?:(?!<\/tr>)[\s\S])*?lv-q(?:(?!<\/tr>)[\s\S])*?<\/tr>/g, '').replace(/<p>(?:Not read|Look in your browser)[\s\S]*?<\/p>/g, ''), 5, 'platforms') : '') + chips], ['Title ideas', (t => t && t.trim() ? md(tidy(withTrademark(t, readMd(path.join(project, 'trademark.md'))))) : '')(readMd(path.join(project, 'ideas.md')))], ['Trademark', mdOf('trademark.md')], ['Reader reviews', /^\s*<p>No reviews could be read/i.test(mdOf('review-audit.md')) || !mdOf('review-audit.md') ? ((p.extras || []).includes('reviews') ? `<p>No reader reviews to read here: ${(s.medianReviews || 0) < 10 ? 'the books on this page have too few reviews for Amazon to sum them up (the middle book has ' + (s.medianReviews || 0) + ')' : 'Amazon did not show its review summaries to the team this time'}. That is a finding too: few reviews means few buyers.</p>` : '') : mdOf('review-audit.md')]].filter(t => t[1]);
  const tabsBody = tabs.length ? `<div class="tabbar" role="tablist">${tabs.map((t, i) => `<button role="tab" class="tab${i ? '' : ' on'}" data-tab="${i}">${esc(t[0])}</button>`).join('')}</div>${tabs.map((t, i) => `<div class="pane prose${i ? '' : ' on'}" data-pane="${i}"><h3 class="ptitle">${esc(t[0])}</h3>${blocks(t[1], true)}</div>`).join('')}` : '';

  // ---------- the score as a sounding on a scale ----------
  const [vHead, vTail] = String(s.verdict).split(/\s+—\s+/);
  const sound = (label, t, v, hint) => `<div class="snd snd-${t[0]}" data-tip="${esc(label)}: ${esc(t[1])}|${esc(hint)} Sub-score ${v}/100."><span>${esc(label)}</span><div class="sl"><i style="width:${Math.max(4, Math.min(100, v))}%"></i></div><b>${mark(t)} ${esc(t[1])}</b></div>`;
  const scale = `<div class="scale" role="img" aria-label="Niche score ${s.nicheScore} out of 100: ${esc(s.verdict)}"><div class="mk" style="--to:${s.nicheScore}%"><b>${s.nicheScore}</b></div>
<div class="zs"><span style="flex:45" class="${s.nicheScore < 45 ? 'in' : ''}"></span><span style="flex:20" class="${s.nicheScore >= 45 && s.nicheScore < 65 ? 'in' : ''}"></span><span style="flex:35" class="${s.nicheScore >= 65 ? 'in' : ''}"></span></div>
<div class="tk"><span style="left:0">0</span><span style="left:45%">45</span><span style="left:65%">65</span><span style="left:100%">100</span></div>
<div class="zl"><span class="${s.nicheScore < 45 ? 'in' : ''}">Red ocean</span><span class="${s.nicheScore >= 45 && s.nicheScore < 65 ? 'in' : ''}">Worth a look</span><span class="${s.nicheScore >= 65 ? 'in' : ''}">Blue ocean</span></div></div>`;
  let verdictMd = mdOf('verdict.md'), nextStep = '';
  verdictMd = verdictMd.replace(/<p>([\s\S]*?)<\/p>/, (m0, t) => { const parts = t.split(/(?<=[.!?])\s+(?=[A-Z0-9“"])/).filter(x => x.trim()); return parts.length > 2 ? `<ul class="why">${parts.map(x => `<li>${x}</li>`).join('')}</ul>` : m0; });
  verdictMd = verdictMd.replace(/<h[3-5]>\s*Season\s*<\/h[3-5]>\s*<p>\s*No season data[\s\S]*?(?=<h[3-5]>|$)/i, '').replace(/<h[3-5]>\s*Money\s*<\/h[3-5]>[\s\S]*?(?=<h[3-5]>|$)/i, '');
  verdictMd = verdictMd.replace(/<h[3-5]>\s*Next (?:step|move)s?\s*<\/h[3-5]>([\s\S]*?)(?=<h[3-5]>|$)/i, (m0, body) => { nextStep = body.trim(); return ''; });
  const backend = mdOf('backend-keywords.md');
  const date = new Date().toLocaleDateString('en-US', { dateStyle: 'long' });
  // how long the research took: the scan stamped the start, the first report closes it (a later rebuild keeps the number)
  const tm = readJ(path.join(project, 'timing.json'), null);
  if (tm && tm.startedAt && !(tm.finishedAt && tm.finishedAt > tm.startedAt)) { tm.finishedAt = new Date().toISOString(); tm.minutes = Math.max(1, Math.round((Date.now() - new Date(tm.startedAt)) / 60000)); try { writeJ(path.join(project, 'timing.json'), tm); } catch {} }
  const took = tm && tm.minutes && tm.minutes <= 180 ? ` · researched in ${tm.minutes} min` : '';

  const minorFigs = `<div class="figs minor lite">${fig(`${s.under100k}/${s.withBsr}`, 'books that sell (rank < 100k)', '', tone(s.under100k / Math.max(1, s.withBsr), 0.6, 0.35, ['Many', 'Some', 'Few']))}${fig(s.newBooks != null ? `${s.newSellers}/${s.newBooks}` : s.newSellers, 'new books that sell', '', s.newBooks ? tone(s.newSellers / s.newBooks, 0.4, 0.2, ['Many', 'Some', 'Few']) : null)}${fig(s.indieShare == null ? '–' : s.indieShare + '%', 'self-published', '', tone(s.indieShare, 60, 30, ['Indie-friendly', 'Mixed', 'Publishers']))}${fig(s.medianPrice != null ? sym + s.medianPrice.toFixed(2) : '–', 'median price')}${fig(s.sponsoredShare + '%', 'ads on the page', '', tone(s.sponsoredShare, 15, 30, ['Few', 'Some', 'Heavy'], true))}${fig(s.avgRating || '–', 'average rating')}</div>`;
  // --- the answer in plain words: built from the numbers, so it can never promise more than the page shows ---
  const royal = real.filter(b => b.bsr && b.royaltyMonth != null && !b.notKdp && !b.doubt).map(b => b.royaltyMonth).sort((x, y) => x - y);
  const newRoy = real.filter(b => b.bsr && b.royaltyMonth != null && b.ageMonths != null && b.ageMonths <= 12).map(b => b.royaltyMonth);
  const answer = (() => {
    const note = `<p class="sm">From the ${s.withBsr} books with a sales rank on Amazon’s first page${p.pages > 1 ? 's' : ''} today${s.notKdp ? ` (${s.notKdp} more are not KDP books: spiral notebooks and the like)` : ''}. A small sample: read it as a rough guide, not a promise of what your book will earn.</p>`;
    const thin = s.withBsr < 5 || /^NOT ENOUGH DATA/i.test(s.verdict || '');
    if (thin) return `<div class="ans"><p><b>Too few books to tell.</b></p><ul><li>Only ${s.withBsr} book${s.withBsr === 1 ? '' : 's'} on this page ${s.withBsr === 1 ? 'has' : 'have'} a sales rank. That is too few to judge a niche.</li><li>The score below is a rough number from that small sample: do not decide on it.</li><li>Try a wider phrase (fewer words), then look again.</li></ul>${note}</div>`;
    const proof = real.filter(b => b.bsr && b.bsr <= 100000 && !b.notKdp && !b.doubt).length;
    if (!proof) return `<div class="ans"><p><b>Not proven. No book like yours sells well here today.</b></p><ul><li>None of the ${s.withBsr} ranked books is under sales rank 100,000 (about one sale a day or more).</li>${royal.length ? `<li>The best one earns about <b>${sym}${fmtN(royal[royal.length - 1])} a month</b>.</li>` : ''}<li>People may want this, but Amazon does not show buyers yet. Try a wider phrase, or publish knowing it is a bet.</li></ul>${note}</div>`;
    if (!royal.length) return '';
    const go = s.nicheScore >= 65 ? 'Yes. This is a good place for a new book.' : s.nicheScore >= 45 ? 'Yes, if you make the right kind of book.' : 'Not this one. Try a narrower idea.';
    const mid = royal.length % 2 ? royal[royal.length >> 1] : Math.round((royal[royal.length / 2 - 1] + royal[royal.length / 2]) / 2);
    const cap = [50, 100, 150, 250, 500, 1000].find(c => newRoy.filter(v => v < c).length >= newRoy.length * 2 / 3);
    return `<div class="ans"><p><b>${go}</b></p><ul><li>The best book here earns about <b>${sym}${fmtN(royal[royal.length - 1])} a month</b>.</li><li>A middle book earns about <b>${sym}${fmtN(mid)} a month</b>.</li>${s.newBooks ? `<li>${s.newSellers} of the ${s.newBooks} books published in the last 12 months ${s.newSellers === 1 ? 'sells' : 'sell'} (sales rank under 100,000).</li>` : ''}</ul>${note}</div>`;
  })();
  const means = s.withBsr < 5 || /^NOT ENOUGH DATA/i.test(s.verdict || '') ? 'a rough number: too few books here have a sales rank to judge' : s.nicheScore >= 80 ? 'a rare find: people buy, and few strong books stand in the way' : s.nicheScore >= 65 ? 'good: a new book has a real chance' : s.nicheScore >= 45 ? 'you can do it, but it is not easy money' : 'hard: too crowded, or too few buyers';

  // --- the plan: what to do, top to bottom, with a box to tick ---
  const sectionOf = (t, re) => { const hit = String(t || '').split(/^(?=## )/m).find(x => re.test(x.split('\n')[0])); return hit ? hit.replace(/^[^\n]*\n/, '').trim() : ''; };
  const ideasRaw = readMd(path.join(project, 'ideas.md')) || '', ideasT = withTrademark(ideasRaw, readMd(path.join(project, 'trademark.md'))) || '';
  const winsP = real.filter(isWin).sort((x, y) => x.bsr - y.bsr);
  const plan = (() => {
    const steps = [];
    const blue = sectionOf(ideasRaw, /blueprint/i), med = pr && pr.medianPages;
    steps.push(['Make the inside of the book', blue ? md(tidy(blue)) : `<p>About ${med || 120} pages. Look inside the best sellers below (“Look inside” on Amazon) and plan your own pages. Do not copy theirs.</p>`]);
    const cv = winsP.concat(real.filter(b => b.bsr && !isWin(b)).sort((x, y) => x.bsr - y.bsr)).filter(b => covers[b.asin]).slice(0, 3);
    steps.push(['Design the cover', (cv.length ? `<div class="cvs">${cv.map(b => `<figure><img class="cvi" alt="" src="${covers[b.asin]}"><figcaption>≈${fmtN(b.salesMonth)} copies a month</figcaption></figure>`).join('')}</div>` : '') + `<p>These are the covers that sell best here. See what they share (colours, big words, style). Make yours fit in, but look different. Never copy a cover.</p>`]);
    const titles = sectionOf(ideasT, /title/i).split('\n').filter(l => /^\|/.test(l)).map(l => l.split('|').map(c => c.trim())).filter(c => /^low$/i.test(c[c.length - 2] || '')).slice(0, 3);
    if (titles.length) steps.push(['Pick your title and subtitle', `<p>These names passed the first trademark check:</p><ol>${titles.map(c => `<li><b>${esc(c[1])}</b>: ${esc(c[2])}</li>`).join('')}</ol><p class="sm">A first check only. Search the name on tmsearch.uspto.gov before you publish.</p>`]);
    const hook = sectionOf(ideasRaw, /description/i);
    if (hook) steps.push(['Paste the book description', `<div class="copy" id="hook">${md(tidy(hook))}</div><button class="cpy" data-copy="hook">Copy the text</button>`]);
    const kws = sectionOf(readMd(path.join(project, 'backend-keywords.md')), /keyword/i).split('\n').map(l => l.replace(/^[-*\d.\s]+/, '').trim()).filter(Boolean).slice(0, 7);
    const cats = {}; for (const b of (winsP.length ? winsP : real.filter(x => x.bsr && !x.notKdp).sort((x, y) => x.bsr - y.bsr).slice(0, 5))) for (const m of String(b.subRanks || '').matchAll(/#[\d,.]+\s+(?:in\s+)?([^|#]+)/g)) cats[m[1].trim()] = (cats[m[1].trim()] || 0) + 1;
    const top3 = Object.entries(cats).sort((x, y) => y[1] - x[1]).slice(0, 3).map(x => x[0]);
    const main = String(s.keyword || '').toLowerCase();
    const sug = kws.length ? [] : ((kw && kw.keywords) || []).filter(k => k.keyword !== main && k.keyword.length <= 50).slice(0, 7).map(k => ({ k: k.keyword, wide: k.from === 'broader' }));
    const have = kws.concat(sug.map(x => x.k));
    const fill = (s.titlePhrases || []).map(x => x.phrase).filter(ph => !have.some(k => k.toLowerCase().includes(ph))).slice(0, Math.max(0, 7 - have.length));
    const nBox = have.length + fill.length;
    if (nBox || top3.length) steps.push(['Fill in keywords and categories', (nBox ? `<p>${nBox >= 7 ? 'Type these in the 7 keyword boxes:' : `KDP has 7 keyword boxes. The data backs ${nBox} today:`}</p><ul class="kwp">${kws.map(k => `<li>${esc(k)}</li>`).join('')}${sug.map(x => `<li>${esc(x.k)}${x.wide ? ' <span class="src">from a wider search</span>' : ''}</li>`).join('')}${fill.map(k => `<li>${esc(k)} <span class="src">from best sellers’ titles</span></li>`).join('')}</ul>${fill.length ? `<p class="sm">${have.length} ${have.length === 1 ? 'phrase comes' : 'phrases come'} from Amazon’s search box. The other ${fill.length} are phrases the ranked books share in their titles.</p>` : ''}${nBox < 7 ? `<p class="sm">Leave the other ${7 - nBox} boxes empty, or add words that describe your own book. Never type brand names or other authors’ names.</p>` : ''}` : '') + (top3.length ? `<p>Categories the ${winsP.length ? 'best sellers' : 'ranked books'} are in:</p><ul>${top3.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : '')]);
    const rec = pr && pr.recommend, sc0 = pr && pr.scenarios && pr.scenarios[0];
    const price = rec ? sym + (+rec.price).toFixed(2) : s.medianPrice != null ? sym + s.medianPrice.toFixed(2) : null;
    steps.push(['Set the price and the size', `<p>${price ? `Price: <b>${price}</b> (${rec ? `rounded from the middle paperback price here${rec.priceFrom != null && rec.priceFrom < 3 ? `; only ${rec.priceFrom} paperback${rec.priceFrom === 1 ? ' has' : 's have'} a price on this page, so take it as a starting guess` : ''}` : 'the middle price here'}). ` : ''}${rec ? `Page size: <b>${esc(rec.size)}</b>, the size most books here use. Pages: <b>about ${rec.pages}</b>. ` : s.commonTrim ? `Page size: <b>${s.commonTrim === 'large' ? 'large, like 8.5 x 11 inches' : 'regular, like 6 x 9 inches'}</b>, the size most sellers use. ` : ''}${sc0 ? `You keep about <b>${sym}${(+sc0.royaltyPerSale).toFixed(2)}</b> for each copy sold (black-and-white print).` : ''}</p>`]);
    steps.push(['Choose when to publish', se && !se.noData ? `<p>${se.seasonal ? `This topic has a season. Most searches come in <b>${esc(se.peakMonths.join(', '))}</b>. Publish by <b>${esc(se.publishBy || 'two months before')}</b> so the book has time to climb.` : 'People search for this all year. Publish as soon as the book is ready.'}${se.broaderLoose ? ` This comes from the wider phrase “${esc(se.broader)}”, which also counts other audiences: a rough guide only.` : ''}</p>` : `<p>There is no clear season in the search data. Publish as soon as the book is ready.</p>`]);
    steps.push(['After you publish: get your first reviews', `<ul>${(s.reviewsToBeat ?? s.medianReviews ?? 0) >= 10 ? `<li>The books that sell here have about <b>${fmtN(s.reviewsToBeat ?? s.medianReviews)}</b> reviews. That is your goal.</li>` : '<li>The books here have almost no reviews. Your first <b>5 to 10 honest reviews</b> already put you ahead of them.</li>'}<li>Add a short page at the end of the book that asks the buyer for an honest review.</li><li>Tell friends, your email list or your social followers that the book is out.</li>${s.nicheScore >= 45 ? '<li>Run a small Amazon ad on your main keyword so the first buyers find the book.</li>' : '<li>Do not spend on ads here: the whole page sells too few copies to pay an ad back.</li>'}<li>Never pay for reviews or trade gifts for them. Amazon bans this and can close your account.</li></ul>`]);
    return `<ol class="plan">${steps.map((x, i) => `<li><label><input type="checkbox" data-k="${i}"><span>${esc(x[0])}</span></label><div class="pb prose">${x[1]}</div></li>`).join('')}</ol>`;
  })();

  // Every part the customer asked for and the team could not bring back: one line each, with what to do.
  const notDone = (() => {
    const ex = p.extras || [], has = f => { const t = readMd(path.join(project, f)); return !!(t && t.trim().length > 40); }, miss = [];
    const two = real.filter(b => b.url && (b.reviews || 0) > 0).sort((x, y) => (y.reviews || 0) - (x.reviews || 0)).slice(0, 2);
    if (!kw) miss.push(['Keywords', 'Amazon’s search suggestions could not be read. Type the niche in Amazon’s search box and note what it offers.']);
    if (!se) miss.push(['Season', 'Google Trends did not answer, so there is no season curve. Look the phrase up on trends.google.com (5 years).']);
    if (ex.includes('platforms') && !pl && !has('platforms.md')) miss.push(['Other platforms', 'The other sites could not be read this time.']);
    if (ex.includes('ideas') && !has('ideas.md')) miss.push(['Title ideas', 'The title ideas were not written.']);
    if (ex.includes('trademark') && !has('trademark.md')) miss.push(['Trademark check', 'The trademark screen did not run. Search your title on tmsearch.uspto.gov before you publish.']);
    if (ex.includes('reviews') && !has('review-audit.md') && two.length) miss.push(['Reader reviews', 'No review could be read by the team. Read them yourself on these books: ' + two.map(b => `<a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(cut(b.title, 60))}</a> (${(b.reviews || 0).toLocaleString('en-US')} reviews)`).join(' and ') + '.']);
    return miss.length ? `<p class="slim"><b>Not in this report</b> ${miss.length} part${miss.length > 1 ? 's' : ''} could not be done. In My niches, press “Ask the Director” to run ${miss.length > 1 ? 'them' : 'it'} again.</p>` + miss.map(m => `<p class="slim"><b>${esc(m[0])}</b> ${m[1]}</p>`).join('') : '';
  })();
  const body = [
    sec('verdict', 'Verdict', 'Should you publish here?', verdictMd || prize ? prize + `<div class="prose verdict">${blocks(verdictMd.replace(/^<h[1-6]>.*?<\/h[1-6]>\s*/, ''))}</div>` : ''),
    sec('plan', 'Your plan', 'What to do, step by step', plan, 'Work from the top to the bottom. Tick each box when it is done.'),
    `<div class="xdiv"><div><b>The details</b><span>Every number behind the plan. For when you want to dig deeper.</span></div><button id="openall">Open all</button></div>`,
    sec('market', 'Amazon', 'The market at a glance', minorFigs + (scatter || '') + (topSellers ? `<div class="cgrid n1">${topSellers}</div>` : '') + (small.length ? `<div class="cgrid n${small.length}">${small.join('')}</div>` : ''), `Every book on the first page, placed by how well it sells and how many reviews protect it. The shaded corner holds the books that sell with under 100 reviews: proof a new book can get in.`, true),
    sec('books', 'Books', 'The books on the page', `<div class="tools"><input id="q" placeholder="Filter titles…"><label><input type="checkbox" id="noads"> hide ads</label><label><input type="checkbox" id="fwin"> low-review sellers only</label><label><input type="checkbox" id="findie"> indie only</label><select id="ffmt"><option value="">All formats</option><option>paperback</option><option>hardcover</option><option>ebook</option></select>
<span class="grp">Rank <input type="number" id="fbmin" placeholder="min"> – <input type="number" id="fbmax" placeholder="max"></span><span class="grp">Reviews ≤ <input type="number" id="frev" placeholder="any"></span><span class="grp">Published after <input type="date" id="fpub"></span><span id="fcount" class="au"></span><button onclick="csv('booksT')">Export CSV</button></div>
<div class="scroll all"><table id="booksT"><thead><tr><th class="n" data-tip="Position on Amazon|Where the book sits in Amazon’s search results">Pos.</th><th>Cover</th><th>Title</th><th class="n">Price</th><th class="n">Rank (BSR)</th><th class="n">Sales/mo</th><th class="n" data-tip="Author royalty a month|Estimate: copies × (KDP royalty − print cost at this book’s trim and page count, black-and-white ink assumed)">Royalty/mo</th><th class="n">Reviews</th><th class="n">★</th><th>Published</th><th class="n">Pages</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="cap">Best sellers first. Yellow-marked rows sell (rank under 100,000) with fewer than 100 reviews. Click a column to sort.${s.offTopic ? ` ${s.offTopic} general bestsellers on the page are marked off-topic and left out of the score and the charts.` : ''}</p>`, '', true),
    kw ? sec('keywords', 'Keywords', 'What readers type', `<div class="two">` + `<div class="chart"><h3>Amazon search suggestions</h3><p class="cap">Demand 0–100: how early Amazon's search box suggests the phrase.${kw.keywords.length < 8 ? ' Amazon offered only a few suggestions today.' : ''}</p>${kwTop.length && kwTop.length < 6 ? `<div class="kwl">${kwTop.map(k => `<span data-tip="${esc(k.keyword)}|Demand ${k.demand}/100: how early Amazon suggests it"><b>${k.demand}</b>${esc(k.keyword)}</span>`).join('')}</div>` : kwTop.length ? hbars(kwTop.map(k => ({ label: k.keyword, value: k.demand, tip: `${k.keyword}|Demand ${k.demand}/100 · ${k.words} words` }))) : '<p class="cap">No suggestions today.</p>'}</div>`
      + (backend ? `<div class="prose side">${blocks(backend, true)}</div>` : '') + `</div>`
      + `${kw.keywords.length > 12 ? `<details><summary>All ${Math.min(60, kw.keywords.length)} keywords</summary>` : '<div hidden>'}<div class="tools"><button onclick="csv('kw')">Export CSV</button></div><div class="scroll"><table id="kw"><thead><tr><th>Keyword</th><th class="n">Demand</th><th class="n">Words</th></tr></thead><tbody>${kwRows}</tbody></table></div>${kw.keywords.length > 12 ? '</details>' : '</div>'}`, '', true) : '',
    se && se.noData ? `<p class="slim"><b>Season</b> Google has too few searches for this exact phrase to draw a season curve. Common for narrow niches.</p>` : sec('season', 'Season', 'When it sells', seasonBody, '', true),
    sec('insights', 'Findings', 'What the team brought back', tabsBody, '', true),
    notDone,
    pr ? sec('profit', 'Money', 'What a book earns here', `<div class="scroll all fold"><table class="money"><thead><tr><th>If you publish…</th><th class="n">Price</th><th class="n">Print cost</th><th class="n">Royalty / sale</th>${prHead}</tr></thead><tbody>${prRows}</tbody></table></div>${sc.filter((x, i) => i && x.format !== 'ebook').length ? `<button class="morebtn" data-more="Show ${sc.filter((x, i) => i && x.format !== 'ebook').length} more options (price, trim, colour, hardcover)" data-less="Show fewer">Show ${sc.filter((x, i) => i && x.format !== 'ebook').length} more options (price, trim, colour, hardcover)</button>` : ''}<p class="cap">Royalty per sale, then estimated royalty a month if your book holds that sales rank${pr.medianPages ? ` (${pr.medianPages} pages, the niche median)` : ''}. The first row uses the trim the books in this niche really have. Black-and-white ink unless the row says colour. KDP rates are approximate: confirm in KDP's own calculator.</p>`, '', true) : '',
  ].join('\n');
  const navIds = [['verdict', 'Verdict'], ['plan', 'Your plan'], ['market', 'Chart'], ['books', 'Books'], ['keywords', 'Keywords'], ['season', 'Season'], ['insights', 'Findings'], ['profit', 'Money']].filter(n => body.includes(`<section id="${n[0]}"`));

  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Barlow:wght@400;500;600&family=JetBrains+Mono:wght@400;600&display=swap">
<title>OceanFinder · ${esc(s.keyword)}</title><style>
:root{--good:#12805c;--warn:#8a6500;--bad:#c2362b;color-scheme:light;--bg:#fff;--ink:#07212f;--mut:#566974;--hair:#dde5ea;--tint:#f0f5f7;--deep:#06283d;--hi:#ffc400;--bar:#0e7fa3;--lo:#8aa0ad;--rule:#07212f;--grid:#e4ebef;--wash:#ffc4001f;--paper:#fff;
--disp:"Barlow Condensed","Arial Narrow","Roboto Condensed",sans-serif;--sans:"Barlow","Segoe UI",system-ui,sans-serif;--mono:"JetBrains Mono",ui-monospace,Consolas,Menlo,monospace}
@media (prefers-color-scheme:dark){:root{--good:#5fe0a0;--warn:#ffc400;--bad:#ff8f7d;color-scheme:dark;--bg:#04141d;--ink:#eaf2f6;--mut:#8fa6b3;--hair:#153244;--tint:#0a2231;--deep:#082b40;--bar:#3fb8dc;--lo:#5e8aa3;--rule:#eaf2f6;--grid:#153244;--paper:#04141d}}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.55 var(--sans)}
a{color:inherit;text-decoration:underline;text-decoration-color:var(--lo);text-underline-offset:3px}a:hover{text-decoration-color:var(--bar)}
.wrap{max-width:1160px;margin:0 auto;padding:0 28px}
/* the top of the report is one deep-water block: name, score, the four soundings */
body>.wrap:first-child{max-width:none;background:var(--deep);color:#fff;padding:0 max(28px,calc((100vw - 1160px)/2 + 28px));--ink:#fff;--mut:#dbe7ee;--hair:#1c4a63;--rule:#2f6f8f;--paper:var(--deep);--good:#5fe0a0;--warn:#ffc400;--bad:#ff8f7d}
.mast{display:flex;justify-content:space-between;gap:16px;padding:16px 0;border-bottom:1px solid var(--hair);font:600 13px/1 var(--disp);letter-spacing:.14em;text-transform:uppercase}.mast span:first-child{color:var(--hi)}.mast span:last-child{color:var(--mut);font-weight:500}
.hero{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:64px;padding:46px 0 44px;align-items:end}
.kick{font:600 13px/1 var(--disp);letter-spacing:.16em;text-transform:uppercase;color:var(--mut);margin-bottom:12px}
h1{font:700 clamp(46px,7.2vw,104px)/.9 var(--disp);text-transform:uppercase;letter-spacing:-.005em;margin:0;text-wrap:balance}h1 em{font-style:normal}
.call{font:500 20px/1.3 var(--sans);margin:22px 0 0}.call b{display:inline-block;background:var(--hi);color:#07212f;font:700 20px/1 var(--disp);letter-spacing:.06em;text-transform:uppercase;padding:6px 10px 5px;margin-right:8px}
.ans{margin-top:18px;max-width:560px}.ans p{margin:0 0 6px;font:500 19px/1.4 var(--sans)}.ans ul{margin:0 0 8px;padding-left:20px;font-size:17px;line-height:1.5}.ans li b{color:var(--hi)}.ans .sm,.sm{font:400 13.5px/1.4 var(--sans)!important;color:var(--mut)}.means{margin:14px 0 0;font-size:16px;color:var(--mut)}.means b{color:#fff}.gl{border-bottom:1px dotted currentColor;cursor:help}.plan{list-style:none;margin:0;padding:0;counter-reset:st}.plan>li{counter-increment:st;border-top:2px solid var(--rule);padding:16px 0 18px}.plan label{display:flex;align-items:center;gap:14px;cursor:pointer;font:700 24px/1.15 var(--disp);letter-spacing:.03em;text-transform:uppercase}.plan label span::before{content:counter(st) ". ";color:var(--mut)}.plan input{width:26px;height:26px;flex:none;accent-color:#12805c;padding:0}.pb{margin:10px 0 0 40px;font-size:17px;max-width:820px}.plan li.dn label span{text-decoration:line-through;color:var(--mut)}.plan li.dn .pb{display:none}.pb table{font-size:15px}.cvs{display:flex;gap:16px;margin:4px 0 12px}.cvs figure{margin:0}.cvs img{display:block;height:170px;width:auto;border:1px solid var(--hair);cursor:zoom-in}.cvs figcaption{display:block;font:12px var(--mono);color:var(--mut);margin-top:5px}.src{font:11.5px var(--mono);color:var(--mut);margin-left:6px}.copy{background:var(--tint);padding:14px 16px;border-left:4px solid var(--hi)}.cpy{margin-top:10px}.kwp{columns:2;column-gap:40px}.xdiv{display:flex;justify-content:space-between;align-items:center;gap:20px;background:var(--deep);color:#fff;padding:18px 22px;margin-top:44px}.xdiv b{display:block;font:700 26px/1 var(--disp);letter-spacing:.06em;text-transform:uppercase}.xdiv span{font-size:15px;color:#dbe7ee}.xdiv button{background:var(--hi);color:#07212f;white-space:nowrap}section.fs{padding:20px 0 18px}section.fs .mg{float:left;margin:9px 14px 0 0}section.fs h2{font-size:30px;margin:0;cursor:pointer;display:flex;justify-content:space-between;align-items:center;padding:4px 0}section.fs h2::after{content:"+ open";font:600 14px/1 var(--disp);letter-spacing:.12em;color:var(--mut);border:1px solid var(--hair);padding:8px 10px}section.fs.open h2::after{content:"– close"}section.fs h2:hover::after{background:var(--hi);color:#07212f;border-color:var(--hi)}section.fs .fb{display:none}section.fs.open .fb{display:block;padding-top:16px}
.scale{position:relative;padding-top:112px}.mk{position:absolute;top:0;left:0;transform:translateX(-50%);animation:slide 1.1s cubic-bezier(.2,.8,.2,1) .15s both}@keyframes slide{from{left:0}to{left:var(--to)}}
.mk b{display:block;font:700 112px/.9 var(--disp);white-space:nowrap}.mk::after{content:"";position:absolute;left:50%;top:98px;margin-left:-7px;border:7px solid transparent;border-top:10px solid var(--hi)}
.zs{display:flex;height:12px;gap:3px}.zs span{background:#ffffff26}.zs span.in{background:var(--hi)}
.tk{position:relative;height:16px;margin-top:8px;font:12px/1 var(--mono);color:var(--mut)}.tk span{position:absolute;transform:translateX(-50%)}.tk span:first-child{transform:none}.tk span:last-child{transform:translateX(-100%)}
.zl{display:flex;justify-content:space-between;margin-top:8px;font:600 13px/1 var(--disp);letter-spacing:.14em;text-transform:uppercase;color:var(--mut)}.zl .in{color:var(--hi)}
.snds{margin-top:24px;display:grid;grid-template-columns:1fr;gap:9px}.snd{display:grid;grid-template-columns:150px 1fr 96px;gap:10px;align-items:center;font-size:14.5px;color:#fff}.snd-good b,.tg-good{color:var(--good)}.snd-ok b,.tg-ok{color:var(--warn)}.snd-bad b,.tg-bad{color:var(--bad)}.snd-good .sl i{background:var(--good)}.snd-ok .sl i{background:var(--warn)}.snd-bad .sl i{background:var(--bad)}.tg{display:inline-block;font:700 13px/1 var(--disp);letter-spacing:.12em;text-transform:uppercase;border:1px solid currentColor;padding:4px 7px 3px;margin-top:8px}.next{display:grid;grid-template-columns:auto 1fr;gap:6px 22px;align-items:baseline;background:var(--hi);color:#07212f;padding:16px 22px;margin-bottom:26px}.next b{font:700 20px/1.1 var(--disp);letter-spacing:.1em;text-transform:uppercase;white-space:nowrap}.next p{margin:0;font:500 17px/1.45 var(--sans)}
.sl{height:4px;background:#ffffff1f;position:relative}.sl i{position:absolute;left:0!important;top:0;height:4px;background:#fff;width:0}.snd b{font:700 14px/1 var(--disp);letter-spacing:.12em;text-transform:uppercase;text-align:right}
.figs{display:grid;grid-template-columns:repeat(4,1fr);border-top:1px solid var(--hair)}.fig{padding:24px 24px 22px 0}.fig+.fig{border-left:1px solid var(--hair);padding-left:24px}
.fv{font:700 58px/.95 var(--disp);letter-spacing:-.005em}.fl{font:600 15px/1.2 var(--disp);letter-spacing:.1em;text-transform:uppercase;margin-top:8px;color:var(--ink)}.fh{font-size:15px;line-height:1.4;color:var(--mut);margin-top:5px}
.figs.minor{grid-template-columns:repeat(6,1fr)}.figs.minor .fv{font:600 22px/1 var(--mono);letter-spacing:0}.figs.minor .fl{color:var(--ink);font-size:14px}.figs.lite{border:0;background:var(--tint);margin-bottom:14px}.figs.lite .fig{padding:14px 16px!important}.why{margin:0;padding-left:22px}.why li{font:500 18px/1.5 var(--sans);margin:0 0 8px}.verdict .blk{font-size:17px}.pane ul.fold li:nth-child(n+4){display:none}.pane ul.fold.open li{display:list-item}.fold tr.more{display:none}.fold.open tr.more{display:table-row}.morebtn{margin-top:10px;background:var(--tint);color:var(--ink)}.sumbtn{background:none;border:1px solid var(--hair);color:var(--mut);font-size:12px;padding:6px 9px;margin-right:14px}.nocv{display:block;width:60px;height:80px;border:1px dashed var(--lo);font:10px/1.2 var(--mono);color:var(--mut);text-align:center;padding-top:16px}#totop{position:fixed;right:20px;bottom:20px;z-index:6;background:var(--deep);color:#fff;font:600 14px/1 var(--disp);letter-spacing:.12em;text-transform:uppercase;text-decoration:none;padding:12px 14px;box-shadow:0 4px 14px #0005;opacity:0;pointer-events:none;transition:opacity .2s}#totop.on{opacity:1;pointer-events:auto}#totop:hover{background:var(--hi);color:#07212f}.figs.minor .tg{font-size:12px;padding:3px 6px 2px;margin-top:6px}.figs.minor .fig{padding-top:16px;padding-bottom:16px}
.figs.four{border:0;gap:0;margin-bottom:20px;background:var(--tint)}.figs.four .fig{padding:16px 18px!important}.figs.four .fv{font-size:34px}.figs.four .fl{color:var(--mut)}.slim{margin:0;padding:18px 0;border-bottom:1px solid var(--hair);color:var(--mut);font-size:15px}.slim b{font:600 14px/1 var(--disp);letter-spacing:.14em;text-transform:uppercase;color:var(--ink);margin-right:12px}
nav{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:2px solid var(--rule)}nav .wrap{display:flex;gap:4px;overflow:auto;padding-top:0;padding-bottom:0}
nav a{font:600 14px/1 var(--disp);letter-spacing:.12em;text-transform:uppercase;color:var(--mut);text-decoration:none;white-space:nowrap;padding:14px 12px}nav a:hover{color:var(--ink);background:var(--tint)}
section{padding:54px 0 46px;border-bottom:1px solid var(--hair);scroll-margin-top:46px}
.mg{display:flex;align-items:center;gap:10px;margin-bottom:10px}.no{font:700 15px/1 var(--disp);background:var(--hi);color:#07212f;padding:5px 7px 4px;letter-spacing:.04em}.lb{font:600 13px/1 var(--disp);letter-spacing:.16em;text-transform:uppercase;color:var(--mut)}
h2{font:700 44px/1 var(--disp);text-transform:uppercase;letter-spacing:0;margin:0 0 14px}h3{font:600 16px/1.2 var(--disp);letter-spacing:.1em;text-transform:uppercase;margin:28px 0 8px}h4,h5{font:600 15px var(--sans);margin:16px 0 4px}
.lede{font:400 18px/1.5 var(--sans);color:var(--mut);margin:0 0 22px}.cap,.fn{font-size:14.5px;color:var(--mut);margin:8px 0 0}.empty{font-size:17px;color:var(--mut);margin:0}
.prose{max-width:none}.intro{max-width:none;margin-bottom:6px}.intro>p:first-child{font:500 20px/1.5 var(--sans);max-width:none}.bhead{font:600 16px/1.2 var(--disp);letter-spacing:.1em;text-transform:uppercase}.bgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 44px;margin-top:8px}.blk{border-top:2px solid var(--rule);padding:14px 0 18px}.blk.wide{grid-column:1/-1}.blk.wide>ul,.blk.wide>ol{columns:2;column-gap:44px}.blk li{break-inside:avoid}.two .blk.wide>ul,.two .blk.wide>ol{columns:1}.blk h3{margin:0 0 8px}.blk>:last-child{margin-bottom:0}.two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 44px;align-items:start}.two .side .bgrid{grid-template-columns:1fr;margin-top:0}.two .side .intro{margin:0}.prose p{margin:0 0 10px}.prose ul,.prose ol{padding-left:20px;margin:6px 0 12px}.prose li{margin:4px 0}.prose h3:first-child{margin-top:0}
.prize{background:var(--deep);color:#fff;margin-bottom:26px}.ph{padding:16px 22px 0;font:700 22px/1 var(--disp);letter-spacing:.1em;text-transform:uppercase;color:var(--hi)}.ph span{display:block;font:400 15px/1.4 var(--sans);letter-spacing:0;text-transform:none;color:#c9dae3;margin-top:6px}.pg{display:grid;grid-template-columns:repeat(3,1fr)}.pc{padding:18px 22px 20px}.pc+.pc{border-left:1px solid #1c4a63}.pv{font:700 46px/1 var(--disp)}.pl{font:600 13px/1.2 var(--disp);letter-spacing:.14em;text-transform:uppercase;color:var(--hi);margin-top:8px}.pn{font-size:15px;color:#dbe7ee;margin-top:5px}.blk.go{background:var(--hi);color:#07212f;border-top:0;padding:16px 20px 18px;margin-top:2px}.blk.go h3{font-size:18px}.verdict .intro{border-left:6px solid var(--hi);padding-left:22px;margin-bottom:22px}
/* charts sit on deep-water plates, like a sonar screen: yellow = books in the opening */
.plate,.chart{background:var(--deep);color:#fff;padding:22px 24px 18px;margin:0;--ink:#fff;--mut:#dbe7ee;--good:#5fe0a0;--warn:#ffc400;--bad:#ff8f7d;--grid:#124058;--rule:#2f6f8f;--paper:var(--deep);--bar:#35a7cc;--lo:#6f97ad;--hair:#1c4a63}
.plate svg,.chart svg{width:100%;height:auto;display:block}figcaption{display:flex;gap:18px;flex-wrap:wrap;align-items:center;font-size:14.5px;margin-top:12px}figcaption .fn{margin:0 0 0 auto}
.grid{stroke:var(--grid);stroke-width:1}.base{stroke:var(--rule);stroke-width:1}.tick{fill:var(--mut);font:11px var(--mono)}.axis{fill:var(--mut);font:600 12px var(--disp);letter-spacing:.16em}.val{fill:var(--ink);font:600 12px var(--mono)}
.zone{fill:var(--wash);stroke:var(--hi);stroke-width:1;stroke-dasharray:3 4}.zonel{fill:var(--hi);font:600 12px var(--disp);letter-spacing:.14em}
.dot{stroke:var(--paper);stroke-width:2;cursor:pointer}.dot.hi{fill:var(--hi)}.dot.lo{fill:var(--lo)}.dot:hover{stroke:#fff}.sw{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:7px}.sw.hi{background:var(--hi)}.sw.lo{background:var(--lo)}
.lead{stroke:var(--hi);stroke-width:1;fill:none;opacity:.6}.dl{fill:var(--ink);font:600 12.5px var(--sans)}.dl2{fill:var(--mut);font:11px var(--mono)}
.cgrid{display:grid;gap:14px 44px;margin-top:14px}.cgrid.n1{grid-template-columns:1fr}.cgrid.n2{grid-template-columns:1fr 1fr}.chart h3{margin-top:0;color:#fff}.chart .cap{margin:0 0 14px}.col{fill:var(--bar)}.col:hover{fill:var(--hi)}
.hbars{display:grid;gap:10px}.hb{display:grid;grid-template-columns:minmax(110px,48%) 1fr 52px;gap:12px;align-items:center;font-size:14px;line-height:1.3}.h2l{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.hl small{display:block;font:11.5px var(--mono);color:var(--mut);margin-top:2px}.kwl{display:flex;flex-wrap:wrap;gap:8px}.kwl span{border:1px solid var(--hair);padding:7px 12px;font-size:15px}.kwl b{font:600 13px var(--mono);color:var(--hi);margin-right:10px}
.ht{height:12px}.ht i{display:block;height:100%;background:var(--bar)}.hb.hi .ht i{background:var(--hi)}.hv{text-align:right;font:600 13px var(--mono)}
.area{fill:var(--bar);opacity:.18}.line{fill:none;stroke:var(--bar);stroke-width:2;stroke-linejoin:round}.hit{fill:transparent}.hit:hover{fill:var(--hi);opacity:.3}
.months{display:flex;gap:6px;align-items:flex-end;margin:8px 0}.mb{flex:1;text-align:center;font:11px var(--mono);color:var(--mut)}.mb div{background:var(--bar);opacity:.35}.mb.pk div{background:var(--hi);opacity:1}.mb.pk span{color:var(--ink);font-weight:600}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{padding:10px 10px;border-bottom:1px solid var(--hair);text-align:left;vertical-align:top}
th{font:600 13px/1.2 var(--disp);letter-spacing:.1em;text-transform:uppercase;color:#fff;background:var(--deep);cursor:pointer;user-select:none;position:sticky;top:0;white-space:nowrap}
.n{text-align:right;font-family:var(--mono);font-size:13px;white-space:nowrap}th.n{font-family:var(--disp)}td.t{max-width:420px;min-width:230px;font-weight:500;line-height:1.35}td.t a{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}td.cv{padding:6px 4px 6px 12px;width:72px}td.cv img{display:block;width:60px;height:80px;object-fit:cover;background:var(--hair);cursor:zoom-in}#cvz{position:fixed;z-index:21;display:none;pointer-events:none;height:min(450px,80vh);box-shadow:0 12px 36px #0008;border:4px solid #fff}th small{display:block;font:400 11px var(--mono);letter-spacing:0;text-transform:none;opacity:.8;margin-top:3px}table.money td.sn{min-width:250px;font-weight:500}table.money tr.main td{background:var(--wash);font-weight:600}table.money th{white-space:normal;vertical-align:bottom}td.t a{text-decoration:none}td.t a:hover{text-decoration:underline}.au{color:var(--mut);font-size:12.5px;font-weight:400;margin-top:2px}
tbody tr:nth-child(even) td{background:var(--tint)}tr.win td:first-child{box-shadow:inset 5px 0 0 var(--hi)}tbody tr:hover td{background:var(--wash)}
.ad{border:1px solid var(--mut);padding:0 4px;font:600 11px var(--disp);letter-spacing:.08em;text-transform:uppercase}.off{font-style:italic}
.tools{display:flex;gap:10px 16px;margin:6px 0 14px;flex-wrap:wrap;align-items:center;font-size:14px}.tools .grp{white-space:nowrap}input,select,button{font:inherit;font-size:14px;padding:6px 9px;border:1px solid var(--lo);border-radius:0;background:var(--bg);color:var(--ink)}
input[type=number]{width:88px}button{cursor:pointer;border:0;background:var(--deep);color:#fff;font:600 14px/1 var(--disp);letter-spacing:.12em;text-transform:uppercase;padding:10px 14px}button:hover{background:var(--hi);color:#07212f}.tools button{margin-left:auto}
.scroll{max-height:640px;overflow:auto}.scroll.all{max-height:none;overflow-x:auto;overflow-y:visible}table.md th{position:static;cursor:default}details{margin-top:16px}summary{cursor:pointer;font:600 14px var(--disp);letter-spacing:.12em;text-transform:uppercase}
.tabbar{display:flex;gap:4px;flex-wrap:wrap;border-bottom:2px solid var(--rule);margin:14px 0 24px}.tab{background:var(--tint);color:var(--mut);font:600 16px/1 var(--disp);letter-spacing:.1em;padding:12px 16px}
.tab:hover{background:var(--hair);color:var(--ink)}.tab.on,.tab.on:hover{background:var(--deep);color:#fff;box-shadow:inset 0 4px 0 var(--hi)}.pane{display:none}.pane.on{display:block}.ptitle{display:none}
.lv{display:inline-block;font:600 12px/1 var(--disp);letter-spacing:.12em;text-transform:uppercase;padding:5px 8px 4px;border:1px solid var(--ink);white-space:nowrap}.lv-strong,.lv-low{background:#12805c;border-color:#12805c;color:#fff}.lv-medium{background:var(--hi);border-color:var(--hi);color:#07212f}.lv-high{background:#c2362b;border-color:#c2362b;color:#fff}.lv-weak{border-color:var(--lo);color:var(--mut)}.lv-q{border-style:dashed;border-color:var(--lo);color:var(--mut);font-weight:500}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.chip{font-size:13px;padding:4px 10px;background:var(--deep);color:#fff;text-decoration:none}.chip.no{background:none;color:var(--mut);border:1px dashed var(--lo)}.chip:hover{box-shadow:inset 0 -3px 0 var(--hi)}
.rb{height:4px;background:var(--hair);margin-top:5px;min-width:70px}.rb i{display:block;height:100%;background:var(--bar);margin-left:auto}
#tip{position:fixed;z-index:20;pointer-events:none;background:#fff;color:#07212f;border-top:4px solid var(--hi);padding:9px 12px;font-size:13px;line-height:1.4;max-width:330px;display:none;box-shadow:0 8px 24px #0006}#tip b{display:block;font:600 14px/1.25 var(--sans);margin-bottom:3px}
footer{color:var(--mut);font-size:12.5px;padding:26px 0 44px}
@media (max-width:900px){.sumbtn{display:none}.hero{grid-template-columns:1fr;gap:36px;padding-top:32px}.figs,.figs.minor{grid-template-columns:1fr 1fr}.fig{padding-left:0!important;border-left:0!important}.cgrid.n2,.bgrid,.two,.pg,.next{grid-template-columns:1fr}.pc+.pc{border-left:0;border-top:1px solid #1c4a63}.blk.wide>ul,.blk.wide>ol{columns:1}.snds{grid-template-columns:1fr}h2{font-size:34px}.mk b{font-size:84px}.scale{padding-top:92px}.mk::after{top:76px}}
@media (prefers-reduced-motion:reduce){.mk{animation:none;left:var(--to)}html{scroll-behavior:auto}}
@media print{nav,.tools,.tabbar,#tip,#totop,.morebtn,.sumbtn{display:none!important}.fold tr.more{display:table-row}.pane ul.fold li{display:list-item!important}#cvz{display:none!important}section.fs .fb{display:block!important}section.fs h2::after,.xdiv button,.cpy{display:none!important}.plan li.dn .pb{display:block}body.sum main section:not(#verdict):not(#plan),body.sum footer,body.sum .xdiv{display:none}body.sum section{padding:18px 0;border:0}body.sum .hero{padding:20px 0}.pane{display:block!important;margin-bottom:24px}.ptitle{display:block}.scroll{max-height:none;overflow:visible}.mk{animation:none;left:var(--to)}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>
<div class="wrap">
<div class="mast"><span>OceanFinder — Niche report</span><span><button class="sumbtn" onclick="document.body.classList.add('sum');window.print();document.body.classList.remove('sum')">Print 1-page summary</button>Amazon ${esc(s.market.toUpperCase())} · ${p.format === 'kindle' ? 'Kindle eBooks' : 'Print books'} · ${s.books} books scanned · ${esc(date)}${took}</span></div>
<header class="hero"><div><div class="kick">The niche</div><h1><em>${esc(s.keyword)}</em></h1>
<p class="call"><b>${esc(vHead)}</b>${vTail ? ' ' + esc(vTail.charAt(0).toUpperCase() + vTail.slice(1)) + '.' : ''}</p>${answer}</div>
<div>${scale}<p class="means"><b>${s.nicheScore} out of 100</b> = ${esc(means)}.</p><div class="snds">${sound('Demand', tone(s.scores.demand, 60, 35, ['High', 'Medium', 'Low']), s.scores.demand, 'How many books on the page really sell.')}${sound('Competition', tone(s.scores.weakCompetition, 65, 40, ['Weak', 'Medium', 'Strong']), 100 - s.scores.weakCompetition, 'How many reviews a new book has to match.')}${sound('Room for new books', tone(s.scores.opening, 60, 30, ['Good', 'Some', 'Little']), s.scores.opening, 'Books that sell with under 100 reviews, new books, indie share.')}${sound('Ads', tone(s.scores.adPressure, 70, 40, ['Few', 'Some', 'Heavy']), 100 - s.scores.adPressure, 'Sponsored results on the page.')}</div></div></header>
${nextStep ? `<div class="next"><b>Your next step</b><div>${nextStep}</div></div>` : ''}
<div class="figs">${fig('≈' + fmtN(s.estSalesMonthTop20), 'copies a month', `the ${s.withBsr} ranked books together · ≈${sym}${fmtN(s.estRevenueMonthTop20)} at list price`, tone(s.estSalesMonthTop20, 3000, 1000, ['Big market', 'Medium market', 'Small market']))}${fig(fmtN(s.medianBsr), 'median sales rank', `lower sells more · best on the page ${fmtN(s.bestBsr)}`, tone(s.medianBsr, 100000, 200000, ['Sells well', 'Sells slowly', 'Barely sells'], true))}${fig(fmtN(s.reviewsToBeat ?? s.medianReviews), 'reviews to match', s.reviewsToBeat != null && s.reviewsToBeat > s.medianReviews ? `what the books that sell have · the whole page: median ${fmtN(s.medianReviews)}` : 'median of the page', tone(s.reviewsToBeat ?? s.medianReviews, 50, 300, ['Easy', 'Takes work', 'Hard'], true))}${fig(s.lowReviewSellers, 'low-review sellers', 'books under rank 100k with fewer than 100 reviews', tone(s.lowReviewSellers, 3, 1, ['Good sign', 'A few', 'None yet']))}</div>
</div>
<nav><div class="wrap">${navIds.map(n => `<a href="#${n[0]}">${n[1]}</a>`).join('')}</div></nav>
<div class="wrap"><main>
${body}
</main><footer>Sales and revenue are estimates worked out from Amazon's sales rank, not Amazon's own figures. OceanFinder is not affiliated with Amazon. Amazon and KDP are trademarks of Amazon.com, Inc.</footer></div>
<a href="#" id="totop" aria-label="Back to top">↑ Top</a><img id="cvz" alt=""><div id="tip"></div>
<script>
document.querySelectorAll('thead th').forEach(th=>th.onclick=()=>{const t=th.closest('table');if(t.classList.contains('md'))return;const b=t.tBodies[0],i=[...th.parentNode.children].indexOf(th),d=th.dataset.d=th.dataset.d==='a'?'d':'a';
const v=r=>{const c=r.children[i];const x=c.dataset.v;return x!==undefined&&x!==''?+x:c.textContent.trim().toLowerCase()};
[...b.rows].sort((x,y)=>{const a=v(x),c=v(y);const r=typeof a==='number'&&typeof c==='number'?a-c:String(a).localeCompare(String(c));return d==='a'?r:-r}).forEach(r=>b.appendChild(r))});
const $=id=>document.getElementById(id),nv=id=>$(id).value===''?null:+$(id).value;
const f=()=>{const q=$('q').value.toLowerCase(),n=$('noads').checked,fm=$('ffmt').value,b0=nv('fbmin'),b1=nv('fbmax'),rv=nv('frev'),pd=$('fpub').value?Date.parse($('fpub').value):null,ind=$('findie').checked,w=$('fwin').checked;let k=0,all=0;
document.querySelectorAll('#booksT tbody tr').forEach(r=>{const d=r.dataset,bsr=d.bsr?+d.bsr:null;all++;
const ok=r.textContent.toLowerCase().includes(q)&&!(n&&d.ad==='1')&&(!fm||d.fmt===fm)&&(b0==null||(bsr&&bsr>=b0))&&(b1==null||(bsr&&bsr<=b1))&&(rv==null||+d.rev<=rv)&&(pd==null||(d.pub&&+d.pub>=pd))&&(!ind||d.indie==='1')&&(!w||r.classList.contains('win'));
r.style.display=ok?'':'none';if(ok)k++});$('fcount').textContent=k+' of '+all+' books'};
['q','fbmin','fbmax','frev'].forEach(i=>$(i).oninput=f);['noads','ffmt','fpub','findie','fwin'].forEach(i=>$(i).onchange=f);f();
function csv(id){const rows=[...document.querySelectorAll('#'+id+' tr')].filter(r=>r.style.display!=='none').map(r=>[...r.children].map(c=>'"'+c.innerText.replace(/\\s+/g,' ').trim().replace(/"/g,'""')+'"').join(','));
const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\\ufeff'+rows.join('\\n')],{type:'text/csv'}));a.download=(id==='booksT'?'books':id)+'.csv';a.click()}
const openS=x=>{x&&x.classList.contains('fs')&&x.classList.add('open')};
document.querySelectorAll('section.fs h2').forEach(h=>{const t=()=>h.closest('section').classList.toggle('open');h.onclick=t;h.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();t()}}});
document.querySelectorAll('nav a').forEach(a=>a.addEventListener('click',()=>openS(document.querySelector(a.getAttribute('href')))));
if(location.hash.length>1)openS(document.querySelector(location.hash));
if($('openall'))$('openall').onclick=()=>{const all=[...document.querySelectorAll('section.fs')],o=all.some(x=>!x.classList.contains('open'));all.forEach(x=>x.classList.toggle('open',o));$('openall').textContent=o?'Close all':'Open all'};
const KEY='oceanfinder:'+document.title;let done={};try{done=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
document.querySelectorAll('.plan input').forEach(c=>{c.checked=!!done[c.dataset.k];c.closest('li').classList.toggle('dn',c.checked);c.onchange=()=>{done[c.dataset.k]=c.checked;c.closest('li').classList.toggle('dn',c.checked);try{localStorage.setItem(KEY,JSON.stringify(done))}catch(e){}}});
document.querySelectorAll('.cpy').forEach(b=>b.onclick=()=>{const t=$(b.dataset.copy).innerText;(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(()=>{b.textContent='Copied'},()=>{const r=document.createRange();r.selectNodeContents($(b.dataset.copy));getSelection().removeAllRanges();getSelection().addRange(r);b.textContent='Selected: press Ctrl+C'})});
const GL=[[/\\b(BSR|sales rank)\\b/i,'Sales rank (BSR)|Amazon’s score for how well a book sells. A smaller number sells more: rank 20,000 sells far more than rank 200,000.'],[/\\broyalt(y|ies)\\b/i,'Royalty|The money Amazon pays you for each copy, after its share and the print cost.'],[/\\breviews?\\b/i,'Reviews|Ratings left by buyers. A book with many reviews is hard to beat. Few reviews on the page means a new book can still get in.'],[/\\btrim\\b/i,'Trim size|The page size of the printed book, like 8.5 x 11 inches. Bigger pages cost more to print.'],[/\\b(indie|self-published)\\b/i,'Self-published (indie)|Published by a person like you through KDP, not by a publishing company.'],[/\\bundated\\b/i,'Undated|No printed dates. The buyer can start on any day, and the book sells every year.'],[/\\bKDP\\b/,'KDP|Kindle Direct Publishing: Amazon’s free service to publish your own book.'],[/\\bkeywords?\\b/i,'Keyword|Words a shopper types in Amazon’s search box. KDP gives you 7 boxes for them.']];
document.querySelectorAll('.ans,.next,.prize,.verdict,.plan,.fh,.cap,.lede').forEach(root=>{const seen=new Set(),w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=[];while(w.nextNode())nodes.push(w.currentNode);
nodes.forEach(n=>{if(n.parentElement.closest('.gl,a,button,svg,label'))return;for(let i=0;i<GL.length;i++){if(seen.has(i))continue;const m=GL[i][0].exec(n.nodeValue);if(!m)continue;seen.add(i);const r=n.splitText(m.index);r.splitText(m[0].length);const sp=document.createElement('span');sp.className='gl';sp.dataset.tip=GL[i][1];sp.textContent=r.nodeValue;r.replaceWith(sp);break}})});
document.querySelectorAll('.pane .blk>ul').forEach(u=>{const n=u.children.length-3;if(n<2)return;u.classList.add('fold');const b=document.createElement('button');b.className='morebtn';b.dataset.more=b.textContent='Show '+n+' more';b.dataset.less='Show fewer';u.after(b)});
document.querySelectorAll('.morebtn').forEach(b=>b.onclick=()=>{const o=b.previousElementSibling.classList.toggle('open');b.textContent=o?b.dataset.less:b.dataset.more});
addEventListener('scroll',()=>$('totop').classList.toggle('on',scrollY>900),{passive:true});
document.querySelectorAll('.tab').forEach(t=>t.onclick=()=>{document.querySelectorAll('.tab,.pane').forEach(e=>e.classList.remove('on'));t.classList.add('on');document.querySelector('[data-pane="'+t.dataset.tab+'"]').classList.add('on')});
const cvz=$('cvz');document.addEventListener('mouseover',e=>{const i=e.target.closest&&e.target.closest('.cvi');if(!i){cvz.style.display='none';return}cvz.src=i.src;cvz.style.display='block';const r=i.getBoundingClientRect(),h=cvz.offsetHeight;const t=(i.closest('tr')?i.closest('tr').querySelector('td.t'):i.closest('.cvs')).getBoundingClientRect();cvz.style.left=Math.min(innerWidth-cvz.offsetWidth-8,t.right+12)+'px';cvz.style.top=Math.max(8,Math.min(innerHeight-h-8,r.top-h/2+40))+'px'});
const tip=$('tip');document.addEventListener('mousemove',e=>{const el=e.target.closest&&e.target.closest('[data-tip]');if(!el){tip.style.display='none';return}
const [h,...r]=el.dataset.tip.split('|');tip.innerHTML='';const b=document.createElement('b');b.textContent=h;tip.append(b,r.join('|'));tip.style.display='block';
const w=tip.offsetWidth,ht=tip.offsetHeight;tip.style.left=Math.min(innerWidth-w-8,e.clientX+14)+'px';tip.style.top=(e.clientY+18+ht>innerHeight?e.clientY-ht-10:e.clientY+18)+'px'});
</script></body></html>`;
  const out = path.join(project, 'report.html');
  fs.writeFileSync(out, html);
  S('DONE ' + out);
}

// Covers are downloaded once and embedded in the page (covers.json), so the report shows them offline and when it is
// sent to someone else. A cover that cannot be fetched shows a "no cover" box: never a silent blank.
async function fetchCovers(project) {
  const a = readJ(path.join(project, 'analysis.json')); if (!a) return;
  const file = path.join(project, 'covers.json'), have = readJ(file, {}) || {};
  const todo = a.books.filter(b => b.asin && !have[b.asin]).slice(0, 60);
  if (!todo.length) return;
  let got = 0;
  for (const b of todo) {
    try {
      const r = await fetch(b.image || `https://images-na.ssl-images-amazon.com/images/P/${b.asin}.01._SL320_.jpg`, { signal: AbortSignal.timeout(8000) });
      const buf = Buffer.from(await r.arrayBuffer());
      if (r.ok && buf.length > 800) { have[b.asin] = `data:${r.headers.get('content-type') || 'image/jpeg'};base64,${buf.toString('base64')}`; got++; }
    } catch { /* offline or blocked: the report says "no cover" */ }
  }
  if (got) fs.writeFileSync(file, JSON.stringify(have));
  S(`covers: ${got} of ${todo.length} fetched`);
}
fetchCovers(process.argv[2]).catch(() => {}).then(() => { try { main(); } catch (e) { S('ERROR ' + e.message); process.exitCode = 1; } });
