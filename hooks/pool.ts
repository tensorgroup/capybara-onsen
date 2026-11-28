// The onsen's geometry and how its swimmers move, one tick at a time. Pure: no `$`.
//
// Positions are in cells (floats). A cell is twice as tall as it is wide, so a step
// of one row counts as two columns of distance. A runner moves slower as its context
// fills, at most about four cells a second, and the scene draws every position between cells.

import type { Live, Pool, Swimmer, Wisp } from '../types'
import { sizeStep } from './model'
import { CAPY_H, CAPY_W, CELL_H, CELL_W, FRUIT_H, FRUIT_W, scaleOf } from './sprites'

export const TICK_MS = 80 // about 12 frames a second

/** The capybara at its middle size takes 4 columns by 2 rows; the bench fits that size. */
export const CAPY_COLS = 4
export const CAPY_ROWS = 2

/** Cells a runner's sprite takes at its size: [columns, rows]. */
export const cellsOf = (s: Pick<Live, 'kind' | 'fill' | 'ctxTokens'>): [number, number] => {
  const k = scaleOf(sizeStep(s.fill, s.ctxTokens))
  return s.kind === 'seat'
    ? [(FRUIT_W * k) / CELL_W, (FRUIT_H * k) / CELL_H]
    : [(CAPY_W * k) / CELL_W, (CAPY_H * k) / CELL_H]
}

export type Geom = {
  cols: number
  rows: number
  /** Rows of sky above the rim. */
  rimTop: number
  /** Columns of the pool, rim included: 0 to poolW - 1. */
  poolW: number
  /** The bench, right of the pool: its plank row and first column. */
  benchX: number
  plankRow: number
  benchSlots: number
}

export const geom = (cols: number, rows: number): Geom => {
  const benchW = cols >= 60 ? 15 : cols >= 40 ? 10 : 5
  const poolW = Math.max(12, cols - benchW)
  const rimTop = 2
  return {
    cols,
    rows,
    rimTop,
    poolW,
    benchX: poolW + 1,
    plankRow: Math.min(rows - 3, rimTop + 3),
    benchSlots: Math.max(1, Math.floor((cols - poolW - 1) / (CAPY_COLS + 2))),
  }
}

/** Where a runner (top-left of its sprite) may paddle or float, for its size. */
const areaOf = (g: Geom, s: Pick<Live, 'kind' | 'fill' | 'ctxTokens'>) => {
  const [w, h] = cellsOf(s)
  const x1 = Math.max(1.4, g.poolW - 1.4 - w)
  // A capybara's head may rise over the back rim; a fruit stays in the water.
  const y0 = isFruit(s) ? g.rimTop + 0.9 : g.rimTop + 1.3 - h * 0.45
  const y1 = Math.max(y0, g.rows - 1 - h + (isFruit(s) ? -0.1 : 0.25))
  return { x0: 1.4, x1, y0, y1 }
}

const isFruit = (s: Pick<Live, 'kind'>): boolean => s.kind === 'seat'

// A small seeded random (mulberry32), so a pool replays the same from the same seed.
const rand = (p: { seed: number }): number => {
  p.seed = (p.seed + 0x6d2b79f5) >>> 0
  let t = p.seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** The top speed, in cells a second. */
export const TOP_SPEED = 4

/**
 * How brisk a runner is, 0.1 to 0.95 of the top speed: a fresh run is brisk, a full context
 * is heavy (slower, dearer, near compaction). A runner whose fill is not known is at the middle.
 */
export const pace = (fill: number | null): number => 0.95 - 0.85 * Math.min(1, Math.max(0, fill ?? 0.5))

/** Cells a second: slower as the context fills; a floating fruit drifts at half that. */
export const speedOf = (s: Pick<Live, 'fill' | 'kind'>): number => {
  const v = TOP_SPEED * pace(s.fill)
  return isFruit(s) ? v * 0.5 : v
}

export const emptyPool = (seed = 1): Pool => ({ tick: 0, seed, cols: 0, rows: 0, swimmers: [], steam: [] })

const BENCH_TICKS = 50 // about four seconds on the bench
const FRUIT_FADE_TICKS = 14

const pickTarget = (p: { seed: number }, s: Swimmer, g: Geom): Swimmer => {
  const a = areaOf(g, s)
  return { ...s, tx: a.x0 + rand(p) * (a.x1 - a.x0), ty: a.y0 + rand(p) * (a.y1 - a.y0) }
}

const spawn = (p: { seed: number }, l: Live, g: Geom, tick: number): Swimmer => {
  const a = areaOf(g, l)
  const x = l.kind === 'main' ? (a.x0 + a.x1) / 2 : a.x0 + rand(p) * (a.x1 - a.x0)
  const y = l.kind === 'main' ? (a.y0 + a.y1) / 2 : a.y0 + rand(p) * (a.y1 - a.y0)
  const s: Swimmer = {
    ...l,
    x,
    y,
    tx: x,
    ty: y,
    facing: rand(p) < 0.5 ? 1 : -1,
    phase: 'swim',
    phaseAt: tick,
    blinkAt: tick + 20 + Math.floor(rand(p) * 60),
  }
  return pickTarget(p, s, g)
}

/** Moves toward (tx, ty) at `speed` cells a second; true once there. */
const step = (s: Swimmer, speed: number): [Swimmer, boolean] => {
  const dx = s.tx - s.x
  const dy = (s.ty - s.y) * 2
  const dist = Math.hypot(dx, dy)
  const move = (speed * TICK_MS) / 1000
  if (dist <= move || dist < 1e-6) return [{ ...s, x: s.tx, y: s.ty }, true]
  const k = move / dist
  const facing: 1 | -1 = Math.abs(dx) > 0.05 ? (dx > 0 ? 1 : -1) : s.facing
  return [{ ...s, x: s.x + dx * k, y: s.y + (dy * k) / 2, facing }, false]
}

const clampTo = (s: Swimmer, g: Geom): Swimmer => {
  const a = areaOf(g, s)
  return { ...s, x: Math.min(a.x1, Math.max(a.x0, s.x)), y: Math.min(a.y1, Math.max(a.y0, s.y)) }
}

const benchSlotX = (g: Geom, slot: number): number => g.benchX + slot * (CAPY_COLS + 2)

/** Whether the scene still has anything that moves on its own (steam always does). */
export const isMoving = (p: Pool): boolean => p.swimmers.length > 0 || p.steam.length > 0

/**
 * One tick: new agents slide in, gone ones climb out onto the bench (a fruit drifts off),
 * everyone else paddles toward a spot of its own, and the steam rises.
 */
export const advance = (prev: Pool, live: readonly Live[], cols: number, rows: number): Pool => {
  const g = geom(cols, rows)
  const p = { seed: prev.seed }
  const tick = prev.tick + 1
  const byId = new Map(live.map(l => [l.id, l]))
  const out: Swimmer[] = []
  const taken = new Set<number>()
  for (const s of prev.swimmers) if (s.phase === 'bench' || s.phase === 'climb') taken.add(benchSlotOf(s, g))

  for (const old of prev.swimmers) {
    const l = byId.get(old.id)
    let s: Swimmer = l ? { ...old, ...l } : { ...old, isDone: true }
    if (s.phase === 'swim') s = clampTo(s, g)
    if (s.isDone && s.phase === 'swim') {
      if (isFruit(s)) s = { ...s, phase: 'leave', phaseAt: tick }
      else {
        const slot = [...Array(g.benchSlots).keys()].find(k => !taken.has(k))
        const [w, h] = cellsOf(s)
        if (slot === undefined) s = { ...s, phase: 'leave', phaseAt: tick, tx: cols + 1, ty: g.plankRow + 0.5 - h }
        else {
          taken.add(slot)
          s = { ...s, phase: 'climb', phaseAt: tick, tx: g.poolW - 1.4 - w, ty: g.rimTop + 1.3 - h * 0.45, slot }
        }
      }
    }
    // Blinks: two ticks with the eyes shut, then the next one in two to seven seconds.
    if (s.phase === 'swim' && tick >= s.blinkAt + 2) s = { ...s, blinkAt: tick + 25 + Math.floor(rand(p) * 60) }

    if (s.phase === 'swim') {
      const [moved, there] = step(s, speedOf(s))
      s = there ? pickTarget(p, moved, g) : moved
    } else if (s.phase === 'climb') {
      // To the corner by the bench, then up onto the bench.
      const slot = s.slot ?? 0
      const [moved, there] = step(s, 4)
      s = moved
      if (there) {
        if (s.tx < g.poolW) s = { ...s, tx: benchSlotX(g, slot), ty: g.plankRow + 0.5 - cellsOf(s)[1], facing: 1 }
        else s = { ...s, phase: 'bench', phaseAt: tick, facing: -1 }
      }
    } else if (s.phase === 'bench') {
      if (tick - s.phaseAt >= BENCH_TICKS) s = { ...s, phase: 'leave', phaseAt: tick, tx: cols + 1, ty: s.y, facing: 1 }
    } else if (isFruit(s)) {
      s = { ...s, y: s.y + 0.03 }
      if (tick - s.phaseAt >= FRUIT_FADE_TICKS) continue
    } else {
      const [moved, there] = step(s, 2)
      if (there) continue
      s = moved
    }
    out.push(s)
  }

  const known = new Set(prev.swimmers.map(s => s.id))
  for (const l of live) if (!known.has(l.id) && !l.isDone) out.push(spawn(p, l, g, tick))

  // Keep capybaras from sitting on each other: nudge apart any two that overlap.
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i]!
      const b = out[j]!
      if (a.phase !== 'swim' || b.phase !== 'swim') continue
      const w = (cellsOf(a)[0] + cellsOf(b)[0]) / 2
      if (Math.abs(a.x - b.x) < w && Math.abs(a.y - b.y) < 1.2) {
        const push = a.x <= b.x ? -0.06 : 0.06
        out[i] = clampTo({ ...a, x: a.x + push }, g)
        out[j] = clampTo({ ...b, x: b.x - push }, g)
      }
    }
  }

  return { tick, seed: p.seed, cols, rows, swimmers: out, steam: steamTick(p, prev.steam, g, tick) }
}

const benchSlotOf = (s: Swimmer, g: Geom): number =>
  s.slot ?? Math.max(0, Math.round((s.x - g.benchX) / (CAPY_COLS + 1)))

const steamTick = (p: { seed: number }, prev: Wisp[], g: Geom, tick: number): Wisp[] => {
  const want = Math.max(2, Math.floor(g.poolW / 11))
  const out: Wisp[] = []
  for (const w of prev) {
    const age = w.age + 1
    if (age >= w.life) continue
    // Rise about half a row a second, and sway.
    out.push({ ...w, age, y: w.y - 0.045, x: w.x + Math.sin((tick + w.drift * 10) / 9) * 0.04 + w.drift * 0.01 })
  }
  if (out.length < want && rand(p) < 0.25) {
    out.push({
      x: 1.5 + rand(p) * Math.max(1, g.poolW - 5),
      y: g.rimTop + 1.2 + rand(p) * Math.max(0.5, g.rows - g.rimTop - 4),
      age: 0,
      life: 45 + Math.floor(rand(p) * 40),
      drift: rand(p) * 2 - 1,
    })
  }
  return out
}

/** A wisp's strength, 0 to 4: it fades in, then out. */
export const wispStrength = (w: Wisp): number => {
  const t = w.age / w.life
  return Math.max(0, Math.min(4, Math.round(4 * Math.min(t * 4, 1, (1 - t) * 2.5))))
}
