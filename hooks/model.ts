// Labels, colors and short formats. Pure: no `$`, so scripts can load it too.

import type { Family, Fruit, Kind } from '../types'
import type { Hat, Ripe, Size } from './sprites'

/** Least to most powerful, as the key lists them. */
export const FAMILIES: Family[] = ['haiku', 'sonnet', 'opus', 'fable']

const FAMILY_NAME: Record<Family, string> = {
  haiku: 'Haiku',
  sonnet: 'Sonnet',
  opus: 'Opus',
  fable: 'Fable',
  other: 'Other',
}

/** Headwear colors, one per family; other families get a neutral linen towel. */
export const FAMILY_COLOR: Record<Family, string> = {
  haiku: '#7fd6a4',
  sonnet: '#6fa8ff',
  opus: '#c39af0',
  fable: '#ff8fb8',
  other: '#d9d2c3',
}

/** Each family's headwear, after its name: short spring poems, Shakespeare, grand opera, fairy tales. */
export const FAMILY_HAT: Record<Family, Hat> = {
  haiku: 'blossom',
  sonnet: 'ruff',
  opus: 'helmet',
  fable: 'wizard',
  other: 'towel',
}

/**
 * What a capybara wears: the main agent a yuzu; a subagent its family's headwear; a review
 * seat reading glasses, and its family's headwear too when the family is known.
 */
export const headOf = (kind: Kind, model: string): { hat: Hat; hasGlasses: boolean; hatColor: string } => {
  const f = familyOf(model)
  if (kind === 'main') return { hat: 'yuzu', hasGlasses: false, hatColor: YUZU }
  if (kind === 'review') return { hat: f === 'other' ? 'none' : FAMILY_HAT[f], hasGlasses: true, hatColor: FAMILY_COLOR[f] }
  return { hat: FAMILY_HAT[f], hasGlasses: false, hatColor: FAMILY_COLOR[f] }
}

export const familyOf = (model: string): Family => {
  const m = model.toLowerCase()
  for (const f of FAMILIES) if (m.includes(f)) return f
  return 'other'
}

export const familyName = (f: Family): string => FAMILY_NAME[f]

/** A short label from a model id: `claude-sonnet-9-2` reads `Sonnet 9.2`; other ids as given. */
export const modelLabel = (model: string): string => {
  const f = familyOf(model)
  if (f === 'other') return model.slice(0, 16) || '?'
  const v = model.match(/(\d+)[-.](\d+)/)
  return v ? `${FAMILY_NAME[f]} ${v[1]}.${v[2]}` : FAMILY_NAME[f]
}

/** Whether a model id carries a version the label can show. */
export const hasVersion = (model: string): boolean => /\d+[-.]\d+/.test(model)

/** Compares two model ids by version, so the newest one wins. */
export const versionOf = (model: string): number => {
  const v = model.match(/(\d+)[-.](\d+)/)
  return v ? Number(v[1]) * 1000 + Number(v[2]) : -1
}

export const FRUITS: Fruit[] = ['yuzu', 'cherry', 'grapes', 'blueberries', 'orange', 'strawberry', 'peach']

/** Each fruit as an emoji, for terminals that draw no pictures. Two columns wide. */
export const FRUIT_EMOJI: Record<Fruit, string> = {
  yuzu: '🍋',
  cherry: '🍒',
  grapes: '🍇',
  blueberries: '🫐',
  orange: '🍊',
  strawberry: '🍓',
  peach: '🍑',
}

export const FRUIT_COLOR: Record<Fruit, string> = {
  yuzu: '#f5d33d',
  cherry: '#e5414e',
  grapes: '#9a63d8',
  blueberries: '#5a74d6',
  orange: '#f5932f',
  strawberry: '#f0525f',
  peach: '#ffad8a',
}

/** The fruit a seat floats as: its own from the seats file, else one picked by its name. */
export const fruitFor = (name: string, fruit?: Fruit): Fruit => {
  if (fruit && FRUITS.includes(fruit)) return fruit
  return FRUITS[hash(name) % FRUITS.length]!
}

export const YUZU = '#f5d33d'
export const REVIEW_COLOR = '#e8c48a'

/** The color an agent shows in lists and charts. */
export const colorFor = (kind: Kind, model: string, fruit?: Fruit, color?: string): string => {
  if (color && /^#[0-9a-f]{6}$/i.test(color)) return color
  if (kind === 'main') return YUZU
  if (kind === 'seat') return FRUIT_COLOR[fruit ?? 'yuzu']
  if (kind === 'review') return REVIEW_COLOR
  return FAMILY_COLOR[familyOf(model)]
}

export const hash = (s: string): number => {
  let n = 7
  for (const c of s) n = (n * 31 + c.charCodeAt(0)) >>> 0
  return n
}

/** Milliseconds as a short span: 42s, 3m05s, 1h05m. */
export const durText = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m${String(s % 60).padStart(2, '0')}s`
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`
}

/** An age in minutes: new, 7m, 1h05m. */
export const ageText = (ms: number): string => {
  const min = Math.max(0, Math.floor(ms / 60_000))
  return min < 1 ? 'new' : min < 60 ? `${min}m` : `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}m`
}

export const tokText = (n: number): string =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n))

export const usdText = (u: number | null): string => (u === null ? '' : `$${u.toFixed(2)}`)

export const pctText = (f: number | null): string => (f === null ? '–' : `${Math.round(f * 100)}%`)

const LIMIT_NAME: Record<string, string> = { five_hour: '5H USED', seven_day: '7D USED' }
export const limitName = (kind: string): string => LIMIT_NAME[kind] ?? `${kind.replace(/_/g, ' ').toUpperCase()} USED`

/** Green, amber, red as a share climbs. */
export const pctColor = (p: number): string => (p >= 80 ? '#ff6b6b' : p >= 50 ? '#ffb347' : '#7fd6a4')

/** The first line with words in it. */
export const firstLine = (t: string | undefined): string =>
  (t ?? '').split('\n').map(l => l.trim()).find(l => l.length > 0) ?? ''

/** A text cut to `n` columns, with an ellipsis when cut. */
export const clip = (t: string, n: number): string => {
  if (n <= 0) return ''
  const chars = [...t]
  return chars.length <= n ? t : chars.slice(0, Math.max(0, n - 1)).join('') + '…'
}

/** Columns a text takes: an emoji (or other pictograph) is two. */
export const widthOf = (t: string): number => {
  let n = 0
  for (const c of t) n += /\p{Extended_Pictographic}/u.test(c) ? 2 : c === '‍' || c === '️' ? 0 : 1
  return n
}

export const padEnd = (t: string, n: number): string => t + ' '.repeat(Math.max(0, n - widthOf(t)))
export const padStart = (t: string, n: number): string => ' '.repeat(Math.max(0, n - widthOf(t))) + t

// ------------------------------------------------- size, ripeness, orchard fruit

/** Size step from context: share of the window where known, else tokens. */
export const sizeStep = (fill: number | null, tokens: number | null): Size => {
  if (fill !== null) return fill < 0.15 ? 0 : fill < 0.4 ? 1 : fill < 0.7 ? 2 : 3
  if (tokens !== null) return tokens < 30_000 ? 0 : tokens < 100_000 ? 1 : tokens < 300_000 ? 2 : 3
  return 0
}

/** Ripeness step from run time: pale when fresh, full color at ten minutes, deeper past thirty. */
export const ripeStep = (ageMs: number): Ripe => {
  const m = ageMs / 60_000
  return m < 2 ? 0 : m < 5 ? 1 : m < 10 ? 2 : m < 30 ? 3 : 4
}

/** The orchard's fruit for a runner: the main agent's golden apple, one fruit per family, a seat's own. */
export const orchardFruit = (kind: Kind, model: string, name: string, fruit?: Fruit): string => {
  if (kind === 'main') return 'apple'
  if (kind === 'seat' || kind === 'review') return fruitFor(name, fruit)
  return ({ haiku: 'cherry', sonnet: 'plum', opus: 'pomegranate', fable: 'peach', other: 'pear' } as const)[familyOf(model)]
}

/** Orchard fruits as emoji, for terminals that draw no pictures. */
export const ORCHARD_EMOJI: Record<string, string> = {
  ...FRUIT_EMOJI,
  apple: '🍎',
  plum: '🟣',
  pomegranate: '🔴',
  pear: '🍐',
}

export const ORCHARD_COLOR: Record<string, string> = {
  ...FRUIT_COLOR,
  apple: '#f2c02e',
  plum: '#8a6ad0',
  pomegranate: '#d8434d',
  pear: '#b5c94a',
}
