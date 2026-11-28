// The orchard theme: a fruit tree whose runners hang as fruit. Pure: no `$`.
//
// Each runner hangs from a slot on a branch. Bigger fruit (more context) weigh more, and a
// branch sags under the weight of its fruit: its tip lowers by up to three rows, eased.
// A new run grows from a bud and a blossom into its fruit; a finished one falls into the
// basket at the foot of the tree and leaves a moment later.

import type { Live, Pool, Swimmer } from '../types'
import { hash, ORCHARD_EMOJI, orchardFruit, ripeStep, sizeStep } from './model'
import { pace, TICK_MS } from './pool'
import { type Line, Grid, type Placed, compose } from './scene'
import { blossomSprite, CELL_H, CELL_W, FRUIT_H, FRUIT_W, fruitSprite, scaleOf, type Size } from './sprites'

const SLOTS = [0.42, 0.68, 0.94]
const MAX_SAG = 3
const GROW_TICKS = 36 // bud, blossom, open, then the fruit swells: about three seconds
const BASKET_TICKS = 50 // about four seconds in the basket

export type Branch = { x0: number; y0: number; dir: -1 | 1; len: number; rise: number }

export type OrchardGeom = {
  cols: number
  rows: number
  ground: number
  trunkX: number
  basketX: number
  basketW: number
  branches: Branch[]
}

export const orchardGeom = (cols: number, rows: number): OrchardGeom => {
  const ground = rows - 1
  const trunkX = Math.max(6, Math.floor(cols * 0.4))
  const basketW = 9
  const basketX = Math.min(cols - basketW - 1, trunkX + 5)
  const levels = rows >= 15 ? 3 : 2
  const top = 3
  const bottom = ground - 4
  const spacing = (bottom - top) / Math.max(1, levels - 0.6)
  const branches: Branch[] = []
  for (let level = 0; level < levels; level++) {
    const y0 = bottom - level * spacing
    const shrink = 1 - level * 0.18
    branches.push({ x0: trunkX, y0, dir: -1, len: (trunkX - 2) * shrink, rise: 1.2 })
    branches.push({ x0: trunkX + 2, y0: y0 - 0.6, dir: 1, len: Math.min(cols - trunkX - 4, trunkX * 1.15) * shrink, rise: 1.2 })
  }
  return { cols, rows, ground, trunkX, basketX, basketW, branches }
}

/** A point along a branch at t (0 at the trunk, 1 at the tip), with its sag. */
export const branchAt = (b: Branch, t: number, sag: number): [number, number] => [
  b.x0 + b.dir * b.len * t,
  b.y0 - b.rise * t + sag * t * t,
]

/** How much a runner's fruit weighs: one, and one more per size step. */
const weightOf = (s: Pick<Live, 'fill' | 'ctxTokens'>): number => 1 + sizeStep(s.fill, s.ctxTokens)

/** The size a fruit draws at now: it grows in over its first ticks. */
export const shownSize = (s: Swimmer, tick: number): Size => {
  const age = tick - s.phaseAt
  const full = sizeStep(s.fill, s.ctxTokens)
  if (s.phase !== 'swim' || age >= GROW_TICKS + 8 * full) return full
  return Math.max(0, Math.min(full, Math.floor((age - 24) / 8))) as Size
}

/** 0 bud, 1 blossom, 2 open blossom, 3 fruit. */
export const growthStage = (s: Swimmer, tick: number): number => {
  if (s.phase !== 'swim') return 3
  const age = tick - s.phaseAt
  return age < 8 ? 0 : age < 16 ? 1 : age < 24 ? 2 : 3
}

const fruitCells = (s: Pick<Live, "fill" | "ctxTokens">, size: Size = sizeStep(s.fill, s.ctxTokens)): [number, number] => {
  const k = scaleOf(size)
  return [(FRUIT_W * k) / CELL_W, (FRUIT_H * k) / CELL_H]
}

/** Where a hanging fruit draws (top-left, cells), with its sway. */
const hangAt = (g: OrchardGeom, s: Swimmer, sag: number[], tick: number): [number, number] => {
  const slot = s.slot ?? 0
  const b = g.branches[Math.floor(slot / SLOTS.length) % g.branches.length]!
  const t = SLOTS[slot % SLOTS.length]!
  const [bx, by] = branchAt(b, t, sag[g.branches.indexOf(b)] ?? 0)
  const size = shownSize(s, tick)
  const [w] = fruitCells(s, size)
  // `ty` holds a hanging fruit's sway phase; a heavy fruit (a full context) sways slowly.
  const sway = Math.sin(s.ty + (hash(s.id) % 50) / 8) * 0.12 * (1 + sizeStep(s.fill, s.ctxTokens) * 0.3)
  // The sprite's stem starts about two design pixels from its top: hang it from the branch.
  return [bx - w / 2 + sway, by + 0.3 - (2 * scaleOf(size)) / CELL_H]
}

const pickSlot = (g: OrchardGeom, out: readonly Swimmer[], l: Live): number => {
  const taken = new Set(out.filter(s => s.phase === 'swim').map(s => s.slot))
  if (l.kind === 'main' && !taken.has(0)) return 0
  const load = g.branches.map((_, i) =>
    out.filter(s => s.phase === 'swim' && Math.floor((s.slot ?? 0) / SLOTS.length) === i).reduce((n, s) => n + weightOf(s), 0))
  let best = -1
  let bestLoad = Number.POSITIVE_INFINITY
  for (let i = 0; i < g.branches.length * SLOTS.length; i++) {
    if (taken.has(i)) continue
    const b = Math.floor(i / SLOTS.length)
    if (load[b]! < bestLoad) { best = i; bestLoad = load[b]! }
  }
  return best >= 0 ? best : hash(l.id) % (g.branches.length * SLOTS.length)
}

/** One orchard tick: new runs bud, branches ease toward their load, finished fruit falls. */
export const advanceOrchard = (prev: Pool, live: readonly Live[], cols: number, rows: number): Pool => {
  const g = orchardGeom(cols, rows)
  const tick = prev.tick + 1
  const byId = new Map(live.map(l => [l.id, l]))
  const sag = g.branches.map((_, i) => prev.sag?.[i] ?? 0)
  const out: Swimmer[] = []
  let basket = prev.swimmers.filter(s => s.phase === 'bench').length

  for (const old of prev.swimmers) {
    const l = byId.get(old.id)
    let s: Swimmer = l ? { ...old, ...l } : { ...old, isDone: true }
    if (s.phase === 'swim') {
      s = { ...s, ty: s.ty + 0.15 * pace(s.fill) }
      ;[s.x, s.y] = hangAt(g, s, sag, tick)
      if (s.isDone) s = { ...s, phase: 'climb', phaseAt: tick, tx: g.basketX + 1 + (basket++ % 4) * 1.8, ty: 0 }
    } else if (s.phase === 'climb') {
      // Falls faster and faster, and drifts over the basket.
      const fall = 0.12 + (tick - s.phaseAt) * 0.03
      const [, h] = fruitCells(s)
      const floor = g.ground - 0.4 - h
      s = { ...s, y: Math.min(floor, s.y + fall), x: s.x + (s.tx - s.x) * 0.2 }
      if (s.y >= floor) s = { ...s, phase: 'bench', phaseAt: tick }
    } else if (s.phase === 'bench') {
      if (tick - s.phaseAt >= BASKET_TICKS) continue
    } else continue
    out.push(s)
  }

  const known = new Set(prev.swimmers.map(s => s.id))
  for (const l of live) {
    if (known.has(l.id) || l.isDone) continue
    const s: Swimmer = {
      ...l, x: 0, y: 0, tx: 0, ty: 0, facing: 1, phase: 'swim',
      // Runners already there when the tree is first drawn need no growing in.
      phaseAt: prev.tick === 0 ? tick - 200 : tick,
      blinkAt: 0,
      slot: pickSlot(g, out, l),
    }
    ;[s.x, s.y] = hangAt(g, s, sag, tick)
    out.push(s)
  }

  // Each branch eases toward the sag its fruit pull it to.
  const next = g.branches.map((_, i) => {
    const load = out
      .filter(s => s.phase === 'swim' && Math.floor((s.slot ?? 0) / SLOTS.length) % g.branches.length === i)
      .reduce((n, s) => n + weightOf(s), 0)
    const want = Math.min(MAX_SAG, load * 0.45)
    return sag[i]! + (want - sag[i]!) * Math.min(1, TICK_MS / 600)
  })
  return { tick, seed: prev.seed, cols, rows, swimmers: out, steam: [], sag: next }
}

// -------------------------------------------------------------- drawing

const SKY = '#18202e'
const STAR = '#55627a'
const MOON = '#f2e6b3'
const LEAF = ['#22432f', '#284c35']
const LEAF_FG = '#36684a'
const BARK = '#6b4a2e'
const BARK_LIGHT = '#8a6440'
const GRASS = '#4a7a3a'
const GROUND = '#252b36'
const STRAW = '#d2a75c'
const STRAW_DARK = '#8f6a33'

/** The orchard as lines: sky, leaves, trunk and sagging branches, fruit, the basket. */
export const orchardLines = (pool: Pool, cols: number, rows: number, pics: boolean, now: number): Line[] => {
  const s = orchardScene(pool, cols, rows, pics, now)
  return compose(s.grid, s.sprites, pics, SKY, pics ? orchardScene(pool, cols, rows, false, now).grid : undefined)
}

const orchardScene = (pool: Pool, cols: number, rows: number, pics: boolean, now: number): { grid: Grid; sprites: Placed[] } => {
  const g = orchardGeom(cols, rows)
  const grid = new Grid(cols, rows, SKY)
  const sag = g.branches.map((_, i) => pool.sag?.[i] ?? 0)

  for (let c = 0; c < cols; c++) if (hash(`o${c}`) % 19 === 0) grid.put(0, c, '·', { fg: STAR })
  grid.put(0, cols - 3, '◖', { fg: MOON })

  // Leaves: a crown over the top branches and a cloud around each branch.
  const crownY = Math.max(1, g.branches[g.branches.length - 1]!.y0 - 2.5)
  const inLeaves = (x: number, y: number): boolean => {
    const n = (hash(`${x}:${y}`) % 100) / 100
    if (((x - g.trunkX - 1) / (cols * 0.26)) ** 2 + ((y - crownY) / 2.6) ** 2 <= 1 + n * 0.25) return true
    return g.branches.some((b, i) => {
      for (let t = 0.15; t <= 1.02; t += 0.12) {
        const [bx, by] = branchAt(b, t, sag[i]!)
        if (((x - bx) / 2.6) ** 2 + ((y - by + 0.9) / 1.3) ** 2 <= 0.8 + n * 0.3) return true
      }
      return false
    })
  }
  for (let r = 1; r < g.ground; r++) {
    for (let c = 0; c < cols; c++) {
      if (!inLeaves(c + 0.5, r + 0.5)) continue
      // Two close greens in broad patches, and a few lighter leaves.
      const patch = hash(`P${Math.floor(c / 4)}:${Math.floor(r / 2)}`) % 2
      const v = hash(`L${c}:${r}`) % 11
      grid.put(r, c, v === 0 ? '░' : ' ', { fg: LEAF_FG, bg: LEAF[patch] })
    }
  }

  // The trunk, from the ground up into the crown.
  for (let r = Math.floor(crownY); r <= g.ground; r++) {
    grid.put(r, g.trunkX, '▐', { fg: BARK_LIGHT })
    grid.put(r, g.trunkX + 1, '█', { fg: BARK })
  }
  // Branches: a band of half cells along the curve, joined from column to column.
  g.branches.forEach((b, i) => {
    const steps = Math.ceil(b.len)
    const halves = new Map<number, Set<number>>()
    let prev: number | null = null
    for (let k = 1; k <= steps; k++) {
      const [x, y] = branchAt(b, k / steps, sag[i]!)
      const h = Math.floor(y * 2)
      const lo = prev === null ? h : Math.min(h, prev)
      const hi = prev === null ? h : Math.max(h, prev)
      const col = Math.round(x)
      const set = halves.get(col) ?? new Set<number>()
      for (let v = lo; v <= hi; v++) set.add(v)
      halves.set(col, set)
      prev = h
    }
    for (const [col, set] of halves) {
      for (const r of new Set([...set].map(v => Math.floor(v / 2)))) {
        const top = set.has(r * 2)
        const bottom = set.has(r * 2 + 1)
        grid.put(r, col, top && bottom ? '█' : top ? '▀' : '▄', { fg: BARK })
      }
    }
  })

  // The ground, and the basket at the foot of the tree.
  for (let c = 0; c < cols; c++) grid.put(g.ground, c, '▀', { fg: GRASS, bg: GROUND })
  grid.put(g.ground, g.trunkX, '█', { fg: BARK })
  grid.put(g.ground, g.trunkX + 1, '█', { fg: BARK })
  const bx = g.basketX
  grid.put(g.ground - 1, bx, '▗', { fg: STRAW })
  grid.put(g.ground - 1, bx + g.basketW - 1, '▖', { fg: STRAW })
  for (let c = bx + 1; c < bx + g.basketW - 1; c++) grid.put(g.ground - 1, c, '▄', { fg: STRAW })
  for (let c = bx; c < bx + g.basketW; c++) {
    const edge = c === bx ? '▐' : c === bx + g.basketW - 1 ? '▌' : '▒'
    grid.put(g.ground, c, edge, { fg: STRAW, bg: edge === '▒' ? STRAW_DARK : GROUND })
  }

  const sprites: Placed[] = []
  // Hanging fruit first, then what falls and lies in the basket, so they draw on top.
  // Hanging fruit, then falling and basket fruit, and the main agent's fruit last.
  const order = [...pool.swimmers].sort((a, b) =>
    Number(a.kind === 'main') - Number(b.kind === 'main') || Number(a.phase !== 'swim') - Number(b.phase !== 'swim'))
  for (const s of order) {
    const kind = orchardFruit(s.kind, s.model, s.name, s.fruit)
    const stage = growthStage(s, pool.tick)
    const size = shownSize(s, pool.tick)
    const ripe = ripeStep(now - s.start)
    const x = Math.round(s.x * CELL_W)
    const y = Math.round(s.y * CELL_H)
    if (pics) {
      if (stage < 3) sprites.push({ img: blossomSprite(stage as 0 | 1 | 2), key: `b${stage}`, x, y, alt: '✿' })
      else sprites.push({ img: fruitSprite(kind, false, size, ripe), key: `o${kind}${size}${ripe}`, x, y, alt: ORCHARD_EMOJI[kind] ?? '●' })
    } else {
      const r = Math.round(s.y)
      const c = Math.round(s.x)
      if (stage < 3) grid.put(r, c, '✿', { fg: '#f7c6d6' })
      else grid.text(r, c, ORCHARD_EMOJI[kind] ?? '●')
    }
  }
  return { grid, sprites }
}
