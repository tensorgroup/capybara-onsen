// What the plugin reads outside itself: the seats file, `bw live --json`, a background
// call's output file, and seat CLIs' own session files. Every read is local and best
// effort; nothing is written and nothing is sent anywhere.

import type { EngineInterface } from 'claude-code'

import type { SeatConfig } from '../types'
import { type BwDoc, exitCodeOf, parseBwLive, parseSeats } from './seats'

/** The seats file's entries; none when it is missing or not JSON. */
export async function readSeatsFile($: EngineInterface, path: string): Promise<SeatConfig[]> {
  try {
    return parseSeats(await $.fs.read(path))
  } catch {
    return []
  }
}

/** The end of a file: its last `bytes` bytes as text. */
export async function readTail($: EngineInterface, path: string, bytes: number): Promise<string> {
  const size = (await $.fs.stat(path)).size
  return $.fs.read(path, { offset: Math.max(0, size - bytes), length: bytes })
}

/** A background call's exit code, once its output file says it ended. */
export async function backgroundExit($: EngineInterface, path: string): Promise<number | undefined> {
  try {
    return exitCodeOf(await readTail($, path, 400))
  } catch {
    return undefined
  }
}

export type BwRead = { doc: BwDoc | null; note: string; isMissing: boolean }

/**
 * One `bw live --json` call, ten seconds at most. A `bw` that is not there, fails, or
 * prints something else gives no document and a short note; it never throws.
 */
export async function readBw($: EngineInterface, bwPath: string, cwd: string, sinceMs: number): Promise<BwRead> {
  const argv = [bwPath, 'live', '--json', '--dir', cwd, '--since', String(Math.floor(sinceMs / 1000))]
  try {
    const r = await $.process.run(argv, { timeoutMs: 10_000 })
    if (r.exitCode !== 0) return { doc: null, note: `bw live exited ${r.exitCode}`, isMissing: false }
    const doc = parseBwLive(r.stdout)
    if (!doc) return { doc: null, note: 'bw live: no v1 document', isMissing: false }
    return { doc, note: doc.error ? 'bw: config error' : `${doc.open.length} open`, isMissing: false }
  } catch (err) {
    const text = String(err)
    const isMissing = /ENOENT|not found|no such file|cannot start|could not start/i.test(text)
    return { doc: null, note: isMissing ? 'bw not found' : 'bw live failed', isMissing }
  }
}

// ------------------------------------------------- seat CLIs' session files

/** Live context (and cost, where the CLI records it) of one seat run. */
export type SeatUsage = { ctx: number | null; window: number | null; usd: number | null }

const parse = (line: string): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(line)
    return v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const get = (o: unknown, ...keys: string[]): unknown =>
  keys.reduce<unknown>((x, k) => (x !== null && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined), o)

async function lines($: EngineInterface, path: string, bytes = 256 * 1024): Promise<string[]> {
  const size = (await $.fs.stat(path)).size
  const text = await $.fs.read(path, { offset: Math.max(0, size - bytes), length: bytes })
  const out = text.split('\n')
  if (size > bytes) out.shift() // the first line is cut
  return out
}

async function head($: EngineInterface, path: string): Promise<string> {
  return $.fs.read(path, { offset: 0, length: 8192 })
}

/** `.jsonl` files in a folder changed since `since`, newest first. */
async function fresh($: EngineInterface, dir: string, since: number): Promise<string[]> {
  try {
    return (await $.fs.list(dir))
      .filter(e => e.kind === 'file' && e.name.endsWith('.jsonl') && e.mtimeMs >= since - 5000)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .map(e => `${dir}/${e.name}`)
  } catch {
    return []
  }
}

/** Which session file belongs to which run: found once, then kept. */
const fileOf = new Map<string, string>()

async function pick($: EngineInterface, runId: string, candidates: string[], test: (head: string, path: string) => boolean): Promise<string | null> {
  const known = fileOf.get(runId)
  if (known) return known
  const taken = new Set(fileOf.values())
  for (const p of candidates) {
    if (taken.has(p)) continue
    try {
      if (test(await head($, p), p)) {
        fileOf.set(runId, p)
        return p
      }
    } catch {
      // unreadable: try the next
    }
  }
  return null
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Codex CLI: `<home>/sessions/YYYY/MM/DD/*.jsonl`, its `token_count` events. */
async function codex($: EngineInterface, home: string, runId: string, start: number, cwd: string): Promise<SeatUsage | null> {
  const days = [new Date(start), new Date(start + 86_400_000)]
    .map(d => `${home}/sessions/${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`)
  const candidates = (await Promise.all(days.map(d => fresh($, d, start)))).flat()
  const path = await pick($, runId, candidates, h => h.includes(`"cwd":"${cwd}"`) || h.includes(`"cwd": "${cwd}"`))
  if (!path) return null
  let out: SeatUsage | null = null
  for (const l of await lines($, path)) {
    const o = parse(l)
    if (get(o, 'payload', 'type') !== 'token_count' && get(o, 'type') !== 'token_count') continue
    const info = get(o, 'payload', 'info') ?? get(o, 'info')
    if (!info) continue
    out = {
      ctx: num(get(info, 'last_token_usage', 'input_tokens')) || null,
      window: num(get(info, 'model_context_window')) || null,
      usd: null,
    }
  }
  return out
}

/** Claude Code: `<home>/projects/<folder slug>/*.jsonl`; each message id counted once. */
async function claude($: EngineInterface, home: string, runId: string, start: number, cwd: string): Promise<SeatUsage | null> {
  const folder = `${home}/projects/${cwd.replace(/[^A-Za-z0-9]/g, '-')}`
  const candidates = await fresh($, folder, start)
  // A seat's transcript is new: its first record is from after the run started.
  const path = await pick($, runId, candidates, h => {
    const t = h.match(/"timestamp":"([^"]+)"/)?.[1]
    return t !== undefined && Date.parse(t) >= start - 5000
  })
  if (!path) return null
  const seen = new Set<string>()
  let ctx: number | null = null
  for (const l of await lines($, path)) {
    const o = parse(l)
    const id = get(o, 'message', 'id')
    const u = get(o, 'message', 'usage')
    if (!u || typeof id !== 'string' || seen.has(id)) continue
    seen.add(id)
    ctx = num(get(u, 'input_tokens')) + num(get(u, 'cache_creation_input_tokens')) + num(get(u, 'cache_read_input_tokens'))
  }
  return ctx === null ? null : { ctx, window: null, usd: null }
}

/** pi: the session `.jsonl` files in `home` (and one level of folders under it); `usage` with `cost.total`. */
async function pi($: EngineInterface, home: string, runId: string, start: number, cwd: string): Promise<SeatUsage | null> {
  let folders = [home]
  try {
    folders = [home, ...(await $.fs.list(home)).filter(e => e.kind === 'dir').slice(0, 200).map(e => `${home}/${e.name}`)]
  } catch {
    return null
  }
  const candidates = (await Promise.all(folders.map(f => fresh($, f, start)))).flat()
  const path = await pick($, runId, candidates, h => h.includes(`"cwd":"${cwd}"`))
  if (!path) return null
  let ctx: number | null = null
  let usd = 0
  for (const l of await lines($, path, 2 * 1024 * 1024)) {
    const o = parse(l)
    const u = get(o, 'message', 'usage') ?? get(o, 'usage')
    if (!u) continue
    ctx = num(get(u, 'input')) + num(get(u, 'cacheRead')) + num(get(u, 'cacheWrite'))
    usd += num(get(u, 'cost', 'total'))
  }
  return ctx === null ? null : { ctx, window: null, usd: usd > 0 ? usd : null }
}

/** Kimi Code: `<home>/session_index.jsonl` names each session folder; `token_counting.measured`. */
async function kimi($: EngineInterface, home: string, runId: string, start: number): Promise<SeatUsage | null> {
  let candidates: string[] = []
  try {
    candidates = (await lines($, `${home}/session_index.jsonl`, 64 * 1024))
      .map(l => get(parse(l), 'sessionDir'))
      .filter((d): d is string => typeof d === 'string')
      .reverse()
      .slice(0, 20)
      .map(d => `${d}/agents/main/wire.jsonl`)
  } catch {
    return null
  }
  // A folder's mtime reads 0 from $.fs.list, so the index (newest last) says which is new.
  let path = fileOf.get(runId) ?? null
  if (!path) {
    const taken = new Set(fileOf.values())
    for (const p of candidates) {
      if (taken.has(p)) continue
      try {
        if ((await $.fs.stat(p)).mtimeMs >= start - 5000) { path = p; fileOf.set(runId, p); break }
      } catch {
        // not there yet
      }
    }
  }
  if (!path) return null
  let ctx: number | null = null
  for (const l of await lines($, path)) {
    const o = parse(l)
    if (get(o, 'type') === 'token_counting.measured') ctx = num(get(o, 'tokens')) || ctx
  }
  return ctx === null ? null : { ctx, window: null, usd: null }
}

/**
 * Live usage of a seat run, from its CLI's own files, for a seats-file entry that names a
 * `runtime` and a `home`; null otherwise or where the files tell nothing.
 */
export async function seatUsage($: EngineInterface, seat: SeatConfig, runId: string, start: number, cwd: string, home: string): Promise<SeatUsage | null> {
  if (!seat.runtime || !seat.home) return null
  const dir = seat.home === '~' ? home : seat.home.startsWith('~/') ? `${home}${seat.home.slice(1)}` : seat.home
  try {
    const u = seat.runtime === 'codex' ? await codex($, dir, runId, start, cwd)
      : seat.runtime === 'claude' ? await claude($, dir, runId, start, cwd)
      : seat.runtime === 'pi' ? await pi($, dir, runId, start, cwd)
      : await kimi($, dir, runId, start)
    return u && seat.window && !u.window ? { ...u, window: seat.window } : u
  } catch {
    return null
  }
}

/** Forgets a run's session file once the run is over. */
export const forgetSeatFile = (runId: string): void => {
  fileOf.delete(runId)
}
