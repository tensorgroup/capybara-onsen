// Demo mode: made-up agents, seats, history and costs, for screenshots. Pure: no `$`.
// Every name, label, model id and figure here is invented.

import type { History, Live, Run, Sample, SeatConfig } from '../types'
import { colorFor } from './model'

const MIN = 60_000

export const DEMO_SEATS: SeatConfig[] = [
  { name: 'Second opinion', match: 'my-seat.sh', model: 'seat-model-a', kind: 'seat', fruit: 'cherry' },
  { name: 'Night shift', match: 'night-shift.sh', model: 'seat-model-b', kind: 'seat', fruit: 'grapes' },
  { name: 'Fresh eyes', match: 'my-review.sh', model: 'claude-opus-9-3', kind: 'review' },
]

/** The runners at work now. */
export const demoLive = (now: number): Live[] => [
  { id: 'main', kind: 'main', name: 'main', model: 'claude-opus-9-3', fill: 0.34, ctxTokens: 136_000, start: now - 48 * MIN, isDone: false },
  { id: 'd-explore', kind: 'agent', name: 'Map the parser', model: 'claude-haiku-9-1', fill: 0.09, ctxTokens: 18_000, start: now - 1 * MIN, isDone: false },
  { id: 'd-tests', kind: 'agent', name: 'Write the cache tests', model: 'claude-sonnet-9-2', fill: 0.46, ctxTokens: 92_000, start: now - 7 * MIN, isDone: false },
  { id: 'd-plan', kind: 'agent', name: 'Check the migration plan', model: 'claude-opus-9-3', fill: 0.81, ctxTokens: 810_000, start: now - 34 * MIN, isDone: false },
  { id: 'd-notes', kind: 'agent', name: 'Draft the release notes', model: 'claude-fable-9-4', fill: 0.28, ctxTokens: 56_000, start: now - 3 * MIN, isDone: false },
  { id: 'd-eyes', kind: 'review', name: 'Fresh eyes', model: 'claude-opus-9-3', fill: 0.22, ctxTokens: 220_000, start: now - 12 * MIN, isDone: false },
  { id: 'd-second', kind: 'seat', name: 'Second opinion', model: 'seat-model-a', fill: null, ctxTokens: 64_000, start: now - 6 * MIN, isDone: false, fruit: 'cherry' },
  { id: 'd-night', kind: 'seat', name: 'Night shift', model: 'seat-model-b', fill: 0.55, ctxTokens: 140_000, start: now - 21 * MIN, isDone: false, fruit: 'grapes' },
]

const run = (now: number, r: Omit<Run, 'color' | 'start' | 'end' | 'source'> & { from: number; to: number | null; source?: Run['source'] }): Run => ({
  ...r,
  start: now - r.from * MIN,
  end: r.to === null ? null : now - r.to * MIN,
  color: colorFor(r.kind, r.model, r.fruit),
  source: r.source ?? 'agent',
})

/** Finished runs, the open ones, samples for the charts, and the session's figures. */
export const demoHistory = (now: number): History => {
  const runs: Run[] = [
    run(now, { id: 'h1', kind: 'agent', name: 'Find the slow query', model: 'claude-haiku-9-1', from: 44, to: 41, peak: 0.18, tokens: 36_000, usd: 0.04, label: 'Traced the slow page to one unindexed join', ok: true }),
    run(now, { id: 'h2', kind: 'agent', name: 'Add the index', model: 'claude-sonnet-9-2', from: 40, to: 31, peak: 0.52, tokens: 104_000, usd: 0.61, label: 'Added the index and a migration test', ok: true }),
    run(now, { id: 'h3', kind: 'seat', name: 'Second opinion', model: 'seat-model-a', from: 30, to: 26, peak: 0.31, tokens: 61_000, usd: 0.12, label: 'Second look at the migration', ok: true, fruit: 'cherry', source: 'bash' }),
    run(now, { id: 'h4', kind: 'agent', name: 'Tidy the docs', model: 'claude-haiku-9-1', from: 25, to: 23, peak: 0.07, tokens: 14_000, usd: 0.02, label: 'Fixed three broken links', ok: true }),
    run(now, { id: 'h5', kind: 'review', name: 'Fresh eyes', model: 'claude-opus-9-3', from: 22, to: 16, peak: 0.27, tokens: 270_000, usd: 1.92, label: 'Found a missing rollback step', ok: true }),
    run(now, { id: 'h6', kind: 'agent', name: 'Try the old parser', model: 'claude-fable-9-4', from: 15, to: 13, peak: 0.12, tokens: 24_000, usd: 0.38, label: 'Stopped: the old parser is gone', ok: false }),
    run(now, { id: 'd-plan', kind: 'agent', name: 'Check the migration plan', model: 'claude-opus-9-3', from: 34, to: null, peak: 0.81, tokens: 810_000, usd: 3.4, label: '', ok: null }),
    run(now, { id: 'd-night', kind: 'seat', name: 'Night shift', model: 'seat-model-b', from: 21, to: null, peak: 0.55, tokens: 140_000, usd: null, label: '', ok: null, fruit: 'grapes', source: 'bw' }),
    run(now, { id: 'd-eyes', kind: 'review', name: 'Fresh eyes', model: 'claude-opus-9-3', from: 12, to: null, peak: 0.22, tokens: 220_000, usd: null, label: '', ok: null, source: 'bash' }),
    run(now, { id: 'd-tests', kind: 'agent', name: 'Write the cache tests', model: 'claude-sonnet-9-2', from: 7, to: null, peak: 0.46, tokens: 92_000, usd: 0.41, label: '', ok: null }),
    run(now, { id: 'd-second', kind: 'seat', name: 'Second opinion', model: 'seat-model-a', from: 6, to: null, peak: 0.06, tokens: 64_000, usd: null, label: '', ok: null, fruit: 'cherry', source: 'bash' }),
    run(now, { id: 'd-notes', kind: 'agent', name: 'Draft the release notes', model: 'claude-fable-9-4', from: 3, to: null, peak: 0.28, tokens: 56_000, usd: 0.22, label: '', ok: null }),
    run(now, { id: 'd-explore', kind: 'agent', name: 'Map the parser', model: 'claude-haiku-9-1', from: 1, to: null, peak: 0.09, tokens: 18_000, usd: 0.01, label: '', ok: null }),
  ]
  const samples: Sample[] = []
  const span = 48 * MIN
  const parts = (k: number): Array<[string, number]> => [
    ['System prompt', 9_000],
    ['System tools', 22_000],
    ['MCP tools', 14_000],
    ['Memory files', 9_000],
    ['Skills', 6_000],
    ['Messages', Math.round(4_000 + k * 72_000)],
  ]
  for (let t = now - span; t <= now; t += 10_000) {
    const k = (t - (now - span)) / span
    const colors = runs.filter(r => r.start <= t && (r.end === null || r.end >= t)).map(r => r.color)
    const isMinute = Math.round((t - (now - span)) / 10_000) % 6 === 0
    samples.push({ t, ctx: 0.16 + k * 0.18, colors, ...(isMinute ? { parts: parts(k) } : {}) })
  }
  return {
    runs,
    samples,
    stats: {
      startedAt: now - 48 * MIN,
      usd: 12.84,
      ctxTokens: 136_000,
      ctxWindow: 400_000,
      mainModel: 'claude-opus-9-3',
      limits: [{ kind: 'five_hour', pct: 41 }, { kind: 'seven_day', pct: 18 }],
      bw: { at: now - 2_000, note: '1 open' },
    },
  }
}
