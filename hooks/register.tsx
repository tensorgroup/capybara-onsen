// Capybara Onsen: a pane that shows this session's agents as capybaras in a hot spring
// (or as fruit on a tree). This file wires the plugin to Claude Code; the drawing, the
// motion and the bookkeeping live in the other files of this folder.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Announce, History, View, Live, SeatConfig, Theme } from '../types'
import {
  AUTO_FIELD, autoCommand, CLAIM_FIELD, EMPTY_STARTUP, hideClaimRow, isStartedUp, noteClaimer, otherAnnounce,
  otherClaimer, startUp, stepAsideText, takeOpen, yieldsTo,
} from './agent-visualizer'
import type { StartupStore } from './agent-visualizer'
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
const SELF = 'capybara-onsen'
const COMMAND = 'onsen'

// Change a tag when that value's fields change: a stored value with another tag reads as new.
const pool = atom({ plugin: 'capybara-onsen', key: 'pool' } as const, emptyPool(1), { shape: 'pool-1' })
const history = atom({ plugin: 'capybara-onsen', key: 'history' } as const, emptyHistory(), { shape: 'history-1' })
const demo = atom({ plugin: 'capybara-onsen', key: 'demo' } as const, false, { shape: 'demo-1' })
const seatsAtom = atom({ plugin: 'capybara-onsen', key: 'seats' } as const, [] as SeatConfig[], { shape: 'seats-1' })
const themeAtom = atom({ plugin: 'capybara-onsen', key: 'theme' } as const, '' as Theme | '', { shape: 'theme-1' })
// What this plugin writes when the pane opens, so another agent visualizer steps aside
// (hooks/agent-visualizer.ts).
const announce = atom(
  { plugin: 'capybara-onsen', key: 'agentVisualizer' } as const,
  { title: TITLE, command: COMMAND, openedAt: 0, isAuto: false } as Announce,
  { shape: 'agent-visualizer-1' },
)
// The last open: when, whether by itself, and whether it is still on its way (an announce
// that lands then marks it `isYielded`, and the open closes the pane when it lands). In
// $.state, not S: a change to this plugin's /config rows reloads the module.
const viewAtom = atom(
  { plugin: 'capybara-onsen', key: 'view' } as const,
  { isAuto: false, openedAt: 0, isOpening: false, isYielded: false } as View,
  { shape: 'view-2' },
)

const STARTUP = { plugin: 'capybara-onsen', key: 'startup' } as const
const CLAIM_NOTE = { plugin: 'capybara-onsen', key: 'agentVisualizerClaim' } as const

/** The session's start-up record (hooks/agent-visualizer.ts), compare-and-set only. */
function storeFor($: EngineInterface): StartupStore {
  return {
    read: async () => {
      const { value, version } = await $.state.get(STARTUP)
      return { value: value?.shape === 'startup-1' ? value.value : EMPTY_STARTUP, version }
    },
    write: async (value, ifVersion) =>
      (await $.state.set(STARTUP, { shape: 'startup-1', value }, { ifVersion })).isSet,
    noteClaim: async at => {
      await $.state.set(CLAIM_NOTE, { shape: 'agent-visualizer-claim-1', value: { at } })
    },
  }
}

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

/** The engine's record: whether the pane is open now. It outlives a reload. */
async function isPaneUp($: EngineInterface): Promise<boolean> {
  try {
    return (await $.ui.panes()).some(p => p.id === PANE)
  } catch {
    return false
  }
}

function toast($: EngineInterface, text: string): void {
  try {
    $.ui.toast(text, { timeoutMs: 10000 })
  } catch (error) {
    $.ui.log(String(error), { to: 'debug' })
  }
}

/** Close the pane. False when the close was refused: the pane stays as it was. */
async function closePane($: EngineInterface): Promise<boolean> {
  try {
    await $.ui.close({ id: PANE })
  } catch (error) {
    $.ui.log(String(error), { to: 'debug' })
  }
  return !(await isPaneUp($))
}

/** Open the pane and tell the other agent visualizers, so they step aside. */
async function openPane($: EngineInterface, isAuto: boolean): Promise<void> {
  let openedAt = 0
  try {
    openedAt = await $.clock.now()
  } catch (error) {
    $.ui.log(String(error), { to: 'debug' })
  }
  await update($, viewAtom, () => ({ isAuto, openedAt, isOpening: true, isYielded: false }))
  let isPlaced = false
  try {
    isPlaced = (await $.ui.open({ id: PANE, title: TITLE })).isPlaced
  } catch (error) {
    $.ui.log(String(error), { to: 'debug' })
  }
  const after = await read($, viewAtom)
  await update($, viewAtom, v => ({ ...v, isOpening: false, isYielded: false }))
  // A later announce came while the pane was on its way: it wins, so close at once.
  if (after.isYielded) {
    await closePane($)
    return
  }
  // A pane the engine did not place shows nothing: it must not close the other one.
  if (!isPlaced) return
  try {
    await update($, announce, () => ({ title: TITLE, command: COMMAND, openedAt, isAuto }))
  } catch (error) {
    $.ui.log(String(error), { to: 'debug' })
  }
}

/** Opens the pane when the start-up decided so; one copy alone gets the go. */
async function openIfDecided($: EngineInterface): Promise<void> {
  if ((await takeOpen(storeFor($))) && !(await isPaneUp($))) await openPane($, true)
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
      name: COMMAND,
      description: 'Open the Capybara Onsen pane: your agents as capybaras in a hot spring',
      argumentHint: '[demo | theme onsen|orchard | auto on|off]',
    })
    try {
      await loadSeats($)
    } catch {
      // no seats file: nothing to match
    }
    await startClock($)
    // A `claude -p` run (a review seat, a script) has no one to show a pane to: it claims
    // nothing and opens nothing.
    if (!e.isInteractive) return next(e)
    const store = storeFor($)
    // A reload (a /config row of this plugin changed, an update) runs session.start again.
    // Once the start-up is over, only an open it decided and nobody did yet is left.
    if (await isStartedUp(store)) {
      void openIfDecided($).catch(error => $.ui.log(`capybara-onsen open: ${String(error)}`, { to: 'debug' }))
      return next(e)
    }
    // The /config rows the start-up reads come in a moment after session.start, so it runs
    // from a timer, not here.
    $.clock.after(0, () => {
      void (async () => {
        await startUp($, SELF, TITLE, COMMAND, options[CLAIM_FIELD] === true, options[AUTO_FIELD] !== false, store)
        await openIfDecided($)
      })().catch(error => $.ui.log(`capybara-onsen start-up: ${String(error)}`, { to: 'debug' }))
    })
    return next(e)
  })

  // The claim row is bookkeeping: keep it out of /config.
  on('config.describe', { key: `${SELF}.${CLAIM_FIELD}` }, (_, e) => hideClaimRow(e))

  // Another agent visualizer opened its view: this pane closes when the other is later. The
  // matcher names the key alone, so the engine passes every plugin's write of it.
  on('state.set', { key: 'agentVisualizer' } as never, async ($: EngineInterface, e: any, next: any) => {
    try {
      const other = otherAnnounce(e, SELF)
      if (other === null) return next(e)
      const v = await read($, viewAtom)
      if (!yieldsTo(other, SELF, v.openedAt)) return next(e)
      if (v.isOpening) {
        await update($, viewAtom, w => ({ ...w, isYielded: true }))
      } else if ((await isPaneUp($)) && (await closePane($))) {
        toast($, stepAsideText(TITLE, COMMAND, other, v.isAuto))
      }
    } catch (error) {
      $.ui.log(`capybara-onsen step-aside: ${String(error)}`, { to: 'debug' })
    }
    return next(e)
  })

  // Another agent visualizer claimed in this session: the settle step needs its name.
  on('state.set', { key: 'agentVisualizerClaim' } as never, async ($: EngineInterface, e: any, next: any) => {
    const claimer = otherClaimer(e, SELF)
    if (claimer !== null) await noteClaimer(storeFor($), claimer).catch(() => undefined)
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

  on('command.run', { command: COMMAND }, async ($, e) => {
    const [word, arg] = e.args.trim().split(/\s+/)
    const answer = await autoCommand($, SELF, TITLE, COMMAND, word, arg)
    if (answer !== null) return { text: answer }
    if (word === 'demo') {
      const isOn = !(await read($, demo))
      const now = await $.clock.now()
      await update($, demo, () => isOn)
      // Swap the runners at once, so no tick draws a real runner into the demo scene.
      S.latest = isOn ? demoLive(now) : []
      await update($, pool, p => emptyPool(p.seed))
      await openPane($, false)
      return { text: isOn ? 'Demo mode is on: made-up agents, seats and costs. /onsen demo turns it off.' : 'Demo mode is off.' }
    }
    if (word === 'theme') {
      if (!arg || !(THEMES as string[]).includes(arg)) return { text: `Themes: ${THEMES.join(', ')}. Example: /onsen theme orchard` }
      await update($, themeAtom, () => arg as Theme)
      await openPane($, false)
      return { text: `Theme: ${arg}.` }
    }
    await openPane($, false)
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

