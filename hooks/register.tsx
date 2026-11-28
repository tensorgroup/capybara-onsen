// Capybara Onsen: a pane that shows this session's agents as capybaras in a hot spring
// (or as fruit on a tree). This file wires the plugin to Claude Code; the drawing, the
// motion and the bookkeeping live in the other files of this folder.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { History, Live, SeatConfig, Theme } from '../types'
import { DEMO_SEATS, demoHistory, demoLive } from './demo'
import {
  addSample, agentLive, applyBw, emptyHistory, endRun, isPartsDue, isSampleDue, markBackground, openBashSeat,
  recordAgents, SEAT_MAX_MS, seatFigures, seatLive,
} from './history'
import { paneLines, sceneColsFor, sceneRowsFor, THEMES } from './layout'
import { colorFor } from './model'
import { advanceOrchard } from './orchard'
import { advance, emptyPool, TICK_MS } from './pool'
import { backgroundExit, forgetSeatFile, readBw, readSeatsFile, seatUsage } from './readers'
import { expandHome, isBackgrounded, matchSeat, outputPathOf, seatLabel } from './seats'
import { paneTree } from './view'

const PANE = 'capybara-onsen'
const TITLE = 'Capybara Onsen'

// Change a tag when that value's fields change: a stored value with another tag reads as new.
const pool = atom({ plugin: 'capybara-onsen', key: 'pool' } as const, emptyPool(1), { shape: 'pool-1' })
const history = atom({ plugin: 'capybara-onsen', key: 'history' } as const, emptyHistory(), { shape: 'history-1' })
const demo = atom({ plugin: 'capybara-onsen', key: 'demo' } as const, false, { shape: 'demo-1' })
const seatsAtom = atom({ plugin: 'capybara-onsen', key: 'seats' } as const, [] as SeatConfig[], { shape: 'seats-1' })
const themeAtom = atom({ plugin: 'capybara-onsen', key: 'theme' } as const, '' as Theme | '', { shape: 'theme-1' })

const DEFAULT_SEATS = '~/.config/capybara-onsen/seats.json'
const SLOW_EVERY = 12 // a pane nobody draws moves once a second, not twelve times

const str = (v: unknown, fallback: string): string => (typeof v === 'string' && v.length > 0 ? v : fallback)

/** What the module keeps between ticks; a reload starts it over, and the state stays. */
const S = {
  optTheme: 'onsen' as Theme,
  optPictures: 'auto',
  optSeats: DEFAULT_SEATS,
  optBw: 'bw',
  latest: [] as Live[],
  scene: { cols: 72, rows: 14 },
  tickCount: 0,
  drawnAt: -1000,
  isTicking: false,
  isPolling: false,
  isBwBusy: false,
  bwRetryAt: 0,
  slowAt: 0,
  seatsAt: 0,
  theme: 'onsen' as Theme,
  home: '',
  cwd: '',
  picsAuto: false,
  isStarted: false,
  /** Colors of the agents at work since the last sample, so a short run still shows. */
  seen: new Map<string, string>(),
}

const stepFor = (t: Theme) => (t === 'orchard' ? advanceOrchard : advance)

async function loadSeats($: EngineInterface): Promise<SeatConfig[]> {
  const seats = await readSeatsFile($, expandHome(S.optSeats, S.home))
  const shown = await read($, seatsAtom)
  if (JSON.stringify(shown) !== JSON.stringify(seats)) await update($, seatsAtom, () => seats)
  return seats
}

async function poll($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  const chosen = (await read($, themeAtom)) || S.optTheme
  if (chosen !== S.theme) {
    S.theme = chosen
    await update($, pool, p => ({ ...emptyPool(p.seed), seed: p.seed }))
  }
  if (await read($, demo)) {
    S.latest = demoLive(now)
    return
  }
  if (now - S.seatsAt >= 30_000) {
    S.seatsAt = now
    await loadSeats($)
  }
  const [usage, model, agents] = await Promise.all([$.session.usage(), $.session.model(), $.agent.list()])
  // Demo mode may have started while this poll waited: then it writes nothing real.
  if (await read($, demo)) return
  const mainModel = model ?? ''
  const main: Live = {
    id: 'main', kind: 'main', name: 'main', model: mainModel,
    fill: usage.context.percent === undefined ? null : usage.context.percent / 100,
    ctxTokens: usage.context.tokens ?? null, start: usage.startedAt || now, isDone: false,
  }
  const subs = agents.map(a => agentLive(a, mainModel))
  let h = await read($, history)
  if (await read($, demo)) return
  S.latest = [main, ...subs, ...seatLive(h)]
  for (const l of S.latest) if (l.kind !== 'main' && !l.isDone) S.seen.set(l.id, colorFor(l.kind, l.model, l.fruit, l.color))

  // What fills the main context: a local estimate (no request), about once a minute.
  let parts: Array<[string, number]> | undefined
  if (isSampleDue(h, now) && isPartsDue(h, now)) {
    try {
      const u = await $.session.usage({ breakdown: 'summary' })
      parts = (u.context.breakdown?.categories ?? []).filter(c => c.kind === 'used' && c.tokens > 0).map(c => [c.name, c.tokens])
    } catch {
      parts = undefined
    }
  }
  const isDue = isSampleDue(h, now)
  const colors = [...S.seen.values()]
  if (isDue) S.seen.clear()
  await update($, history, cur => {
    let next = recordAgents(cur, agents, mainModel, now)
    if (isDue) next = addSample(next, { t: now, ctx: main.fill, colors, ...(parts ? { parts } : {}) })
    return {
      ...next,
      stats: {
        ...next.stats,
        startedAt: usage.startedAt,
        usd: usage.cost?.usd ?? null,
        ctxTokens: usage.context.tokens ?? null,
        ctxWindow: usage.context.window,
        mainModel,
        limits: usage.rateLimits.map(l => ({ kind: l.kind, pct: l.percentUsed })),
      },
    }
  })
  h = await read($, history)
  if (now - S.slowAt >= 5000) {
    S.slowAt = now
    await closeSeats($, h, now)
    await readSeatFigures($, h, now)
    if (!S.isBwBusy && now >= S.bwRetryAt) {
      S.isBwBusy = true
      void pollBw($, h.stats.startedAt || now).finally(() => {
        S.isBwBusy = false
      })
    }
  }
}

/** Background seat calls end when their output file says so; any seat ends past the cap. */
async function closeSeats($: EngineInterface, h: History, now: number): Promise<void> {
  for (const r of h.runs) {
    if (r.source !== 'bash' || r.end !== null) continue
    if (now - r.start > SEAT_MAX_MS) {
      await update($, history, cur => endRun(cur, r.id, now, null))
      continue
    }
    if (!r.bg || !r.outPath) continue
    const code = await backgroundExit($, r.outPath)
    if (code !== undefined) {
      await update($, history, cur => endRun(cur, r.id, now, code === 0))
      forgetSeatFile(r.id)
    }
  }
}

async function readSeatFigures($: EngineInterface, h: History, now: number): Promise<void> {
  const seats = await read($, seatsAtom)
  for (const r of h.runs) {
    if (r.source !== 'bash' || r.end !== null) continue
    const seat = seats.find(s => s.name === r.seat)
    if (!seat?.runtime || !seat.home) continue
    const u = await seatUsage($, seat, r.id, r.start, S.cwd, S.home)
    if (u) await update($, history, cur => seatFigures(cur, r.id, u))
  }
  void now
}

async function pollBw($: EngineInterface, since: number): Promise<void> {
  const got = await readBw($, S.optBw, S.cwd, since)
  const now = await $.clock.now()
  // A bw that is missing or fails is tried again in a minute; the header shows no bw age.
  if (!got.doc) {
    S.bwRetryAt = now + 60_000
    return
  }
  const doc = got.doc
  const seats = await read($, seatsAtom)
  await update($, history, cur => {
    const withBw = applyBw(cur, doc, seats, now)
    return { ...withBw, stats: { ...withBw.stats, bw: { at: now, note: got.note } } }
  })
}

/** A model's Bash call that matches the seats file opens that seat's run. */
async function seeToolUses($: EngineInterface, content: readonly unknown[]): Promise<void> {
  const seats = await read($, seatsAtom)
  if (seats.length === 0) return
  for (const b of content) {
    const block = b as { type?: string; id?: string; name?: string; input?: { command?: unknown; description?: unknown; run_in_background?: unknown } }
    if (block.type !== 'tool_use' || block.name !== 'Bash' || typeof block.id !== 'string') continue
    const command = typeof block.input?.command === 'string' ? block.input.command : ''
    const seat = matchSeat(command, seats)
    if (!seat) continue
    const desc = typeof block.input?.description === 'string' ? block.input.description : undefined
    const now = await $.clock.now()
    const id = `bash:${block.id}`
    await update($, history, cur => openBashSeat(cur, id, seat, seatLabel(command, seat.match, desc), now, block.input?.run_in_background === true))
  }
}

/** A Bash result closes its seat run, unless the call went on in the background. */
async function seeToolResults($: EngineInterface, content: readonly unknown[]): Promise<void> {
  const h = await read($, history)
  for (const b of content) {
    const block = b as { type?: string; tool_use_id?: string; content?: unknown; is_error?: boolean }
    if (block.type !== 'tool_result' || typeof block.tool_use_id !== 'string') continue
    const id = `bash:${block.tool_use_id}`
    const run = h.runs.find(r => r.id === id && r.end === null)
    if (!run) continue
    const text = typeof block.content === 'string'
      ? block.content
      : Array.isArray(block.content)
        ? block.content.map(c => (typeof (c as { text?: unknown }).text === 'string' ? (c as { text: string }).text : '')).join('\n')
        : ''
    if (isBackgrounded(text) || (run.bg && outputPathOf(text.slice(0, 300)))) {
      await update($, history, cur => markBackground(cur, id, outputPathOf(text.slice(0, 300))))
    } else if (!run.bg) {
      const now = await $.clock.now()
      await update($, history, cur => endRun(cur, id, now, block.is_error !== true))
    }
  }
}

async function startClock($: EngineInterface): Promise<void> {
  if (S.isStarted) return
  S.isStarted = true
  $.clock.every(TICK_MS, () => {
    S.tickCount += 1
    // About twelve frames a second while the pane is drawn; once a second when it is not.
    if (S.isTicking || (S.tickCount - S.drawnAt > 40 && S.tickCount % SLOW_EVERY !== 0)) return
    S.isTicking = true
    void update($, pool, p => stepFor(S.theme)(p, S.latest, S.scene.cols, S.scene.rows))
      .catch(() => {})
      .finally(() => {
        S.isTicking = false
      })
  })
  $.clock.every(1000, () => {
    if (S.isPolling) return
    S.isPolling = true
    void poll($).catch(() => {}).finally(() => {
      S.isPolling = false
    })
  })
}


export const register: Register = (on, options) => {
  S.optTheme = (THEMES as string[]).includes(String(options.theme)) ? (options.theme as Theme) : 'onsen'
  S.optPictures = str(options.pictures, 'auto')
  S.optSeats = str(options.seatsPath, DEFAULT_SEATS)
  S.optBw = str(options.bwPath, 'bw')
  S.theme = S.optTheme

  on('session.start', async ($, e, next) => {
    S.cwd = e.cwd
    try {
      S.home = (await $.env.get('HOME')) ?? ''
      const termProgram = (await $.env.get('TERM_PROGRAM')) ?? ''
      const term = (await $.env.get('TERM')) ?? ''
      const kitty = await $.env.get('KITTY_WINDOW_ID')
      S.picsAuto = /^(ghostty|iTerm\.app)$/i.test(termProgram) || /kitty|ghostty/i.test(term) || kitty !== undefined
    } catch {
      S.picsAuto = false
    }
    await $.command.register({
      name: 'onsen',
      description: 'Open the Capybara Onsen pane: your agents as capybaras in a hot spring',
      argumentHint: '[demo | theme onsen|orchard]',
    })
    try {
      await loadSeats($)
    } catch {
      // no seats file: nothing to match
    }
    await startClock($)
    return next(e)
  })

  // A /clear starts the session's figures over; the clock and the polls go on.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      S.seen.clear()
      S.latest = S.latest.filter(l => l.kind === 'main')
      await update($, history, () => emptyHistory()).catch(() => {})
      await update($, pool, p => ({ ...p, swimmers: p.swimmers.filter(s => s.kind === 'main') })).catch(() => {})
    }
    return next(e)
  })

  on('command.run', { command: 'onsen' }, async ($, e) => {
    const [word, arg] = e.args.trim().split(/\s+/)
    if (word === 'demo') {
      const isOn = !(await read($, demo))
      const now = await $.clock.now()
      await update($, demo, () => isOn)
      // Swap the runners at once, so no tick draws a real runner into the demo scene.
      S.latest = isOn ? demoLive(now) : []
      await update($, pool, p => emptyPool(p.seed))
      await $.ui.open({ id: PANE, title: TITLE })
      return { text: isOn ? 'Demo mode is on: made-up agents, seats and costs. /onsen demo turns it off.' : 'Demo mode is off.' }
    }
    if (word === 'theme') {
      if (!arg || !(THEMES as string[]).includes(arg)) return { text: `Themes: ${THEMES.join(', ')}. Example: /onsen theme orchard` }
      await update($, themeAtom, () => arg as Theme)
      await $.ui.open({ id: PANE, title: TITLE })
      return { text: `Theme: ${arg}.` }
    }
    await $.ui.open({ id: PANE, title: TITLE })
    return { text: 'The onsen is open.' }
  })

  // Seats are S.seen in the rows the conversation keeps: no hook on the Bash call itself, so
  // a Bash call can still move to the background. The row is stored as it came.
  on('session.append', { door: 'response' }, async ($, e, next) => {
    const stored = await next(e)
    if (e.message.type === 'assistant') await seeToolUses($, e.message.content ?? []).catch(() => {})
    return stored
  })
    .catch(($, e, next) => next(e))
  on('session.append', { door: 'tool-result' }, async ($, e, next) => {
    const stored = await next(e)
    await seeToolResults($, e.message.content ?? []).catch(() => {})
    return stored
  })
    .catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const els = $.ui.resolve(e)
    const [p, isDemo, seats, chosen] = await Promise.all([read($, pool), read($, demo), read($, seatsAtom), read($, themeAtom)])
    let now = 0
    try {
      now = await $.clock.now()
    } catch {
      now = 0
    }
    const cols = Math.max(24, e.props.bodyColumns)
    const bodyRows = e.props.scroll.bodyRows
    const sceneCols = sceneColsFor(cols)
    S.scene = { cols: sceneCols, rows: sceneRowsFor(sceneCols, bodyRows) }
    S.drawnAt = S.tickCount
    const hasImage = 'Image' in els
    const pics = hasImage && (S.optPictures === 'on' || (S.optPictures === 'auto' && S.picsAuto))
    const lines = paneLines({
      pool: p,
      history: isDemo ? demoHistory(now) : await read($, history),
      // Demo mode shows made-up seats only, never the names in the user's seats file.
      seats: isDemo ? DEMO_SEATS : seats,
      theme: chosen || S.optTheme,
      now,
      cols,
      bodyRows,
      pics,
      isDemo,
    })
    return paneTree({ Box: els.Box, Text: els.Text, ...(pics && hasImage ? { Image: els.Image } : {}) }, lines)
  })
}

