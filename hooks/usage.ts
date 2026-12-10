// OceanFinder: shows the customer's Claude plan usage (5-hour and weekly) in the office.
//
// At the start of a session and after each turn this module writes ONE small file,
// ~/.oceanfinder/office-data/usage/<account>.json, with the two percentages Claude Code already knows
// ({accountId, configDir, fetchedAt, five_hour, seven_day}). The office reads that file. Nothing else:
// it reads no conversation, decides nothing, changes no setting, and never uses the network.
// (Adapted from the usage part of the KoJi office mod, MIT.)
import type { EngineInterface, Register, SessionRateLimit } from 'claude-code'

const MIN_REWRITE_MS = 10_000

interface UsageWindow { utilization: number; resets_at?: number }
interface UsageRecord { accountId: string; configDir: string; fetchedAt: number; five_hour?: UsageWindow; seven_day?: UsageWindow; source: 'mod' }

function normalizePath(p: string): string {
  const win = /^(?:[A-Za-z]:|\\\\)/.test(p)
  const slashed = win ? p.replace(/\\/g, '/') : p
  const drive = /^[A-Za-z]:(?=\/|$)/.exec(slashed)?.[0] ?? (win && slashed.startsWith('//') ? '/' : '')
  const rest = slashed.slice(drive.length)
  const abs = rest.startsWith('/')
  const out: string[] = []
  for (const seg of rest.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') { if (out.length && out[out.length - 1] !== '..') out.pop(); else if (!abs) out.push(seg); continue }
    out.push(seg)
  }
  const joined = out.join('/')
  return drive + (abs ? `/${joined}` : joined || (drive ? '' : '.'))
}

function expandHome(p: string, home: string | undefined): string {
  return home && /^~(?=[\\/]|$)/.test(p) ? home + p.slice(1) : p
}

function windowOf(rl: SessionRateLimit | undefined): UsageWindow | undefined {
  if (!rl || typeof rl.percentUsed !== 'number' || !Number.isFinite(rl.percentUsed)) return undefined
  const w: UsageWindow = { utilization: Math.min(100, Math.max(0, rl.percentUsed)) }
  const ms = typeof rl.resetsAt === 'string' ? Date.parse(rl.resetsAt) : Number.NaN
  if (Number.isFinite(ms)) w.resets_at = Math.round(ms / 1_000)
  return w
}

let dirs: { configDir?: string; usageDir?: string } | undefined
let lastWrite: { key: string; at: number } | undefined

async function readDirs($: EngineInterface): Promise<{ configDir?: string; usageDir?: string }> {
  if (dirs) return dirs
  const home = (await $.env.get('HOME'))?.trim() || (await $.env.get('USERPROFILE'))?.trim() || undefined
  const first = ((await $.env.get('CLAUDE_CONFIG_DIR')) ?? '').split(',')[0]?.trim() ?? ''
  const set = ((await $.env.get('OCEANFINDER_USAGE_DIR')) ?? '').trim()
  dirs = {
    configDir: first ? normalizePath(expandHome(first, home)) : home ? normalizePath(`${home}/.claude`) : undefined,
    usageDir: set ? normalizePath(expandHome(set, home)) : home ? normalizePath(`${home}/.oceanfinder/office-data/usage`) : undefined,
  }
  return dirs
}

async function writeUsage($: EngineInterface, rateLimits: readonly SessionRateLimit[]): Promise<void> {
  if (!rateLimits.length) return
  const d = await readDirs($)
  if (!d.configDir || !d.usageDir) return
  const accountId = d.configDir.split('/').filter(Boolean).pop()
  if (!accountId || accountId === '.' || accountId === '..') return
  const five = windowOf(rateLimits.find((r) => r.kind === 'five_hour'))
  const week = windowOf(rateLimits.find((r) => r.kind === 'seven_day'))
  if (!five && !week) return
  const now = await $.clock.now()
  const rec: UsageRecord = { accountId, configDir: d.configDir, fetchedAt: now, source: 'mod' }
  if (five) rec.five_hour = five
  if (week) rec.seven_day = week
  const file = `${d.usageDir}/${accountId}.json`
  const key = JSON.stringify([file, rec.five_hour, rec.seven_day])
  if (lastWrite && lastWrite.key === key && now - lastWrite.at >= 0 && now - lastWrite.at < MIN_REWRITE_MS) return
  await $.fs.write(file, `${JSON.stringify(rec)}\n`)
  lastWrite = { key, at: now }
}

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    try {
      const usage = await $.session.usage()
      await writeUsage($, usage.rateLimits)
    } catch {
      // no file written: the office keeps the last numbers it had
    }
    return next(e)
  })
  on('session.measure', async ($, e, next) => {
    try {
      await writeUsage($, e.rateLimits)
    } catch {
      // same: silence
    }
    return next(e)
  })
}
