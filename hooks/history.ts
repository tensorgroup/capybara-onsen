// The session's history: one run per subagent or seat, samples for the charts, and the
// session's figures. Pure: no `$`; register.tsx reads the engine and hands the data in.

import type { AgentInfo } from 'claude-code'

import type { History, Live, Run, Sample, SeatConfig } from '../types'
import { colorFor, firstLine } from './model'
import type { BwDoc } from './seats'

export const MAX_RUNS = 80
export const MAX_SAMPLES = 1080 // three hours at one sample each ten seconds
export const SAMPLE_MS = 10_000
export const PARTS_MS = 60_000
/** A seat run with no end seen after this long is closed as "end not known". */
export const SEAT_MAX_MS = 2 * 60 * 60_000

const DONE = new Set(['completed', 'failed', 'killed'])

export const emptyHistory = (): History => ({
  runs: [],
  samples: [],
  stats: { startedAt: 0, usd: null, ctxTokens: null, ctxWindow: 0, mainModel: '', limits: [], bw: null },
})

export type Agent = Pick<AgentInfo, 'id' | 'description' | 'name' | 'type' | 'status' | 'model' | 'contextWindowSize' | 'tokenCount' | 'startTime' | 'label' | 'cost' | 'lastRequest'>

/** A subagent as the pool shows it. */
export const agentLive = (a: Agent, mainModel: string): Live => ({
  id: a.id,
  kind: 'agent',
  name: firstLine(a.description) || a.name || a.type,
  model: a.model ?? a.lastRequest?.model ?? mainModel,
  fill: a.contextWindowSize ? a.tokenCount / a.contextWindowSize : null,
  ctxTokens: a.tokenCount || null,
  start: a.startTime,
  isDone: DONE.has(a.status),
})

const keep = (runs: Run[]): Run[] => {
  if (runs.length <= MAX_RUNS) return runs
  // Drop the oldest finished runs first; open ones stay.
  const finished = runs.filter(r => r.end !== null).sort((a, b) => (a.end ?? 0) - (b.end ?? 0))
  const drop = new Set(finished.slice(0, runs.length - MAX_RUNS).map(r => r.id))
  return runs.filter(r => !drop.has(r.id))
}

/** Records each subagent: a new run, or the one it has, with its peak, tokens and cost. */
export const recordAgents = (h: History, agents: readonly Agent[], mainModel: string, now: number): History => {
  const runs = h.runs.slice()
  for (const a of agents) {
    const live = agentLive(a, mainModel)
    const i = runs.findIndex(r => r.id === a.id)
    const old: Run = i >= 0 ? runs[i]! : {
      id: a.id, kind: 'agent', name: live.name, model: live.model, start: a.startTime, end: null,
      peak: 0, tokens: 0, usd: null, label: '', ok: null, color: colorFor('agent', live.model), source: 'agent',
    }
    const run: Run = {
      ...old,
      model: live.model || old.model,
      color: colorFor('agent', live.model || old.model),
      end: live.isDone ? (old.end ?? now) : null,
      peak: Math.max(old.peak, live.fill ?? 0),
      tokens: Math.max(old.tokens, a.tokenCount),
      usd: a.cost?.usd ?? old.usd,
      label: firstLine(a.label) && firstLine(a.label) !== live.name ? firstLine(a.label).slice(0, 120) : old.label,
      ok: live.isDone ? a.status === 'completed' : null,
    }
    if (i >= 0) runs[i] = run
    else runs.push(run)
  }
  return { ...h, runs: keep(runs.sort((p, q) => p.start - q.start)) }
}

export const addSample = (h: History, s: Sample): History => ({ ...h, samples: [...h.samples, s].slice(-MAX_SAMPLES) })

export const isSampleDue = (h: History, now: number): boolean => {
  const last = h.samples[h.samples.length - 1]
  return !last || now - last.t >= SAMPLE_MS
}

export const isPartsDue = (h: History, now: number): boolean => {
  const last = [...h.samples].reverse().find(s => s.parts)
  return !last || now - last.t >= PARTS_MS
}

// ------------------------------------------------------------------ seats

/** A seat run opened by a Bash call that matched the seats file. */
export const openBashSeat = (h: History, id: string, seat: SeatConfig, label: string, now: number, isBg: boolean): History => {
  if (h.runs.some(r => r.id === id)) return h
  const run: Run = {
    id, kind: seat.kind, name: seat.name, model: seat.model, start: now, end: null, peak: 0, tokens: 0, usd: null,
    label, ok: null, color: colorFor(seat.kind, seat.model, seat.fruit, seat.color), source: 'bash', bg: isBg, seat: seat.name,
    ...(seat.fruit ? { fruit: seat.fruit } : {}),
  }
  return { ...h, runs: keep([...h.runs, run]) }
}

export const endRun = (h: History, id: string, end: number, ok: boolean | null): History => ({
  ...h,
  runs: h.runs.map(r => (r.id === id && r.end === null ? { ...r, end, ok } : r)),
})

export const markBackground = (h: History, id: string, outPath: string | undefined): History => ({
  ...h,
  runs: h.runs.map(r => (r.id === id ? { ...r, bg: true, ...(outPath ? { outPath } : {}) } : r)),
})

/** Live figures for a seat run, from its CLI's files or from bw. */
export const seatFigures = (h: History, id: string, u: { ctx: number | null; window: number | null; usd: number | null }): History => ({
  ...h,
  runs: h.runs.map(r => {
    if (r.id !== id) return r
    const ctx = u.ctx ?? r.ctx ?? null
    const window = u.window ?? r.window ?? null
    return {
      ...r,
      ctx,
      window,
      tokens: Math.max(r.tokens, ctx ?? 0),
      peak: ctx && window ? Math.max(r.peak, ctx / window) : r.peak,
      usd: u.usd ?? r.usd,
    }
  }),
})

/** Open seat runs as the pool shows them. */
export const seatLive = (h: History): Live[] =>
  h.runs.filter(r => r.kind !== 'agent' && r.end === null).map(r => ({
    id: r.id,
    kind: r.kind,
    name: r.name,
    model: r.model,
    fill: r.ctx && r.window ? r.ctx / r.window : null,
    ctxTokens: r.ctx ?? null,
    start: r.start,
    isDone: false,
    ...(r.fruit ? { fruit: r.fruit } : {}),
  }))

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * What `bw live` reported: its open runs (a seat already open from a Bash call takes the
 * figures instead), its runs that ended, and bw runs it no longer lists, closed.
 */
export const applyBw = (h: History, doc: BwDoc, seats: readonly SeatConfig[], now: number): History => {
  let runs = h.runs.slice()
  const conf = (name: string) => seats.find(s => same(s.name, name))
  const openIds = new Set<string>()
  for (const e of doc.open) {
    if (!e.isLive) continue
    const bash = runs.find(r => r.source === 'bash' && r.end === null && same(r.seat ?? r.name, e.seat))
    if (bash) {
      runs = seatFigures({ ...h, runs }, bash.id, { ctx: e.ctx, window: e.window, usd: e.usd }).runs
      continue
    }
    openIds.add(e.id)
    const c = conf(e.seat)
    const kind = c?.kind ?? 'seat'
    const model = e.model ?? c?.model ?? ''
    const i = runs.findIndex(r => r.id === e.id)
    const base: Run = i >= 0 ? runs[i]! : {
      id: e.id, kind, name: e.seat, model, start: e.start ?? now, end: null, peak: 0, tokens: 0, usd: null,
      label: e.label ?? '', ok: null, color: colorFor(kind, model, c?.fruit, c?.color ?? e.color ?? undefined), source: 'bw',
      ...(c?.fruit ? { fruit: c.fruit } : {}),
    }
    if (i >= 0) runs[i] = base
    else runs.push(base)
    runs = seatFigures({ ...h, runs }, e.id, { ctx: e.ctx, window: e.window, usd: e.usd }).runs
  }
  const ended = new Map(doc.recent.map(r => [r.id, r]))
  for (const e of doc.recent) {
    if (e.end < h.stats.startedAt) continue
    // A Bash seat run that ended at about the same time is the same run.
    if (runs.some(r => r.source === 'bash' && same(r.seat ?? r.name, e.seat) && r.end !== null && Math.abs(r.end - e.end) < 60_000)) continue
    const c = conf(e.seat)
    const kind = c?.kind ?? 'seat'
    const model = e.model ?? c?.model ?? ''
    const i = runs.findIndex(r => r.id === e.id)
    const run: Run = {
      ...(i >= 0 ? runs[i]! : {
        id: e.id, kind, name: e.seat, model, start: e.start ?? e.end, peak: 0, tokens: 0, usd: null, label: e.label ?? '',
        color: colorFor(kind, model, c?.fruit, c?.color), source: 'bw' as const, ...(c?.fruit ? { fruit: c.fruit } : {}),
      }),
      end: e.end,
      ok: e.ok,
      tokens: e.tokens ?? (i >= 0 ? runs[i]!.tokens : 0),
      usd: e.usd ?? (i >= 0 ? runs[i]!.usd : null),
      // bw's ctx_peak is a token count; with no window, the history shows it as tokens.
      ...(e.peak !== null ? { ctx: e.peak } : {}),
    }
    if (i >= 0) runs[i] = run
    else runs.push(run)
  }
  runs = runs.map(r => (r.source === 'bw' && r.end === null && !openIds.has(r.id) && !ended.has(r.id) ? { ...r, end: now, ok: null } : r))
  return { ...h, runs: keep(runs.sort((p, q) => p.start - q.start)) }
}
