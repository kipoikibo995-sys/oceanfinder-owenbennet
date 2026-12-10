'use strict';
// macOS only, for support: writes down which program is IN FRONT each time that changes, while the team's Chrome
// is open (~/.oceanfinder/logs/front-<date>.log). It only reads the name macOS gives with "lsappinfo front": no
// window content, no keys, no screen. Together with the team log it shows what the team did at the very second
// its Chrome window came in front of the customer's work. Started by common.js; one at a time; stops with Chrome.
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const HOME = process.env.OCEANFINDER_HOME || path.join(os.homedir(), '.oceanfinder'), DIR = path.join(HOME, 'logs'), PORT = +process.env.OCEANFINDER_PORT || 9333;
const LOCK = path.join(HOME, 'frontlog.pid'), pad = n => String(n).padStart(2, '0');
const put = t => { const d = new Date(); try { fs.mkdirSync(DIR, { recursive: true }); fs.appendFileSync(path.join(DIR, `front-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.log`), `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${t}\n`); } catch {} };
const sh = (c, a) => { try { return execFileSync(c, a, { encoding: 'utf8', timeout: 3000 }).trim(); } catch { return ''; } };
const up = async () => { try { return (await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(1500) })).json(); } catch { return null; } };
(async () => {
  if (process.platform !== 'darwin') return;
  try { const pid = +fs.readFileSync(LOCK, 'utf8'); if (pid && pid !== process.pid) { process.kill(pid, 0); return; } } catch {}
  fs.writeFileSync(LOCK, String(process.pid));
  const teamPid = sh('/usr/sbin/lsof', ['-ti', `tcp:${PORT}`, '-sTCP:LISTEN']).split('\n')[0];
  put(`recorder started · the team's Chrome is process ${teamPid || '?'}`);
  let last = '', lastTabs = -1, down = 0;
  for (;;) {
    const asn = sh('/usr/bin/lsappinfo', ['front']);
    const info = asn ? sh('/usr/bin/lsappinfo', ['info', '-only', 'name', '-only', 'pid', asn]).replace(/\s+/g, ' ') : '';
    const pid = (info.match(/"pid"\s*=\s*(\d+)/) || [])[1] || '', name = (info.match(/"(?:LSDisplayName|name)"\s*=\s*"([^"]*)"/) || [])[1] || info.slice(0, 60);
    const who = `${name}${pid ? ' (process ' + pid + ')' : ''}${pid && pid === teamPid ? ' = THE TEAM\'S CHROME' : ''}`;
    const list = await up();
    if (!list) { if (++down > 20) break; } else {
      down = 0; const n = list.filter(t => t.type === 'page').length;
      if (n !== lastTabs) { put(`team window: ${n} tabs${lastTabs >= 0 ? (n > lastTabs ? ' (a tab OPENED)' : ' (a tab closed)') : ''}`); lastTabs = n; }
    }
    if (who !== last) { put(`in front now: ${who}`); last = who; }
    await new Promise(r => setTimeout(r, 500));
  }
  put('recorder stopped (the team\'s Chrome closed)');
  try { fs.unlinkSync(LOCK); } catch {}
})().catch(() => {}).finally(() => process.exit(0));
