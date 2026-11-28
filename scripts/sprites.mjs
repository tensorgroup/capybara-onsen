// Prints the plugin's sprites as text art, to check how they look.
//   node --import ./scripts/lib/load.mjs scripts/sprites.mjs            (truecolor half blocks)
//   node --import ./scripts/lib/load.mjs scripts/sprites.mjs --ascii    (one character a pixel)
//   node --import ./scripts/lib/load.mjs scripts/sprites.mjs --png out.png   (a sprite sheet, 4x)
//   node --import ./scripts/lib/load.mjs scripts/sprites.mjs --icon          (.claude-plugin/icon.png)
import { writeFileSync } from 'node:fs'

import { FAMILIES, FAMILY_COLOR, FAMILY_HAT, FRUITS } from '../hooks/model.ts'
import { capyIcon, capySprite, fruitSprite, steamSprite, blossomSprite, blank, stamp, ORCHARD_FRUITS } from '../hooks/sprites.ts'
import { encodePng } from './lib/png.mjs'

const base = { facing: 1, isBlinking: false, stroke: 0, isSoaking: true, size: 2, ripe: 3 }
const families = [...FAMILIES, 'other']
const hatOf = f => ({ hat: FAMILY_HAT[f], hatColor: FAMILY_COLOR[f] })
const looks = [
  ['main, yuzu', { ...base, hat: 'yuzu' }],
  ['main, blinks, faces left', { ...base, hat: 'yuzu', facing: -1, isBlinking: true, stroke: 1 }],
  ...families.flatMap(f => [0, 1, 2, 3].map(size => [`${f}, size ${size}`, { ...base, ...hatOf(f), size }])),
  ...families.map(f => [`${f}, on the bench, faces left`, { ...base, ...hatOf(f), isSoaking: false, facing: -1, size: 0 }]),
  ['review seat, glasses', { ...base, hat: 'none', hasGlasses: true }],
  ...FAMILIES.map(f => [`review seat (${f}), glasses`, { ...base, ...hatOf(f), hasGlasses: true, size: 0 }]),
  ...[0, 2, 4].map(ripe => [`fable, ripe ${ripe}`, { ...base, ...hatOf('fable'), ripe }]),
]
const icons = [
  ['icon: main', capyIcon('yuzu', undefined)],
  ...families.map(f => [`icon: ${f}`, capyIcon(FAMILY_HAT[f], FAMILY_COLOR[f])]),
  ['icon: review seat', capyIcon('none', undefined, 3, true)],
  ...FAMILIES.map(f => [`icon: review seat (${f})`, capyIcon(FAMILY_HAT[f], FAMILY_COLOR[f], 3, true)]),
]
const sprites = [
  ...looks.map(([name, look]) => [name, capySprite(look)]),
  ...icons,
  ...FRUITS.map(f => [`fruit: ${f}`, fruitSprite(f, true)]),
  ...ORCHARD_FRUITS.map(f => [`orchard: ${f}`, fruitSprite(f, false, 2, 3)]),
  ...[0, 1, 2, 3].map(size => [`plum size ${size}`, fruitSprite('plum', false, size, 3)]),
  ...[0, 1, 2, 3, 4].map(ripe => [`apple ripe ${ripe}`, fruitSprite('apple', false, 2, ripe)]),
  ...[0, 1, 2].map(o => [`blossom ${o}`, blossomSprite(o)]),
  ...[1, 2, 3, 4].map(s => [`steam ${s}`, steamSprite(s, s % 4)]),
]

const args = process.argv.slice(2)
if (args[0] === '--icon') {
  // The plugin's icon: a soaking capybara with its yuzu on a water-colored square, 512 px.
  const size = 64
  const scale = 8
  const icon = blank(size, size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) icon.px.set(y < 22 ? [24, 32, 46, 255] : [47, 143, 157, 255], (y * size + x) * 4)
  const capy = capySprite({ ...base, hat: 'yuzu', size: 3, ripe: 3 })
  stamp(icon, capy, Math.floor((size - capy.w) / 2), 8)
  const big = new Uint8Array(size * scale * size * scale * 4)
  for (let y = 0; y < size * scale; y++) {
    for (let x = 0; x < size * scale; x++) {
      const s = (Math.floor(y / scale) * size + Math.floor(x / scale)) * 4
      big.set(icon.px.subarray(s, s + 4), (y * size * scale + x) * 4)
    }
  }
  writeFileSync(args[1] ?? '.claude-plugin/icon.png', encodePng(size * scale, size * scale, big))
  process.exit(0)
}
if (args[0] === '--png') {
  const scale = 4
  const pad = 4
  const cell = Math.max(...sprites.map(([, im]) => Math.max(im.w, im.h))) + pad
  const per = 6
  const w = per * cell + pad
  const h = Math.ceil(sprites.length / per) * cell + pad
  const sheet = blank(w, h)
  for (let i = 0; i < sheet.px.length; i += 4) sheet.px.set([24, 34, 51, 255], i)
  sprites.forEach(([, im], i) => stamp(sheet, im, pad + (i % per) * cell, pad + Math.floor(i / per) * cell + (cell - pad - im.h)))
  const big = new Uint8Array(w * scale * h * scale * 4)
  for (let yy = 0; yy < h * scale; yy++) {
    for (let xx = 0; xx < w * scale; xx++) {
      const s = ((Math.floor(yy / scale) * w) + Math.floor(xx / scale)) * 4
      big.set(sheet.px.subarray(s, s + 4), (yy * w * scale + xx) * 4)
    }
  }
  writeFileSync(args[1] ?? 'sprites.png', encodePng(w * scale, h * scale, big))
  process.exit(0)
}

const ascii = args.includes('--ascii')
const px = (im, x, y) => {
  const i = (y * im.w + x) * 4
  return [im.px[i], im.px[i + 1], im.px[i + 2], im.px[i + 3]]
}
const BG = [24, 34, 51]
const over = ([r, g, b, a]) => [r, g, b].map((c, k) => Math.round(c * a / 255 + BG[k] * (1 - a / 255)))
for (const [name, im] of sprites) {
  console.log(`\n${name}`)
  if (ascii) {
    const ramp = ' .:-=+*#%@'
    for (let y = 0; y < im.h; y++) {
      let line = ''
      for (let x = 0; x < im.w; x++) {
        const [r, g, b, a] = px(im, x, y)
        line += a === 0 ? ' ' : ramp[Math.min(9, Math.round(((r + g + b) / 765) * 9))]
      }
      console.log(line)
    }
    continue
  }
  for (let y = 0; y < im.h; y += 2) {
    let line = ''
    for (let x = 0; x < im.w; x++) {
      const t = over(px(im, x, y))
      const b = y + 1 < im.h ? over(px(im, x, y + 1)) : BG
      line += `\x1b[38;2;${t.join(';')}m\x1b[48;2;${b.join(';')}m▀`
    }
    console.log(line + '\x1b[0m')
  }
}
