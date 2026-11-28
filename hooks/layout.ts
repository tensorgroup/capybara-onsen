// The whole pane as lines: header, the scene with its key, the LIVE list, the charts and
// the history. Pure: no `$`. The pane maps these lines to elements; the screenshot script
// paints the same lines to a PNG.

import type { History, Kind, Pool, Run, SeatConfig, Swimmer, Theme } from '../types'
import { contextChart, timeline } from './charts'
import {
  ageText, clip, colorFor, durText, FAMILIES, FAMILY_COLOR, familyName, familyOf, FRUIT_EMOJI, fruitFor, hasVersion, headOf,
  limitName, modelLabel, ORCHARD_EMOJI, orchardFruit, padEnd, padStart, pctColor, pctText, ripeStep, tokText, usdText,
  versionOf, widthOf,
} from './model'
import { orchardLines } from './orchard'
import { onsenLines, type Item, type Line, type Pic, pushSeg, type Seg } from './scene'
import { blank, capyIcon, fruitSprite, type Img, type Ripe, stamp, toBase64 } from './sprites'

export type { Theme } from '../types'
export const THEMES: Theme[] = ['onsen', 'orchard']

export type PaneInput = {
  pool: Pool
  history: History
  seats: readonly SeatConfig[]
  theme: Theme
  now: number
  cols: number
  bodyRows: number
  /** Whether the surface draws pictures (the terminal's Image). */
  pics: boolean
  isDemo: boolean
}

const WHITE = '#f4f1ea'
const GOLD = '#f5d33d'
const DIM = '#8d93a3'
const KEY_W = 26

// ------------------------------------------------------------------ icons

const icons = new Map<string, Pic>()
const picOf = (img: Img, key: string, alt: string): Pic => {
  let p = icons.get(key)
  if (!p) {
    const box = blank(16, 16)
    stamp(box, img, Math.floor((16 - img.w) / 2), 16 - img.h)
    p = { key: `i${icons.size}`, cols: 2, img: box, b64: toBase64(box.px), alt }
    if (icons.size > 300) icons.clear()
    icons.set(key, p)
  }
  return p
}

type Who = { kind: Kind; model: string; name: string; fruit?: SeatConfig['fruit']; color?: string }

/** A runner's two-column icon: a picture where the surface draws them, else a glyph. */
const iconOf = (w: Who, theme: Theme, pics: boolean, ripe: Ripe = 3): Item[] => {
  const color = colorFor(w.kind, w.model, w.fruit, w.color)
  if (theme === 'orchard' || w.kind === 'seat') {
    const kind = theme === 'orchard' ? orchardFruit(w.kind, w.model, w.name, w.fruit) : fruitFor(w.name, w.fruit)
    const emoji = ORCHARD_EMOJI[kind] ?? FRUIT_EMOJI.yuzu
    return pics ? [picOf(fruitSprite(kind, false, 1, ripe), `f${kind}${ripe}`, emoji)] : [{ t: emoji }]
  }
  if (pics) {
    const { hat, hasGlasses, hatColor } = headOf(w.kind, w.model)
    const c = hat === 'towel' ? w.color ?? hatColor : hatColor
    return [picOf(capyIcon(hat, c, ripe, hasGlasses), `c${hat}${c}${ripe}${hasGlasses ? 1 : 0}`, hat === 'yuzu' ? '🍋' : '  ')]
  }
  if (w.kind === 'main') return [{ t: '🍋' }]
  if (w.kind === 'review') return [{ t: '◎ ', fg: color }]
  return [{ t: '▬ ', fg: color }]
}

// ------------------------------------------------------------------ parts

const seg = (t: string, style: Omit<Seg, 't'> = {}): Seg => ({ t, ...style })

const title = (t: string, right: string, cols: number): Line => {
  const room = Math.max(0, cols - widthOf(t) - widthOf(right) - 3)
  return [seg(t, { fg: WHITE, bold: true }), seg(` ${'─'.repeat(room)} `, { fg: DIM }), seg(right, { fg: DIM })]
}

/** Lays chunks of items out on lines of at most `cols` columns. */
const flow = (chunks: Item[][], cols: number, lead: Item[] = []): Line[] => {
  const lines: Line[] = []
  let line: Line = [...lead]
  let w = itemsWidth(line)
  for (const c of chunks) {
    const cw = itemsWidth(c)
    if (w + cw > cols && line.length > lead.length) {
      lines.push(line)
      line = [seg(' '.repeat(itemsWidth(lead)))]
      w = itemsWidth(line)
    }
    line.push(...c)
    w += cw
  }
  if (line.length > 0) lines.push(line)
  return lines
}

export const itemsWidth = (items: readonly Item[]): number =>
  items.reduce((n, x) => n + ('img' in x ? x.cols : widthOf(x.t)), 0)

/** A line padded with spaces to `cols` columns. */
const padLine = (line: Line, cols: number): Line => {
  const w = itemsWidth(line)
  return w >= cols ? line : [...line, seg(' '.repeat(cols - w))]
}

const bar = (fill: number | null, color: string): Seg[] => {
  if (fill === null) return [seg('░░░░░░░░░░', { fg: DIM })]
  const n = Math.max(0, Math.min(10, Math.round(fill * 10)))
  return [seg('█'.repeat(n), { fg: color }), seg('░'.repeat(10 - n), { fg: DIM })]
}

// ------------------------------------------------------------------- key

/** Each family's label: the newest version seen this session, else the family's name. */
const familyLabels = (models: readonly string[]): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const f of FAMILIES) {
    const seen = models.filter(m => familyOf(m) === f && hasVersion(m)).sort((a, b) => versionOf(b) - versionOf(a))
    out[f] = seen[0] ? modelLabel(seen[0]) : familyName(f)
  }
  return out
}

type KeyGroup = { head: string; items: Array<{ who: Who; text: string }> }

const keyGroups = (d: PaneInput): KeyGroup[] => {
  const runs = d.history.runs
  const swimmers = d.pool.swimmers
  const mainModel = d.history.stats.mainModel || swimmers.find(s => s.kind === 'main')?.model || ''
  const labels = familyLabels([mainModel, ...runs.filter(r => r.kind === 'agent').map(r => r.model), ...swimmers.filter(s => s.kind === 'agent').map(s => s.model)])
  const named = (kind: 'seat' | 'review'): Who[] => {
    const all = new Map<string, Who>()
    for (const s of d.seats) if (s.kind === kind) all.set(s.name, { kind, model: s.model, name: s.name, fruit: s.fruit, color: s.color })
    for (const r of [...runs, ...swimmers]) if (r.kind === kind && !all.has(r.name)) all.set(r.name, { kind, model: r.model, name: r.name, fruit: r.fruit })
    return [...all.values()].sort((a, b) => a.name.localeCompare(b.name))
  }
  const main: Who = { kind: 'main', model: mainModel, name: 'main' }
  const groups: KeyGroup[] = [{
    head: d.theme === 'orchard' ? 'IN THIS SESSION' : 'IN-SESSION',
    items: [
      { who: main, text: `main${mainModel ? ` · ${modelLabel(mainModel)}` : ''}` },
      ...FAMILIES.map(f => ({ who: { kind: 'agent' as const, model: f, name: f }, text: labels[f]! })),
    ],
  }]
  const seats = named('seat')
  if (seats.length > 0) groups.push({ head: 'OTHER SEATS', items: seats.map(w => ({ who: w, text: w.name })) })
  const reviews = named('review')
  if (reviews.length > 0) groups.push({ head: 'REVIEW SEATS', items: reviews.map(w => ({ who: w, text: w.name })) })
  return groups
}

const keyColumn = (d: PaneInput): Line[] => {
  const lines: Line[] = []
  for (const g of keyGroups(d)) {
    if (lines.length > 0) lines.push([])
    lines.push([seg(g.head, { fg: WHITE, bold: true })])
    for (const it of g.items) lines.push([...iconOf(it.who, d.theme, d.pics), seg(` ${clip(it.text, KEY_W - 3)}`, { fg: '#c9c4b8' })])
  }
  return lines
}

const keyShort = (d: PaneInput): Line[] =>
  keyGroups(d).flatMap(g => flow(
    g.items.map(it => [...iconOf(it.who, d.theme, d.pics), seg(` ${it.text}   `, { fg: '#c9c4b8' })]),
    d.cols,
    [seg(padEnd(g.head.includes('SESSION') ? 'SESSION' : g.head.split(' ')[0]!, 8), { fg: WHITE, bold: true })],
  ))

// ------------------------------------------------------------------ pane

const runLabel = (r: { model: string }): string => modelLabel(r.model)

const liveOrder = (swimmers: readonly Swimmer[]): Swimmer[] =>
  swimmers.filter(s => s.phase === 'swim' && !s.isDone).sort((a, b) => Number(b.kind === 'main') - Number(a.kind === 'main') || a.start - b.start)

/** Rows the scene takes: about a fifth of its width, 10 to 16, less in a short pane. */
export const sceneRowsFor = (sceneCols: number, bodyRows: number): number =>
  Math.max(10, Math.min(16, Math.round(sceneCols / 5), bodyRows - 26))

/** Columns the scene takes: the key sits beside it in a wide pane. */
export const sceneColsFor = (cols: number): number => (cols >= 34 + KEY_W + 2 ? cols - KEY_W - 2 : cols)

/** The pane, top to bottom. */
export const paneLines = (d: PaneInput): Line[] => {
  const { cols, now, history: hist, pool } = d
  const st = hist.stats
  const out: Line[] = []
  const live = liveOrder(pool.swimmers)
  const working = live.filter(s => s.kind !== 'main').length

  // ---- header
  const chunk = (label: string, value: string, color: string): Item[] => [seg(`${label} `, { fg: WHITE, bold: true }), seg(`${value}   `, { fg: color })]
  out.push(...flow([
    chunk('SESSION', st.startedAt ? durText(now - st.startedAt) : '–', GOLD),
    ...(st.usd === null ? [] : [chunk('COST', `≈${usdText(st.usd)}`, GOLD)]),
    chunk('AGENTS', String(hist.runs.length), GOLD),
    chunk('WORKING', String(working), '#ff9fc2'),
    ...st.limits.map(l => chunk(limitName(l.kind), `${Math.round(l.pct)}%`, pctColor(l.pct))),
    ...(st.bw ? [[seg(`bw ${durText(Math.max(0, now - st.bw.at))} ago   `, { fg: DIM })]] : []),
    ...(d.isDemo ? [[seg(' DEMO ', { fg: '#18202e', bg: GOLD, bold: true })]] : []),
  ], cols))

  // ---- the scene and its key
  const sceneCols = sceneColsFor(cols)
  const wide = sceneCols !== cols
  const sceneRows = sceneRowsFor(sceneCols, d.bodyRows)
  const scene = d.theme === 'orchard'
    ? orchardLines(pool, sceneCols, sceneRows, d.pics, now)
    : onsenLines(pool, sceneCols, sceneRows, d.pics, now)
  out.push([])
  if (wide) {
    const key = keyColumn(d)
    for (let i = 0; i < Math.max(scene.length, key.length); i++) {
      const left = scene[i] ? padLine(scene[i]!, sceneCols) : [seg(' '.repeat(sceneCols))]
      out.push([...left, seg('  '), ...(key[i] ?? [])])
    }
  } else {
    out.push(...scene, ...keyShort(d))
  }

  // ---- LIVE
  const nameW = Math.max(8, Math.min(28, cols - 3 - 13 - 10 - 5 - 7))
  const legend = cols < 72
    ? 'slower = fuller context'
    : d.theme === 'orchard' ? 'bigger, slower = fuller context; riper = longer run' : 'bigger, slower = fuller context; warmer = longer run'
  out.push([], title('LIVE', legend, cols))
  for (const s of live) {
    const color = colorFor(s.kind, s.model, s.fruit, s.color)
    const fillText = s.fill === null && s.ctxTokens ? tokText(s.ctxTokens) : pctText(s.fill)
    out.push([
      ...iconOf(s, d.theme, d.pics, ripeStep(now - s.start)),
      seg(' '),
      seg(padEnd(clip(s.kind === 'main' ? 'MAIN' : s.name, nameW - 1), nameW), { fg: WHITE, bold: s.kind === 'main' }),
      seg(padEnd(clip(runLabel(s), 12), 13), { fg: DIM }),
      ...bar(s.fill, color),
      seg(padStart(fillText, 5), { fg: WHITE }),
      seg(padStart(ageText(now - s.start), 7), { fg: DIM }),
    ])
  }
  if (live.length === 0) out.push([seg('  Nothing at work yet.', { fg: DIM })])

  // ---- charts
  const chartW = Math.max(10, cols - 1)
  const ctx = contextChart(hist.samples, chartW, 5)
  const ctxNow = st.ctxTokens === null ? '' : `${tokText(st.ctxTokens)} of ${tokText(st.ctxWindow)} · `
  out.push([], title('MAIN CONTEXT', `${ctxNow}${pctText(ctx.last)} of 100%`, cols), ...ctx.rows)
  if (ctx.parts.length === 0) out.push([seg(clip('what fills it shows after the first minute', cols), { fg: DIM })])
  else out.push(...flow(ctx.parts.map(([n, c]) => [seg('■', { fg: c }), seg(` ${n}  `, { fg: DIM })]), cols))
  const tl = timeline(hist.samples, chartW)
  out.push([], title('AGENTS AT WORK', 'one block per agent', cols), ...tl.rows)
  const since = hist.samples[0] ? `${durText(now - hist.samples[0].t)} ago` : ''
  const span = Math.min(chartW, hist.samples.length)
  out.push([seg(since + ' '.repeat(Math.max(1, span - widthOf(since) - 3)) + 'now', { fg: DIM })])
  const colorName = new Map<string, string>()
  for (const r of [...hist.runs].reverse()) {
    if (!colorName.has(r.color)) colorName.set(r.color, r.kind === 'agent' ? `${familyName(familyOf(r.model))} agent` : r.name)
  }
  const named = new Map<string, string>()
  for (const c of tl.colors) {
    const n = colorName.get(c) ?? 'agent'
    if (![...named.values()].includes(n)) named.set(c, n)
  }
  if (named.size > 0) out.push(...flow([...named.entries()].map(([c, n]) => [seg('■', { fg: c }), seg(` ${n}  `, { fg: DIM })]), cols))

  // ---- history
  const finished = hist.runs.filter(r => r.end !== null).sort((a, b) => (b.end ?? 0) - (a.end ?? 0))
  out.push([], title('HISTORY', `${finished.length} finished`, cols))
  if (finished.length === 0) out.push([seg('  No run has finished yet.', { fg: DIM })])
  const room = Math.max(3, Math.floor((d.bodyRows - out.length - 1) / 2))
  const hNameW = Math.max(8, Math.min(30, cols - 2 - 13 - 7 - 5 - 8))
  for (const r of finished.slice(0, Math.min(12, room))) {
    const mark: Seg = r.ok === false ? seg('✕ ', { fg: '#ff6b6b' }) : seg('✓ ', { fg: r.color })
    const what = r.kind === 'agent' ? r.label || r.name : `${r.kind === 'review' ? 'review seat' : 'seat'}${r.ok === null ? ' · end not known' : ''} · ${r.label || r.name}`
    out.push(
      [
        mark,
        seg(padEnd(clip(r.name, hNameW - 1), hNameW), { fg: WHITE, bold: true }),
        seg(padEnd(clip(runLabel(r), 12), 13), { fg: DIM }),
        seg(padStart(durText((r.end ?? now) - r.start), 7), { fg: WHITE }),
        seg(padStart(r.peak === 0 && r.ctx ? tokText(r.ctx) : pctText(r.peak), 5), { fg: r.color }),
        seg(padStart(usdText(r.usd) ? `≈${usdText(r.usd)}` : '', 8), { fg: DIM }),
      ],
      [seg(clip(`  ${what}`, cols), { fg: DIM })],
    )
  }
  return out
}

/** Lines as plain text, for tests and text previews. */
export const linesText = (lines: readonly Line[]): string =>
  lines.map(l => l.map(x => ('img' in x ? x.alt : x.t)).join('')).join('\n')

export { pushSeg }
