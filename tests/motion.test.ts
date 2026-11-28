import { expect, test } from 'claude-code/testing'

import { demoLive } from '../hooks/demo'
import { itemsWidth } from '../hooks/layout'
import { advanceOrchard, orchardLines } from '../hooks/orchard'
import { Grid, onsenLines } from '../hooks/scene'
import { advance, emptyPool, speedOf, TOP_SPEED } from '../hooks/pool'
import type { Live } from '../types'

const runner = (id: string, fill: number | null, kind: Live['kind'] = 'agent'): Live => ({
  id, kind, name: id, model: 'claude-sonnet-9-2', fill, ctxTokens: null, start: 0, isDone: false,
})

test('a runner moves slower as its context fills, never past the top speed', () => {
  const fresh = speedOf(runner('a', 0.05))
  const half = speedOf(runner('b', 0.5))
  const full = speedOf(runner('c', 0.98))
  expect(fresh > half).toBe(true)
  expect(half > full).toBe(true)
  expect(fresh <= TOP_SPEED).toBe(true)
  // A seat with no known window is at the middle.
  expect(speedOf(runner('d', null))).toBe(half)
})

test('a finished capybara leaves the water for the bench', () => {
  let pool = emptyPool(3)
  const live = [runner('main', 0.2, 'main'), runner('sub', 0.3)]
  for (let i = 0; i < 20; i++) pool = advance(pool, live, 72, 14)
  const done = live.map(l => (l.id === 'sub' ? { ...l, isDone: true } : l))
  for (let i = 0; i < 120; i++) pool = advance(pool, done, 72, 14)
  expect(pool.swimmers.find(s => s.id === 'sub')?.phase).toBe('bench')
})

test('heavier fruit pull their branch lower', () => {
  const grow = (fill: number) => {
    let pool = emptyPool(3)
    for (let i = 0; i < 60; i++) pool = advanceOrchard(pool, [runner('main', 0.2, 'main'), runner('x', fill)], 72, 14)
    return Math.max(...(pool.sag ?? [0]))
  }
  expect(grow(0.9) > grow(0.05)).toBe(true)
})

test('every scene row is exactly as wide as the scene, in both themes, with and without pictures', () => {
  const now = 50 * 60_000
  const live = demoLive(now)
  for (const [step, lines] of [[advance, onsenLines], [advanceOrchard, orchardLines]] as const) {
    for (const cols of [40, 72]) {
      let pool = emptyPool(5)
      for (let i = 0; i < 150; i++) pool = step(pool, i > 100 ? live.map(l => (l.id === 'd-explore' ? { ...l, isDone: true } : l)) : live, cols, 14)
      for (const pics of [false, true]) {
        const widths = new Set(lines(pool, cols, 14, pics, now).map(itemsWidth))
        expect([...widths]).toEqual([cols])
      }
    }
  }
})

test('text drawn over half of an emoji keeps the row its full width', () => {
  const at = (l: Live, x: number, y: number) => ({ ...l, x, y, tx: x, ty: y, facing: 1 as const, phase: 'swim' as const, phaseAt: 0, blinkAt: 999 })
  // The main capybara's yuzu (an emoji) sits at columns 11-12; a towel drawn later covers column 11.
  const pool = { ...emptyPool(1), swimmers: [at(runner('main', 0.2, 'main'), 10, 4), at(runner('sub', 0.2), 8, 4.1)] }
  const widths = new Set(onsenLines(pool, 40, 14, false, 0).map(itemsWidth))
  expect([...widths]).toEqual([40])
})

test('two wide runners one column apart keep every row its width, in both themes', () => {
  const at = (l: Live, x: number, y: number, phase: 'swim' | 'bench') =>
    ({ ...l, x, y, tx: x, ty: y, facing: 1 as const, phase, phaseAt: -500, blinkAt: 999, slot: 0 })
  const seat = (id: string, fruit: 'cherry' | 'grapes'): Live => ({ ...runner(id, 0.2, 'seat'), fruit })
  const cols = 40
  const onsen = { ...emptyPool(1), swimmers: [at(seat('s1', 'cherry'), 10, 6, 'swim'), at(seat('s2', 'grapes'), 11, 6, 'swim'), at(runner('main', 0.2, 'main'), 9, 5.6, 'swim')] }
  const orchard = { ...emptyPool(1), swimmers: [at(seat('s1', 'cherry'), 20, 11, 'bench'), at(seat('s2', 'grapes'), 21, 11, 'bench'), at(runner('main', 0.2, 'main'), 19, 11, 'bench')] }
  for (const pics of [false, true]) {
    expect([...new Set(onsenLines(onsen, cols, 14, pics, 0).map(itemsWidth))]).toEqual([cols])
    expect([...new Set(orchardLines(orchard, cols, 14, pics, 0).map(itemsWidth))]).toEqual([cols])
  }
})

test('a cell written over either half of an emoji removes the whole emoji', () => {
  const g = new Grid(10, 1)
  g.text(0, 2, '🍒')
  g.put(0, 3, 'x')
  expect(g.cells[0]!.map(c => c.ch).join('|')).toBe(' | | |x| | | | | | ')
  g.text(0, 6, '🍇')
  g.text(0, 5, '🍒')
  expect(g.cells[0]!.map(c => c.ch).join('|')).toBe(' | | |x| |🍒|| | | ')
})
