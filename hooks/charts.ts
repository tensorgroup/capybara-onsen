// The two charts as lines of colored blocks. Pure: no `$`.

import type { Sample } from '../types'
import { type Line, type Seg, pushSeg } from './scene'

const LEVELS = ' ▁▂▃▄▅▆▇█'

/** At most `width` columns of samples, oldest on the left. */
export const bucket = (samples: readonly Sample[], width: number): Sample[][] => {
  if (samples.length <= width) return samples.map(s => [s])
  return Array.from({ length: width }, (_, i) =>
    samples.slice(Math.floor((i * samples.length) / width), Math.floor(((i + 1) * samples.length) / width)))
}

/** What fills the main context, by the name /context gives the row: a short name and a color. */
const PART_STYLE: Array<[RegExp, string, string]> = [
  [/system prompt/i, 'system', '#9aa3c7'],
  [/mcp/i, 'MCP', '#5fd0e0'],
  [/tool/i, 'tools', '#6fa8ff'],
  [/memory/i, 'memory', '#7fd6a4'],
  [/skill/i, 'skills', '#c39af0'],
  [/message/i, 'messages', '#f5d33d'],
]
export const partStyle = (name: string): [string, string] => {
  const hit = PART_STYLE.find(([re]) => re.test(name))
  return hit ? [hit[1], hit[2]] : ['other', '#8c8577']
}

/**
 * The main context chart: one column per bucket on a fixed 0-100% scale, `height` rows
 * of eight levels each, stacked bottom up by what fills it (the latest breakdown at or
 * before the column, scaled to the column's fill). A cell takes the color of the part
 * that fills most of it.
 */
export const contextChart = (
  samples: readonly Sample[],
  width: number,
  height: number,
): { rows: Line[]; parts: Array<[string, string]>; last: number | null } => {
  const groups = bucket(samples, width)
  let parts: Array<[string, number]> | undefined
  let last: number | null = null
  const cols = groups.map(g => {
    const p = [...g].reverse().find(x => x.parts)?.parts
    if (p) parts = p
    const vals = g.map(s => s.ctx).filter((x): x is number => x !== null)
    const fill = vals.length > 0 ? Math.max(...vals) : null
    if (fill !== null) last = fill
    if (fill === null) return null
    if (!parts) return [['#f5d33d', fill]] as Array<[string, number]>
    const total = parts.reduce((n, [, t]) => n + t, 0) || 1
    return parts.map(([name, t]) => [partStyle(name)[1], (t / total) * fill] as [string, number])
  })
  const levels = height * 8
  const rows: Line[] = Array.from({ length: height }, (_, k) => {
    const base = (height - 1 - k) * 8
    const line: Line = []
    for (const stack of cols) {
      if (!stack) { pushSeg(line, { t: ' ' }); continue }
      let at = 0
      let best = ''
      let bestShare = 0
      for (const [color, f] of stack) {
        const share = Math.max(0, Math.min((at + f) * levels, base + 8) - Math.max(at * levels, base))
        if (share > bestShare) { bestShare = share; best = color }
        at += f
      }
      const filled = Math.max(0, Math.min(8, Math.round(at * levels) - base))
      pushSeg(line, filled > 0 ? { t: LEVELS[filled]!, fg: best } : { t: k === height - 1 ? '▁' : ' ', dim: true })
    }
    return line
  })
  const named = new Map<string, string>()
  for (const [name] of parts ?? []) {
    const [short, color] = partStyle(name)
    if (!named.has(short)) named.set(short, color)
  }
  return { rows, parts: [...named.entries()], last }
}

/**
 * Agents at work: one column per bucket, one colored block per agent at work then,
 * stacked up. As tall as the busiest column, 3 to 6 rows; past that the top cell is '+'.
 */
export const timeline = (samples: readonly Sample[], width: number): { rows: Line[]; colors: string[] } => {
  const cols = bucket(samples, width).map(g => [...new Set(g.flatMap(s => s.colors))])
  const height = Math.min(6, Math.max(3, ...cols.map(c => c.length)))
  const rows: Line[] = Array.from({ length: height }, (_, k) => {
    const level = height - 1 - k
    const line: Line = []
    for (const c of cols) {
      const seg: Seg = c.length > height && level === height - 1
        ? { t: '+', fg: '#ffffff' }
        : c[level] ? { t: '█', fg: c[level] } : { t: k === height - 1 ? '▁' : ' ', dim: true }
      pushSeg(line, seg)
    }
    return line
  })
  return { rows, colors: [...new Set(cols.flat())] }
}
