// Paints the pane's lines (text segments and picture slices) into RGBA pixels, the way a
// terminal would: one cell CELL_W x CELL_H pixels times `scale`.
import { glyph, hasGlyph } from './font.mjs'

const hex = h => {
  const n = parseInt(h.replace('#', '').slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k))

export function paint(lines, { cols, cellW = 8, cellH = 16, scale = 2, bg = '#141a24', fg = '#e6e1d6', pad = 2 }) {
  const CW = cellW * scale
  const CH = cellH * scale
  const width = (cols + pad * 2) * CW
  const height = (lines.length + pad * 2) * CH
  const px = new Uint8Array(width * height * 4)
  const BG = hex(bg)
  const FG = hex(fg)
  for (let i = 0; i < px.length; i += 4) px.set([...BG, 255], i)
  const rect = (x, y, w, h, c) => {
    for (let yy = Math.max(0, y); yy < Math.min(height, y + h); yy++) {
      for (let xx = Math.max(0, x); xx < Math.min(width, x + w); xx++) px.set([...c, 255], (yy * width + xx) * 4)
    }
  }
  // Each glyph as a function of the cell: fill parts of it in fg.
  const blocks = {
    '█': [0, 0, 1, 1], '▀': [0, 0, 1, 0.5], '▄': [0, 0.5, 1, 0.5], '▌': [0, 0, 0.5, 1], '▐': [0.5, 0, 0.5, 1],
    '▖': [0, 0.5, 0.5, 0.5], '▗': [0.5, 0.5, 0.5, 0.5], '▘': [0, 0, 0.5, 0.5], '▝': [0.5, 0, 0.5, 0.5],
    '▁': [0, 7 / 8, 1, 1 / 8], '▂': [0, 6 / 8, 1, 2 / 8], '▃': [0, 5 / 8, 1, 3 / 8], '▅': [0, 3 / 8, 1, 5 / 8],
    '▆': [0, 2 / 8, 1, 6 / 8], '▇': [0, 1 / 8, 1, 7 / 8], '─': [0, 0.47, 1, 0.07], '■': [0.15, 0.3, 0.7, 0.4],
    '▬': [0.05, 0.4, 0.9, 0.22],
  }
  const cell = (col, row, ch, style) => {
    const x = (col + pad) * CW
    const y = (row + pad) * CH
    const back = style.bg ? hex(style.bg) : BG
    let fore = style.fg ? hex(style.fg) : FG
    if (style.dim) fore = mix(fore, back, 0.45)
    rect(x, y, CW, CH, back)
    if (ch === ' ' || ch === '') return
    const b = blocks[ch]
    if (b) return rect(x + Math.round(b[0] * CW), y + Math.round(b[1] * CH), Math.round(b[2] * CW), Math.round(b[3] * CH), fore)
    if (ch === '▟' || ch === '▙') {
      rect(x, y + CH / 2, CW, CH / 2, fore)
      return rect(x + (ch === '▟' ? CW / 2 : 0), y, CW / 2, CH / 2, fore)
    }
    if (ch === '░' || ch === '▒' || ch === '▓') {
      const k = ch === '░' ? 4 : ch === '▒' ? 2 : 1
      for (let yy = 0; yy < CH; yy += scale) for (let xx = 0; xx < CW; xx += scale) {
        if (((xx + yy) / scale) % (k === 1 ? 4 : k) !== 0 || (k === 1 && false)) continue
        rect(x + xx, y + yy, scale, scale, fore)
      }
      return
    }
    if (ch === '◖') {
      for (let yy = 0; yy < CH; yy++) for (let xx = 0; xx < CW; xx++) {
        const dx = (xx - CW) / CW
        const dy = (yy - CH / 2) / (CH / 2.2)
        if (dx * dx + dy * dy <= 1) rect(x + xx, y + yy, 1, 1, fore)
      }
      return
    }
    const rows = glyph(hasGlyph(ch) ? ch : '?')
    const gx = x + Math.round((CW - 5 * scale) / 2)
    const gy = y + Math.round((CH - 7 * scale) / 2) + scale * ('gjpqy'.includes(ch) ? 2 : 1)
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 5; c++) {
        if (!(rows[r] & (16 >> c))) continue
        rect(gx + c * scale, gy + r * scale, scale, scale, fore)
        if (style.bold) rect(gx + c * scale + 1, gy + r * scale, scale, scale, fore)
      }
    }
  }
  const pic = (col, row, p) => {
    const x0 = (col + pad) * CW
    const y0 = (row + pad) * CH
    const sx = CW * p.cols / p.img.w
    const sy = CH / p.img.h
    for (let y = 0; y < CH; y++) {
      for (let x = 0; x < CW * p.cols; x++) {
        const i = (Math.floor(y / sy) * p.img.w + Math.floor(x / sx)) * 4
        const a = p.img.px[i + 3] / 255
        if (a === 0) continue
        const o = ((y0 + y) * width + x0 + x) * 4
        for (let k = 0; k < 3; k++) px[o + k] = Math.round(p.img.px[i + k] * a + px[o + k] * (1 - a))
      }
    }
  }
  lines.forEach((line, row) => {
    let col = 0
    for (const it of line) {
      if ('img' in it) { pic(col, row, it); col += it.cols; continue }
      for (const ch of it.t) {
        if (col >= cols) break
        cell(col, row, ch, it)
        col += /\p{Extended_Pictographic}/u.test(ch) ? 2 : 1
      }
    }
  })
  return { width, height, px }
}
