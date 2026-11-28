// Seats: the seats file, matching a Bash command to a seat, a background call's end, and
// what `bw live --json` reports. Pure: no `$`.

import type { Fruit, SeatConfig } from '../types'
import { FRUITS } from './model'

const RUNTIMES = ['codex', 'claude', 'pi', 'kimi'] as const

/** How much of a Bash command a `match` is looked for in. */
export const MATCH_BYTES = 4096

/**
 * The seats file's entries. An entry with no name or an empty `match` (which would match
 * every Bash call) is left out; unknown fields are ignored.
 */
export const parseSeats = (text: string): SeatConfig[] => {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return []
  }
  const list = Array.isArray(raw) ? raw : Array.isArray((raw as { seats?: unknown })?.seats) ? (raw as { seats: unknown[] }).seats : []
  const out: SeatConfig[] = []
  for (const e of list) {
    if (e === null || typeof e !== 'object') continue
    const o = e as Record<string, unknown>
    const name = typeof o.name === 'string' ? o.name.trim() : ''
    const match = typeof o.match === 'string' ? o.match : ''
    if (!name || !match.trim()) continue
    const seat: SeatConfig = {
      name: name.slice(0, 60),
      match,
      model: typeof o.model === 'string' ? o.model.slice(0, 60) : '',
      kind: o.kind === 'review' ? 'review' : 'seat',
    }
    if (typeof o.fruit === 'string' && (FRUITS as string[]).includes(o.fruit)) seat.fruit = o.fruit as Fruit
    if (typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color)) seat.color = o.color
    if (typeof o.runtime === 'string' && (RUNTIMES as readonly string[]).includes(o.runtime)) seat.runtime = o.runtime as SeatConfig['runtime']
    if (typeof o.home === 'string' && o.home.trim()) seat.home = o.home.trim()
    if (typeof o.window === 'number' && Number.isFinite(o.window) && o.window > 0) seat.window = o.window
    out.push(seat)
  }
  return out
}

/** The first seat whose `match` is in the command's first 4 KB. */
export const matchSeat = (command: string, seats: readonly SeatConfig[]): SeatConfig | undefined => {
  const head = command.slice(0, MATCH_BYTES)
  return seats.find(s => s.match.length > 0 && head.includes(s.match))
}

/** `~/x` as a path under `home`. */
export const expandHome = (path: string, home: string): string =>
  path === '~' ? home : path.startsWith('~/') ? `${home}${path.slice(1)}` : path

/** The output file a Bash result names, when the call went to the background. */
export const outputPathOf = (text: string): string | undefined => {
  const m = text.match(/(?:written to|output file|Output is being written to)[:\s]+(\/[^\s"'`]+)/i)
    ?? text.match(/(\/[^\s"'`]+\.output)\b/)
  return m?.[1]?.replace(/[.,;)]+$/, '')
}

/**
 * Whether a Bash result says the command runs on in the background. Only the head of the
 * result counts, so a command that prints such words itself is not taken for one.
 */
export const isBackgrounded = (text: string): boolean => {
  const head = text.slice(0, 300)
  return /\bbackground/i.test(head) && outputPathOf(head) !== undefined
}

/** The exit code at the end of a background call's output file, once it has ended. */
export const exitCodeOf = (tail: string): number | undefined => {
  const m = tail.match(/\[exited with code (-?\d+)\]\s*$/)
  return m ? Number(m[1]) : undefined
}

/** A few words for a seat run: the call's own description, else the command after the match. */
export const seatLabel = (command: string, match: string, description?: string): string => {
  if (description && description.trim()) return description.trim().slice(0, 80)
  const at = command.indexOf(match)
  const rest = (at >= 0 ? command.slice(at + match.length) : command)
    .replace(/(^|\s)--?[a-z][\w-]*(\s+[^\s"'-]\S*)?/gi, ' ')
    .replace(/["'<>|&;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return rest.slice(0, 80)
}

// ------------------------------------------------------------- bw live

/** One open run in `bw live --json` (v1). Times in ms here. */
export type BwOpen = {
  id: string
  seat: string
  model: string | null
  label: string | null
  start: number | null
  isLive: boolean
  ctx: number | null
  window: number | null
  usd: number | null
  color: string | null
}

/** One ended run in `bw live --json` (v1). */
export type BwRecent = {
  id: string
  seat: string
  model: string | null
  label: string | null
  start: number | null
  end: number
  ok: boolean | null
  tokens: number | null
  usd: number | null
  peak: number | null
}

export type BwDoc = { open: BwOpen[]; recent: BwRecent[]; error: string | null }

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const ms = (v: unknown): number | null => {
  const n = num(v)
  return n === null ? null : n * 1000
}

/**
 * The document `bw live --json` prints (version 1), or null when it is not one. Its times
 * are epoch seconds. A panel seat with no run yet has `run_id: null`: it is keyed by its
 * panel and seat.
 */
export const parseBwLive = (stdout: string): BwDoc | null => {
  let raw: unknown
  try {
    raw = JSON.parse(stdout)
  } catch {
    return null
  }
  if (raw === null || typeof raw !== 'object') return null
  const doc = raw as Record<string, unknown>
  if (doc.v !== 1) return null
  const list = (v: unknown): Array<Record<string, unknown>> =>
    Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => x !== null && typeof x === 'object') : []
  const open: BwOpen[] = []
  for (const e of list(doc.open)) {
    const seat = str(e.seat)
    if (!seat) continue
    const id = str(e.run_id) ?? `${str(e.panel) ?? 'panel'}:${seat}`
    open.push({
      id: `bw:${id}`,
      seat,
      model: str(e.model),
      label: str(e.label),
      start: ms(e.start),
      isLive: e.state === undefined || e.state === 'live',
      ctx: num(e.ctx),
      window: num(e.window),
      usd: num(e.cost_usd),
      color: str(e.color),
    })
  }
  const recent: BwRecent[] = []
  for (const e of list(doc.recent)) {
    const seat = str(e.seat)
    const end = ms(e.end)
    const id = str(e.run_id)
    if (!seat || end === null || !id) continue
    const tin = num(e.tokens_in)
    const tout = num(e.tokens_out)
    recent.push({
      id: `bw:${id}`,
      seat,
      model: str(e.model),
      label: str(e.label),
      start: ms(e.start),
      end,
      ok: typeof e.ok === 'boolean' ? e.ok : null,
      tokens: tin === null && tout === null ? null : (tin ?? 0) + (tout ?? 0),
      usd: num(e.cost_usd),
      peak: num(e.ctx_peak),
    })
  }
  return { open, recent, error: str(doc.error) }
}
