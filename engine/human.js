// A human hand for the team's browser: the mouse travels in curves and never stops for long, text is typed key by key
// into the site's own search box, books are opened by clicking them. Sites judge a visitor by exactly these signals
// (a page opened by its link with no mouse at all is what a robot does), and the customer watching the window sees
// someone at work: a visible cursor with a trail and a ripple on every click.
const rnd = (a, b) => a + Math.random() * (b - a);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Playwright moves a mouse nobody can see: draw one in the page (cursor dot, fading trail, click ripple).
const CURSOR = () => {
  if (window.__ofCursor || window.top !== window) return; window.__ofCursor = true;
  const start = () => {
    const css = document.createElement('style');
    css.textContent = '.of-cur{position:fixed;z-index:2147483647;pointer-events:none;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:rgba(14,165,233,.35);border:2px solid #0284c7;box-shadow:0 0 10px rgba(14,165,233,.8);transition:transform .08s}'
      + '.of-dot{position:fixed;z-index:2147483646;pointer-events:none;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:#38bdf8;opacity:.7;transition:opacity .6s,transform .6s}'
      + '.of-rip{position:fixed;z-index:2147483646;pointer-events:none;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;border:2px solid #f59e0b;transition:transform .45s,opacity .45s}';
    document.documentElement.appendChild(css);
    const cur = document.createElement('div'); cur.className = 'of-cur'; cur.style.left = '-50px'; document.documentElement.appendChild(cur);
    let last = 0;
    addEventListener('mousemove', e => {
      cur.style.left = e.clientX + 'px'; cur.style.top = e.clientY + 'px';
      const now = Date.now(); if (now - last < 28) return; last = now;
      const d = document.createElement('div'); d.className = 'of-dot'; d.style.left = e.clientX + 'px'; d.style.top = e.clientY + 'px';
      document.documentElement.appendChild(d); requestAnimationFrame(() => { d.style.opacity = '0'; d.style.transform = 'scale(.3)'; }); setTimeout(() => d.remove(), 650);
    }, true);
    addEventListener('mousedown', e => {
      cur.style.transform = 'scale(.7)'; setTimeout(() => { cur.style.transform = ''; }, 140);
      const r = document.createElement('div'); r.className = 'of-rip'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px';
      document.documentElement.appendChild(r); requestAnimationFrame(() => { r.style.transform = 'scale(3.2)'; r.style.opacity = '0'; }); setTimeout(() => r.remove(), 500);
    }, true);
  };
  if (document.documentElement) start(); else addEventListener('DOMContentLoaded', start);
};
const install = ctx => ctx.addInitScript(CURSOR).catch(() => {});

const POS = new WeakMap();
const size = page => page.viewportSize() || { width: 1366, height: 900 };
const at = page => POS.get(page) || (() => { const v = size(page), p = { x: rnd(200, v.width - 200), y: rnd(150, v.height - 200) }; POS.set(page, p); return p; })();

/** Move the mouse to (x, y) along a curved path, fast in the middle and slow at both ends, with a small overshoot. */
async function moveTo(page, x, y) {
  const a = at(page), v = size(page);
  x = Math.max(4, Math.min(v.width - 4, x)); y = Math.max(4, Math.min(v.height - 4, y));
  const dist = Math.hypot(x - a.x, y - a.y), steps = Math.max(8, Math.min(42, Math.round(dist / 22)));
  const bend = rnd(-0.22, 0.22) * dist, nx = -(y - a.y) / (dist || 1), ny = (x - a.x) / (dist || 1);
  const cx = (a.x + x) / 2 + nx * bend, cy = (a.y + y) / 2 + ny * bend;
  try {
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, e = t * t * (3 - 2 * t), u = 1 - e;
      await page.mouse.move(u * u * a.x + 2 * u * e * cx + e * e * x + rnd(-1.2, 1.2), u * u * a.y + 2 * u * e * cy + e * e * y + rnd(-1.2, 1.2));
      await sleep(rnd(6, 16));
    }
    await page.mouse.move(x, y);
  } catch {}
  POS.set(page, { x, y });
}

/** Keep the hand busy for about `ms`: glide around the page, hover things, scroll a little down (sometimes back up). */
async function wander(page, ms = 3000, { scroll = true } = {}) {
  const end = Date.now() + ms, v = size(page);
  while (Date.now() < end) {
    const r = Math.random();
    try {
      if (scroll && r < 0.3) { const dy = (Math.random() < 0.8 ? 1 : -1) * rnd(180, 520); for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, dy / 4); await sleep(rnd(40, 90)); } }
      else if (r < 0.42) { const p = at(page); await moveTo(page, p.x + rnd(-40, 40), p.y + rnd(-30, 30)); } // small hesitation
      else await moveTo(page, rnd(60, v.width - 60), rnd(90, v.height - 80));
    } catch { return; }
    await sleep(rnd(120, 520));
  }
}

/** Move onto an element and click it like a person (not dead centre, a short pause before pressing). */
async function click(page, target, { modifiers } = {}) {
  const loc = typeof target === 'string' ? page.locator(target).first() : target;
  await loc.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  await sleep(rnd(150, 400));
  const b = await loc.boundingBox().catch(() => null);
  if (!b) return false;
  await moveTo(page, b.x + b.width * rnd(0.25, 0.75), b.y + b.height * rnd(0.3, 0.7));
  await sleep(rnd(120, 380));
  const p = at(page);
  try {
    for (const k of modifiers || []) await page.keyboard.down(k);
    await page.mouse.click(p.x, p.y, { delay: rnd(40, 110) });
  } finally { for (const k of modifiers || []) await page.keyboard.up(k).catch(() => {}); }
  return true;
}

/** Type like a person: uneven rhythm, a breath between words now and then. */
async function type(page, text) {
  for (const ch of String(text)) {
    await page.keyboard.type(ch);
    await sleep(ch === ' ' ? rnd(90, 260) : rnd(55, 170));
    if (Math.random() < 0.04) await sleep(rnd(250, 600));
  }
}

/** Replace what is in a search box with `text` (typed), then Enter. Returns false when the box cannot be used. */
async function typeInto(page, selector, text) {
  const box = page.locator(selector).first();
  if (!(await box.isVisible().catch(() => false))) return false;
  if (!(await click(page, box))) return false;
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A').catch(() => {});
  await page.keyboard.press('Backspace').catch(() => {});
  await sleep(rnd(200, 500));
  await type(page, text);
  await sleep(rnd(300, 800));
  await Promise.all([page.waitForLoadState('domcontentloaded', { timeout: 45000 }).catch(() => {}), page.keyboard.press('Enter')]);
  await sleep(rnd(900, 1600));
  return true;
}

module.exports = { install, moveTo, wander, click, type, typeInto, rnd };
