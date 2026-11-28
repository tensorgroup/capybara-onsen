// The onsen as rows of text and pictures. Pure: no `$`, so the screenshot script draws
// exactly what the pane draws.
//
// The pool is a grid of text cells (wood, water, rocks, sky). Where the terminal draws
// pictures, each sprite is laid over the cells it covers: every row's run of covered
// cells becomes one picture, its pixels painted from the cells' own colors and then the
// sprites, at any pixel offset, so a capybara glides between cells. Each picture is
// cached by what it holds.

import type { Pool, Swimmer } from '../types'
import { FAMILY_COLOR, FRUIT_EMOJI, familyOf, fruitFor, hash, ripeStep, sizeStep, widthOf } from './model'
import { type Geom, geom, wispStrength } from './pool'
import {
  CELL_H, CELL_W, type Hat, type Img, blank, blend, capySprite, fruitSprite, rgb, stamp, steamSprite, toBase64, WATER,
} from './sprites'

/** A run of text in one style. */
export type Seg = { t: string; fg?: string; bg?: string; bold?: boolean; dim?: boolean }
/** A picture one row tall and `cols` columns wide. */
export type Pic = { key: string; cols: number; img: Img; b64: string; alt: string }
export type Item = Seg | Pic
/** One terminal row. */
export type Line = Item[]

export const isPic = (x: Item): x is Pic => 'img' in x

type Cell = { ch: string; fg?: string; bg?: string; bold?: boolean; dim?: boolean }

export class Grid {
  readonly cells: Cell[][]
  readonly cols: number
  readonly rows: number
  constructor(cols: number, rows: number, bg?: string) {
    this.cols = cols
    this.rows = rows
    this.cells = Array.from({ length: rows }, () => Array.from({ length: cols }, () => ({ ch: ' ', bg })))
  }

  put(row: number, col: number, ch: string, style: Omit<Cell, 'ch'> = {}): void {
    if (row < 0 || row >= this.rows || col < 0 || col >= this.cols) return
    const line = this.cells[row]!
    const cell = line[col]!
    // A cell written over either half of a wide item (an emoji) removes the whole item:
    // its other half becomes a space, so the row keeps its exact width.
    if (ch !== '' && cell.ch === '' && col > 0 && widthOf(line[col - 1]!.ch) === 2) line[col - 1] = { ...line[col - 1]!, ch: ' ' }
    if (widthOf(cell.ch) === 2 && line[col + 1]?.ch === '') line[col + 1] = { ...line[col + 1]!, ch: ' ' }
    this.cells[row]![col] = { ch, fg: style.fg ?? cell.fg, bg: style.bg ?? cell.bg, bold: style.bold, dim: style.dim }
  }

  /** Text from (row, col); an emoji takes two cells, the second left empty (''). */
  text(row: number, col: number, t: string, style: Omit<Cell, 'ch'> = {}): void {
    let c = col
    for (const ch of t) {
      const w = widthOf(ch)
      if (w === 0) continue
      if (w === 2 && c + 1 >= this.cols) break
      this.put(row, c, ch, style)
      if (w === 2) this.put(row, c + 1, '', style)
      c += w
    }
  }
}

/** A sprite at a pixel position of the grid (CELL_W x CELL_H pixels a cell). */
export type Placed = { img: Img; key: string; x: number; y: number; alt: string }

// ------------------------------------------------------------ the compositor

const slices = new Map<string, Pic>()
const remember = (key: string, make: () => Pic): Pic => {
  let v = slices.get(key)
  if (v === undefined) {
    v = make()
    if (slices.size > 1500) slices.clear()
    slices.set(key, v)
  }
  return v
}

/** The opaque box of a sprite, in its own pixels; cached by key. */
const boxes = new Map<string, [number, number, number, number]>()
const opaqueBox = (p: Placed): [number, number, number, number] => {
  let b = boxes.get(p.key)
  if (!b) {
    let x0 = p.img.w
    let y0 = p.img.h
    let x1 = -1
    let y1 = -1
    for (let y = 0; y < p.img.h; y++) {
      for (let x = 0; x < p.img.w; x++) {
        if (p.img.px[(y * p.img.w + x) * 4 + 3]! > 8) {
          x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
        }
      }
    }
    b = [x0, y0, x1, y1]
    if (boxes.size > 2000) boxes.clear()
    boxes.set(p.key, b)
  }
  return b
}

/** The block glyphs a picture can stand in for, by the part of the cell `fg` fills. */
const BLOCK: Record<string, (x: number, y: number) => boolean> = {
  '█': () => true,
  '▀': (_, y) => y < CELL_H / 2,
  '▄': (_, y) => y >= CELL_H / 2,
  '▌': x => x < CELL_W / 2,
  '▐': x => x >= CELL_W / 2,
  '▖': (x, y) => x < CELL_W / 2 && y >= CELL_H / 2,
  '▗': (x, y) => x >= CELL_W / 2 && y >= CELL_H / 2,
  '▘': (x, y) => x < CELL_W / 2 && y < CELL_H / 2,
  '▝': (x, y) => x >= CELL_W / 2 && y < CELL_H / 2,
}

const paintCell = (im: Img, at: number, cell: Cell, fallbackBg: string): void => {
  const bg = rgb(cell.bg ?? fallbackBg)
  const fg = rgb(cell.fg ?? cell.bg ?? fallbackBg)
  const test = BLOCK[cell.ch]
  for (let y = 0; y < CELL_H; y++) {
    for (let x = 0; x < CELL_W; x++) blend(im, at + x, y, test?.(x, y) ? fg : bg)
  }
}

const cellSig = (c: Cell): string => `${c.ch in BLOCK ? c.ch : ' '}${c.fg ?? ''}${c.bg ?? ''}`

/**
 * The grid as lines. With `pics`, each row's cells under a sprite become one picture;
 * without, the sprites are left out (draw their text stand-ins into the grid instead).
 */
export const compose = (grid: Grid, sprites: readonly Placed[], pics: boolean, fallbackBg = '#000000', altGrid?: Grid): Line[] => {
  const covered: boolean[][] = grid.cells.map(r => r.map(() => false))
  const shown = pics ? sprites : []
  for (const p of shown) {
    const [bx0, by0, bx1, by1] = opaqueBox(p)
    if (bx1 < 0) continue
    const c0 = Math.max(0, Math.floor((p.x + bx0) / CELL_W))
    const c1 = Math.min(grid.cols - 1, Math.floor((p.x + bx1) / CELL_W))
    const r0 = Math.max(0, Math.floor((p.y + by0) / CELL_H))
    const r1 = Math.min(grid.rows - 1, Math.floor((p.y + by1) / CELL_H))
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) covered[r]![c] = true
  }
  return grid.cells.map((row, r) => {
    const line: Line = []
    let c = 0
    while (c < grid.cols) {
      if (covered[r]![c]) {
        let end = c
        while (end + 1 < grid.cols && covered[r]![end + 1]) end++
        line.push(slice(grid, shown, r, c, end, fallbackBg, altText(altGrid, r, c, end)))
        c = end + 1
        continue
      }
      const cell = row[c]!
      // An emoji takes this cell and the next (''). A half that lost its other half (to a
      // picture, or to text drawn over it) shows as a blank, so the row keeps its width.
      const isWide = widthOf(cell.ch) === 2
      const isWhole = isWide && !covered[r]![c + 1] && row[c + 1]?.ch === ''
      if (isWhole) {
        pushSeg(line, { t: cell.ch, fg: cell.fg, bg: cell.bg, bold: cell.bold, dim: cell.dim })
        c += 2
        continue
      }
      const t = cell.ch === '' || isWide ? ' ' : cell.ch
      pushSeg(line, { t, fg: cell.fg, bg: cell.bg, bold: cell.bold, dim: cell.dim })
      c++
    }
    return line
  })
}

/** What cells c0..c1 of row r read as text, exactly c1 - c0 + 1 columns. */
const altText = (g: Grid | undefined, r: number, c0: number, c1: number): string => {
  if (!g) return ' '.repeat(c1 - c0 + 1)
  let out = ''
  for (let c = c0; c <= c1; c++) {
    const ch = g.cells[r]?.[c]?.ch ?? ' '
    if (ch === '') { if (c === c0) out += ' '; continue }
    if (widthOf(ch) === 2 && c === c1) { out += ' '; continue }
    out += ch
  }
  return out
}

const slice = (grid: Grid, sprites: readonly Placed[], r: number, c0: number, c1: number, fallbackBg: string, alt: string): Pic => {
  const x0 = c0 * CELL_W
  const y0 = r * CELL_H
  const w = (c1 - c0 + 1) * CELL_W
  const inside = sprites.filter(p => p.x < x0 + w && p.x + p.img.w > x0 && p.y < y0 + CELL_H && p.y + p.img.h > y0)
  const cells = grid.cells[r]!.slice(c0, c1 + 1)
  const key = `${cells.map(cellSig).join('|')}#${inside.map(p => `${p.key}@${p.x - x0},${p.y - y0}`).join(';')}#${alt}`
  return remember(key, () => {
    const im = blank(w, CELL_H)
    cells.forEach((cell, k) => paintCell(im, k * CELL_W, cell, fallbackBg))
    for (const p of inside) stamp(im, p.img, p.x - x0, p.y - y0)
    return { key: `p${hash(key).toString(36)}`, cols: c1 - c0 + 1, img: im, b64: toBase64(im.px), alt }
  })
}

export const pushSeg = (line: Line, s: Seg): void => {
  const last = line[line.length - 1]
  if (last && !isPic(last) && last.fg === s.fg && last.bg === s.bg && last.bold === s.bold && last.dim === s.dim) {
    last.t += s.t
  } else line.push({ ...s })
}

// -------------------------------------------------------------- the onsen

const SKY = '#18202e'
const STAR = '#55627a'
const MOON = '#f2e6b3'
const WOOD = ['#9a6a40', '#87592f']
const WATER_TOP = '#3699a6'
const WATER_DEEP = WATER
const RIPPLE_FG = '#7cc7cf'
const ROCK = ['#7b8290', '#5e6572']
const GROUND = '#252b36'
const STEAM_FG = ['#3f6f78', '#7da4ad', '#b4ccd2', '#dbe7ea']

/** The look of a swimmer: which hat, which color, which way, blinking or not. */
const hatOf = (s: Swimmer): Hat => (s.kind === 'main' ? 'yuzu' : s.kind === 'review' ? 'glasses' : 'towel')

/** A capybara in text: two rows of four columns. */
export const capyText = (s: Pick<Swimmer, 'kind' | 'model' | 'facing'>): [string, string] => {
  const top = s.kind === 'main' ? ' 🍋 ' : s.kind === 'review' ? '    ' : ' ▂▂ '
  const body = s.kind === 'review' ? (s.facing === 1 ? '▟█⌐▙' : '▟▙⌐█') : s.facing === 1 ? '▟██▙' : '▟██▙'
  return [top, body]
}

/** A seat's or a family's hat color. */
export const towelColor = (model: string): string => FAMILY_COLOR[familyOf(model)]

const isFruit = (s: Swimmer): boolean => s.kind === 'seat'

/**
 * The onsen as lines, `cols` by `rows`: sky and steam, the wooden rim, the water with
 * its swimmers, rocks, and the bench where a finished capybara dries off.
 */
export const onsenLines = (pool: Pool, cols: number, rows: number, pics: boolean, now: number): Line[] => {
  const s = onsenScene(pool, cols, rows, pics, now)
  return compose(s.grid, s.sprites, pics, SKY, pics ? onsenScene(pool, cols, rows, false, now).grid : undefined)
}

const onsenScene = (pool: Pool, cols: number, rows: number, pics: boolean, now: number): { grid: Grid; sprites: Placed[] } => {
  const g = geom(cols, rows)
  const grid = new Grid(cols, rows, SKY)
  drawBackdrop(grid, g, pool.tick)
  const sprites: Placed[] = []

  // Water first, then the bench, so a capybara climbing out draws over the rim.
  // Back to front by row, and the main agent last, so it is never hidden.
  const order = [...pool.swimmers].sort((a, b) => Number(a.kind === 'main') - Number(b.kind === 'main') || a.y - b.y)
  for (const s of order) {
    const isSoaking = s.phase === 'swim' || s.phase === 'climb'
    const moving = s.phase !== 'bench'
    const stroke = (moving ? Math.floor((pool.tick + hash(s.id)) / 4) % 2 : 0) as 0 | 1
    const x = Math.round(s.x * CELL_W)
    const y = Math.round((s.y + (isFruit(s) ? Math.sin((pool.tick + hash(s.id)) / 6) * 0.08 : 0)) * CELL_H)
    const size = sizeStep(s.fill, s.ctxTokens)
    const ripe = ripeStep(now - s.start)
    if (isFruit(s)) {
      const fruit = fruitFor(s.name, s.fruit)
      if (pics) sprites.push({ img: fruitSprite(fruit, true, size, ripe), key: `f${fruit}${size}${ripe}`, x, y, alt: FRUIT_EMOJI[fruit] })
      else grid.text(Math.round(s.y), Math.round(s.x), FRUIT_EMOJI[fruit])
      continue
    }
    const look = {
      hat: hatOf(s),
      hatColor: s.color ?? towelColor(s.model),
      facing: s.facing,
      isBlinking: s.phase === 'swim' && pool.tick >= s.blinkAt && pool.tick < s.blinkAt + 2,
      stroke,
      isSoaking,
      size,
      ripe,
    }
    if (pics) {
      const key = `c${look.hat}${look.hatColor}${look.facing}${look.isBlinking ? 1 : 0}${look.stroke}${isSoaking ? 1 : 0}${size}${ripe}`
      sprites.push({ img: capySprite(look), key, x, y, alt: look.hat === 'yuzu' ? '🍋' : 'capy' })
    } else {
      const [top, body] = capyText(s)
      const r = Math.round(s.y)
      const c = Math.round(s.x)
      grid.text(r, c, top, { fg: look.hatColor })
      grid.text(r + 1, c, body, { fg: '#b07a45' })
    }
  }

  for (const w of pool.steam) {
    const strength = wispStrength(w)
    if (strength <= 0) continue
    const curl = Math.abs(Math.round(w.drift * 3)) % 4
    if (pics) {
      sprites.push({ img: steamSprite(strength, curl), key: `s${strength}${curl}`, x: Math.round(w.x * CELL_W), y: Math.round(w.y * CELL_H), alt: '~' })
    } else {
      const r = Math.round(w.y)
      const c = Math.round(w.x)
      const cell = grid.cells[r]?.[c]
      if (cell && cell.ch === ' ' || cell?.ch === '~') grid.put(r, c, strength > 2 ? '∿' : '~', { fg: STEAM_FG[strength - 1] })
    }
  }
  return { grid, sprites }
}

const drawBackdrop = (grid: Grid, g: Geom, tick: number): void => {
  const { cols, rows, rimTop, poolW } = g
  // Sky: a few dim stars and the moon.
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rimTop; r++) if (hash(`${c}:${r}`) % 23 === 0) grid.put(r, c, '·', { fg: STAR })
  }
  grid.put(0, cols - 3, '◖', { fg: MOON })
  // The rim: a plank edge on top, wood down each side, a plank edge at the bottom.
  const wood = (c: number) => WOOD[Math.floor(c / 5) % 2]!
  grid.put(rimTop, 0, '▗', { fg: WOOD[0] })
  grid.put(rimTop, poolW - 1, '▖', { fg: WOOD[0] })
  for (let c = 1; c < poolW - 1; c++) grid.put(rimTop, c, '▄', { fg: wood(c), bg: SKY })
  for (let r = rimTop + 1; r < rows - 1; r++) {
    const deep = (r - rimTop) / Math.max(1, rows - rimTop - 2)
    const bg = deep > 0.55 ? WATER_DEEP : WATER_TOP
    grid.put(r, 0, '█', { fg: WOOD[1] })
    grid.put(r, poolW - 1, '█', { fg: WOOD[1] })
    for (let c = 1; c < poolW - 1; c++) {
      // Ripples drift slowly left to right.
      const ripple = hash(`${Math.floor(c - tick / 40)}:${r}`) % 17 === 0
      grid.put(r, c, ripple ? '~' : ' ', { fg: RIPPLE_FG, bg })
    }
  }
  grid.put(rows - 1, 0, '▝', { fg: WOOD[1], bg: GROUND })
  grid.put(rows - 1, poolW - 1, '▘', { fg: WOOD[1], bg: GROUND })
  for (let c = 1; c < poolW - 1; c++) grid.put(rows - 1, c, '▀', { fg: wood(c), bg: GROUND })
  // Rocks at the corners of the rim.
  grid.put(rimTop - 1, 1, '▗', { fg: ROCK[0] })
  grid.put(rimTop - 1, 2, '▆', { fg: ROCK[0] })
  grid.put(rimTop - 1, 3, '▄', { fg: ROCK[1] })
  grid.put(rimTop - 1, poolW - 3, '▄', { fg: ROCK[1] })
  grid.put(rimTop - 1, poolW - 2, '▅', { fg: ROCK[0] })
  // The bench: a plank on two legs, on the ground.
  const b0 = g.benchX
  const b1 = cols - 1
  if (b1 - b0 >= 3) {
    for (let c = b0; c <= b1; c++) grid.put(g.plankRow, c, '▄', { fg: WOOD[0] })
    for (let r = g.plankRow + 1; r < rows; r++) {
      grid.put(r, b0 + 1, '▐', { fg: WOOD[1] })
      grid.put(r, b1 - 1, '▌', { fg: WOOD[1] })
    }
  }
  for (let c = poolW; c < cols; c++) {
    grid.put(rows - 1, c, c === b0 + 1 ? '▐' : c === b1 - 1 ? '▌' : ' ', { fg: WOOD[1], bg: GROUND })
  }
}
