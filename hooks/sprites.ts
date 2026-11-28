// Small RGBA sprites, drawn here in code and cached. No image files.
//
// Scale: one terminal cell is CELL_W x CELL_H pixels (8 x 16, the shape of a cell).
// A capybara is 4 cells wide and 2 rows tall (32 x 32); a fruit and a wisp of steam
// are 2 cells wide and 1 row tall (16 x 16). Pure: no `$`, so scripts can load it too.

export const CELL_W = 8
export const CELL_H = 16

/** Straight-alpha RGBA pixels. */
export type Img = { w: number; h: number; px: Uint8Array }

export type RGB = [number, number, number]

export const rgb = (hex: string): RGB => {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const mixRgb = (a: RGB, b: RGB, k: number): RGB => [
  Math.round(a[0] + (b[0] - a[0]) * k),
  Math.round(a[1] + (b[1] - a[1]) * k),
  Math.round(a[2] + (b[2] - a[2]) * k),
]

export const blank = (w: number, h: number): Img => ({ w, h, px: new Uint8Array(w * h * 4) })

/** Paints one pixel over what is there, alpha `a` (0 to 1). */
export const blend = (im: Img, x: number, y: number, c: RGB, a = 1): void => {
  x = Math.round(x)
  y = Math.round(y)
  if (x < 0 || y < 0 || x >= im.w || y >= im.h || a <= 0) return
  const i = (y * im.w + x) * 4
  const da = im.px[i + 3]! / 255
  const sa = Math.min(1, a)
  const oa = sa + da * (1 - sa)
  for (let k = 0; k < 3; k++) {
    im.px[i + k] = Math.round((c[k]! * sa + im.px[i + k]! * da * (1 - sa)) / oa)
  }
  im.px[i + 3] = Math.round(oa * 255)
}

const alphaAt = (im: Img, x: number, y: number): number =>
  x < 0 || y < 0 || x >= im.w || y >= im.h ? 0 : im.px[(y * im.w + x) * 4 + 3]!

/** Fills every pixel whose center the test holds. */
const fill = (im: Img, test: (x: number, y: number) => boolean, c: RGB, a = 1): void => {
  for (let y = 0; y < im.h; y++) {
    for (let x = 0; x < im.w; x++) if (test(x + 0.5, y + 0.5)) blend(im, x, y, c, a)
  }
}

const inEllipse = (cx: number, cy: number, rx: number, ry: number) => (x: number, y: number) =>
  ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1

/** A rounded box: a superellipse, blunter as `p` grows. */
const inBlock = (cx: number, cy: number, rx: number, ry: number, p: number) => (x: number, y: number) =>
  Math.abs((x - cx) / rx) ** p + Math.abs((y - cy) / ry) ** p <= 1

/** A one-pixel outline in `c` around every opaque pixel. */
const outline = (im: Img, c: RGB): void => {
  const edge: Array<[number, number]> = []
  for (let y = 0; y < im.h; y++) {
    for (let x = 0; x < im.w; x++) {
      if (alphaAt(im, x, y) > 0) continue
      if (alphaAt(im, x - 1, y) || alphaAt(im, x + 1, y) || alphaAt(im, x, y - 1) || alphaAt(im, x, y + 1)) edge.push([x, y])
    }
  }
  for (const [x, y] of edge) blend(im, x, y, c)
}

const mirror = (im: Img): Img => {
  const out = blank(im.w, im.h)
  for (let y = 0; y < im.h; y++) {
    for (let x = 0; x < im.w; x++) {
      const s = (y * im.w + x) * 4
      const d = (y * im.w + (im.w - 1 - x)) * 4
      for (let k = 0; k < 4; k++) out.px[d + k] = im.px[s + k]!
    }
  }
  return out
}

/** Lays `top` over `base` at (dx, dy). */
export const stamp = (base: Img, top: Img, dx: number, dy: number): void => {
  for (let y = 0; y < top.h; y++) {
    for (let x = 0; x < top.w; x++) {
      const i = (y * top.w + x) * 4
      const a = top.px[i + 3]!
      if (a === 0) continue
      blend(base, x + dx, y + dy, [top.px[i]!, top.px[i + 1]!, top.px[i + 2]!], a / 255)
    }
  }
}

const memo = new Map<string, Img>()
const cached = (key: string, make: () => Img): Img => {
  let v = memo.get(key)
  if (v === undefined) {
    v = make()
    if (memo.size > 3000) memo.clear()
    memo.set(key, v)
  }
  return v
}

// ------------------------------------------------------------------ colors

export const WATER = '#2f8f9d'
const WATER_RGB = rgb(WATER)
const RIPPLE = rgb('#c9f1f2')
const FUR = rgb('#a7713f')
const FUR_LIGHT = rgb('#c99a62')
const FUR_DARK = rgb('#80532c')
const SNOUT = rgb('#6e4527')
const LINE = rgb('#3f2615')
const EYE = rgb('#1d120a')
const SHINE = rgb('#fff6e0')

// ------------------------------------------------------------ size and ripeness

/** How big a runner draws, 0 (just started) to 3 (near a full context): about 1x to 2x. */
export type Size = 0 | 1 | 2 | 3
/** How ripe (or warm) a runner looks by its run time: 0 fresh and pale to 4 deep. */
export type Ripe = 0 | 1 | 2 | 3 | 4

const SCALE: Record<Size, number> = { 0: 1, 1: 1.25, 2: 1.6, 3: 2 }
export const scaleOf = (size: Size): number => SCALE[size]

/** A color as a run ripens: paler when fresh, full at about ten minutes, deeper past thirty. */
export const ripen = (c: RGB, ripe: Ripe): RGB => {
  if (ripe >= 4) return mixRgb(c, [40, 12, 8], 0.16)
  const pale = [0.45, 0.3, 0.14, 0][ripe]!
  return mixRgb(c, [236, 230, 220], pale)
}

/** A pen that draws in design units, `s` pixels each. */
type Pen = {
  im: Img
  s: number
  fill: (test: (x: number, y: number) => boolean, c: RGB, a?: number) => void
  dot: (x: number, y: number, c: RGB, a?: number) => void
}
const pen = (w: number, h: number, s: number): Pen => {
  const im = blank(Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)))
  return {
    im,
    s,
    fill: (test, c, a = 1) => {
      for (let y = 0; y < im.h; y++) {
        for (let x = 0; x < im.w; x++) if (test((x + 0.5) / s, (y + 0.5) / s)) blend(im, x, y, c, a)
      }
    },
    dot: (x, y, c, a = 1) => {
      const n = Math.max(1, Math.round(s))
      const px = Math.floor(x * s)
      const py = Math.floor(y * s)
      for (let dy = 0; dy < n; dy++) for (let dx = 0; dx < n; dx++) blend(im, px + dx, py + dy, c, a)
    },
  }
}

// --------------------------------------------------------------- capybara

/**
 * What a capybara wears on its head. The main agent wears a yuzu; a subagent wears its
 * family's headwear: Haiku a sprig of cherry blossom, Sonnet a ruff and a quill, Opus a
 * horned helmet, Fable a wizard hat; other families a folded towel.
 */
export type Hat = 'yuzu' | 'blossom' | 'ruff' | 'helmet' | 'wizard' | 'towel' | 'none'

export type CapyLook = {
  hat: Hat
  /** The headwear's color (a family color). */
  hatColor?: string
  /** Reading glasses: a review seat. */
  hasGlasses?: boolean
  /** 1 faces right, -1 left. */
  facing: 1 | -1
  isBlinking: boolean
  /** 0 or 1: which way the paddle ripples go. */
  stroke: 0 | 1
  /** In the water (true) or sitting on the bench (false). */
  isSoaking: boolean
  size: Size
  ripe: Ripe
}

/** The design size of a capybara; a sprite is this times its scale. */
export const CAPY_W = 32
export const CAPY_H = 32
const WATERLINE = 22

/** The capybara, facing right: a long barrel body, a blunt square head, small ears. */
const capyBody = (look: CapyLook): Img => {
  const p = pen(CAPY_W, CAPY_H, scaleOf(look.size))
  const fur = ripen(FUR, look.ripe)
  const furLight = ripen(FUR_LIGHT, look.ripe)
  const furDark = ripen(FUR_DARK, look.ripe)
  const body = inEllipse(13, 21.5, 12.5, 7.5)
  const head = inBlock(24.5, 17, 6.6, 6.2, 2.6)
  const isFur = (x: number, y: number) => body(x, y) || head(x, y)
  if (!look.isSoaking) {
    // Short legs under the body, seen only on the bench.
    p.fill((x, y) => y > 25 && y < 31 && ((x > 4 && x < 8) || (x > 19 && x < 23)), furDark)
  }
  p.fill(isFur, fur)
  // Light along the back and the top of the head; darker belly and jaw.
  p.fill((x, y) => isFur(x, y) && !isFur(x, y - 2.2), furLight)
  p.fill((x, y) => isFur(x, y) && !isFur(x, y + 2.5), furDark)
  // The snout: a darker, blunt front of the face.
  p.fill((x, y) => head(x, y) && x > 28.2 && y > 14.5, SNOUT)
  // A rounded ear at the back of the head.
  p.fill(inEllipse(19.6, 11.2, 2, 1.8), furDark)
  p.fill(inEllipse(19.8, 11.6, 1, 0.9), SNOUT)
  outline(p.im, LINE)
  // Eye, nostril, mouth.
  if (look.isBlinking) {
    p.fill((x, y) => x > 24.6 && x < 27.2 && y > 14.6 && y < 15.6, EYE)
  } else {
    p.fill((x, y) => x > 25 && x < 27 && y > 13 && y < 16, EYE)
    p.dot(25, 13, SHINE, 0.9)
  }
  p.dot(30, 15, EYE)
  p.fill((x, y) => x > 28.8 && x < 31 && y > 20 && y < 21, LINE)
  // The yuzu and the towel carry their own rim. The other headwear goes on a layer of its
  // own with an outline, so it reads on the fur.
  if (look.hat === 'yuzu' || look.hat === 'towel') addHat(p, look.hat, look.hatColor, look.ripe)
  else if (look.hat !== 'none') {
    const top = pen(CAPY_W, CAPY_H, p.s)
    addHat(top, look.hat, look.hatColor, look.ripe)
    outline(top.im, LINE)
    stamp(p.im, top.im, 0, 0)
  }
  if (look.hasGlasses) addGlasses(p)
  return p.im
}

type Pt = [number, number]

/** Inside a stroke along a curve from `a` to `c` (bent toward `b`), `r0` thick at `a`, `r1` at `c`. */
const inCurve = (a: Pt, b: Pt, c: Pt, r0: number, r1: number) => {
  const pts: Array<[number, number, number]> = []
  for (let k = 0; k <= 20; k++) {
    const t = k / 20
    const u = 1 - t
    pts.push([u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1], r0 + (r1 - r0) * t])
  }
  return (x: number, y: number) => pts.some(([px, py, r]) => (x - px) ** 2 + (y - py) ** 2 <= r * r)
}

/** A five-petal blossom, `r` across from its heart to a petal's tip. */
const flower = (p: Pen, cx: number, cy: number, r: number, petal: RGB, heart: RGB): void => {
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 - Math.PI / 2
    p.fill(inEllipse(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.5, r * 0.5), petal)
  }
  p.dot(cx - 0.5, cy - 0.5, heart)
}

/** A small four-point star. */
const star = (p: Pen, x: number, y: number, c: RGB): void => {
  p.dot(x, y, c)
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) p.dot(x + dx, y + dy, c, 0.75)
}

const PETAL = '#f9c9d8'
const PETAL_DEEP = '#e98aa8'
const HEART = '#f5c33d'
const TWIG = '#6b4a2a'
const HORN = '#f1e4c4'
const GOLD = '#ffd75e'

/** The headwear in profile, the capybara facing right. */
const addHat = (p: Pen, hat: Hat, hatColor: string | undefined, ripe: Ripe): void => {
  const c = (hex: string) => ripen(rgb(hex), ripe)
  const fam = c(hatColor ?? '#d9d2c3')
  const light = mixRgb(fam, [255, 255, 255], 0.45)
  const dark = mixRgb(fam, [0, 0, 0], 0.35)
  if (hat === 'yuzu') {
    const ball = inEllipse(23, 7.2, 4.4, 4)
    p.fill(inEllipse(23, 7.2, 5.3, 4.9), rgb('#8a5a12'), 0.9)
    p.fill(ball, ripen(rgb('#f5d33d'), Math.max(2, ripe) as Ripe))
    p.fill((x, y) => ball(x, y) && y > 9, rgb('#d9a520'))
    p.fill((x, y) => ball(x, y) && !ball(x - 1.5, y - 1.5), rgb('#fff0a0'))
    p.dot(23, 3, rgb('#5a7a2a'))
    p.fill(inEllipse(25.3, 2.6, 2, 1), rgb('#62b04a'))
  } else if (hat === 'towel') {
    const towel = inBlock(23.5, 8.6, 5.6, 2.6, 4)
    p.fill((x, y) => inBlock(23.5, 8.6, 6.6, 3.6, 4)(x, y) && y < 11, dark, 0.9)
    p.fill(towel, fam)
    p.fill((x, y) => towel(x, y) && y < 7.6, light)
    p.fill((x, y) => towel(x, y) && y > 8.4 && y < 9.6, dark)
  } else if (hat === 'blossom') {
    // A twig across the crown, leaves in the family color, two blossoms and a bud.
    p.fill(inCurve([18.5, 11], [23, 8.6], [28.5, 9.6], 0.75, 0.6), c(TWIG))
    p.fill(inEllipse(19.4, 8.8, 2.2, 1.2), fam)
    p.fill((x, y) => inEllipse(19.4, 8.8, 2.2, 1.2)(x, y) && y > 9, dark)
    p.fill(inEllipse(27.6, 8, 1.8, 1.1), fam)
    flower(p, 23, 6.8, 3.2, c(PETAL), c(HEART))
    flower(p, 26.4, 5.6, 2.4, c(PETAL), c(HEART))
    p.fill(inEllipse(21, 4.2, 1.1, 1.3), c(PETAL_DEEP))
  } else if (hat === 'ruff') {
    // A pleated collar between the head and the body, and a quill behind the ear.
    const ruff = (x: number, y: number) => {
      const rx = 3 + 0.7 * Math.cos(y * 2.4)
      return ((x - 18.2) / rx) ** 2 + ((y - 17.4) / 4.8) ** 2 <= 1
    }
    const pale = mixRgb(fam, [255, 255, 255], 0.7)
    p.fill(ruff, pale)
    p.fill((x, y) => ruff(x, y) && Math.floor(y / 1.3) % 2 === 1, mixRgb(fam, [255, 255, 255], 0.2))
    p.fill((x, y) => ruff(x, y) && !ruff(x + 1.2, y), dark, 0.6)
    const quill = inCurve([20.6, 10], [17.4, 7.6], [14.6, 3.6], 1.6, 0.6)
    p.fill(quill, fam)
    p.fill((x, y) => quill(x, y) && !quill(x + 1, y), light)
    for (let t = 0; t <= 1; t += 0.1) p.dot(22.4 - t * 1.8, 11.6 - t * 1.6, rgb('#3a3550'))
  } else if (hat === 'helmet') {
    // A round helmet in the family color with a darker band, and two ivory horns.
    const dome = (x: number, y: number) => inEllipse(24.2, 11.2, 6, 4.6)(x, y) && y < 11.6
    const band = (x: number, y: number) => dome(x, y) && y > 9.8
    p.fill(inCurve([19.6, 9.6], [15.6, 8.6], [16.4, 2.8], 1.5, 0.5), c(HORN))
    p.fill(inCurve([28.6, 9.2], [31, 7.6], [29.2, 2.6], 1.5, 0.5), c(HORN))
    p.fill(dome, fam)
    p.fill((x, y) => dome(x, y) && !dome(x - 1.4, y - 1.4), light)
    p.fill(band, dark)
    for (const x of [20.6, 24.2, 27.8]) p.dot(x, 10.2, light)
  } else if (hat === 'wizard') {
    // A tall pointed hat, leaning back, with a brim and two gold stars.
    const cone = (x: number, y: number) => {
      if (y < 0.6 || y > 10) return false
      const t = (y - 0.6) / 9.4
      const mid = 19.6 + (24 - 19.6) * t
      const half = 0.4 + 4.6 * t
      return Math.abs(x - mid) <= half
    }
    p.fill(cone, fam)
    p.fill((x, y) => cone(x, y) && !cone(x - 1.4, y), light)
    p.fill((x, y) => cone(x, y) && y > 8.4, mixRgb(fam, [0, 0, 0], 0.18))
    p.fill(inBlock(24.2, 10.4, 7, 1.2, 3), mixRgb(fam, [0, 0, 0], 0.12))
    star(p, 23.4, 5.8, c(GOLD))
    star(p, 20.6, 2.8, c(GOLD))
  }
}

/** Reading glasses over the eye, the arm back to the ear. */
const addGlasses = (p: Pen): void => {
  const frame = rgb('#2b2d38')
  const lens = inEllipse(26.2, 14.8, 2.9, 2.6)
  const inner = inEllipse(26.2, 14.8, 1.9, 1.6)
  p.fill((x, y) => lens(x, y) && !inner(x, y), frame)
  p.fill(inner, rgb('#e8f4ff'), 0.28)
  p.fill((x, y) => x > 20 && x < 24 && y > 13 && y < 14.2, frame)
}

/** Water over the lower body, and a pale ripple at the waterline. */
const soak = (im: Img, look: CapyLook): void => {
  const line = Math.round(WATERLINE * scaleOf(look.size))
  let lo = im.w
  let hi = -1
  for (let x = 0; x < im.w; x++) if (alphaAt(im, x, line)) { lo = Math.min(lo, x); hi = Math.max(hi, x) }
  for (let y = line + 1; y < im.h; y++) {
    for (let x = 0; x < im.w; x++) {
      const i = (y * im.w + x) * 4
      if (im.px[i + 3] === 0) continue
      const depth = Math.min(1, 0.62 + (y - line) * 0.05)
      const c = mixRgb([im.px[i]!, im.px[i + 1]!, im.px[i + 2]!], WATER_RGB, depth)
      im.px[i] = c[0]; im.px[i + 1] = c[1]; im.px[i + 2] = c[2]
    }
  }
  for (let x = lo - 2; x <= hi + 2; x++) blend(im, x, line + 1, RIPPLE, x < lo || x > hi ? 0.55 : 0.85)
  // Paddle ripples: a short arc at the front on one stroke, at the back on the other.
  const at = look.stroke === 0 ? hi + 1 : lo - 4
  for (let k = 0; k < 3; k++) blend(im, at + k, line + 3, RIPPLE, 0.7)
  blend(im, at + 1, line + 2, RIPPLE, 0.5)
}

const capyKey = (l: CapyLook): string =>
  `capy:${l.hat}:${l.hatColor ?? ''}:${l.hasGlasses ? 1 : 0}:${l.facing}:${l.isBlinking}:${l.stroke}:${l.isSoaking}:${l.size}:${l.ripe}`

/** A capybara, cached by its look: 32 x 32 design pixels times its scale. */
export const capySprite = (look: CapyLook): Img =>
  cached(capyKey(look), () => {
    const im = capyBody(look)
    const facing = look.facing === 1 ? im : mirror(im)
    if (look.isSoaking) soak(facing, look)
    return facing
  })

// ------------------------------------------------------------------ fruit

/** The design size of a fruit; a sprite is this times its scale. */
export const FRUIT_W = 16
export const FRUIT_H = 16
const FRUIT_WATERLINE = 11

const leaf = (p: Pen, x: number, y: number): void => {
  p.fill(inEllipse(x, y, 2.2, 1.1), rgb('#5fae4a'))
  p.dot(x - 2, y + 0.6, rgb('#3f7f30'))
}

/** A shaded round shape: a highlight up and left, a shadow down and right. */
const shade = (p: Pen, test: (x: number, y: number) => boolean, base: RGB): void => {
  p.fill(test, base)
  p.fill((x, y) => test(x, y) && !test(x - 1.6, y - 1.6), mixRgb(base, [255, 255, 255], 0.45))
  p.fill((x, y) => test(x, y) && !test(x + 1.5, y + 1.5), mixRgb(base, [0, 0, 0], 0.3))
}

const stem = (p: Pen, x: number, y0: number, y1: number): void => {
  for (let y = y0; y <= y1; y += 0.5) p.dot(x, y, rgb('#6b5a2a'))
}

type FruitArt = (p: Pen, c: (hex: string) => RGB) => void

const FRUIT_ART: Record<string, FruitArt> = {
  yuzu: (p, c) => { shade(p, inEllipse(8, 9, 5.6, 5.1), c('#f5d33d')); p.dot(8, 3, rgb('#5a7a2a')); leaf(p, 10.5, 3.2) },
  orange: (p, c) => {
    shade(p, inEllipse(8, 9, 5.8, 5.6), c('#f5932f'))
    for (const [x, y] of [[6, 8], [10, 7], [9, 11], [5, 11], [11, 10]] as const) p.dot(x, y, c('#d9731c'))
    leaf(p, 10.5, 3.2)
  },
  peach: (p, c) => {
    const body = inEllipse(8, 9, 5.8, 5.4)
    p.fill(body, c('#ffb08a'))
    p.fill((x, y) => body(x, y) && x > 9, c('#f27a6a'))
    p.fill((x, y) => body(x, y) && !body(x - 1.6, y - 1.6), c('#ffd8bf'))
    p.fill((x, y) => body(x, y) && Math.abs(x - (8 + (y - 9) * 0.25)) < 0.5, c('#d9605a'), 0.8)
    leaf(p, 11, 3.4)
  },
  cherry: (p, c) => {
    const s = rgb('#6b8a2a')
    for (let k = 0; k < 7; k += 0.5) { p.dot(5 + k * 0.45, 9 - k, s); p.dot(11 - k * 0.3, 9 - k, s) }
    leaf(p, 11.5, 2.4)
    shade(p, inEllipse(5, 11, 3.4, 3.2), c('#e5414e'))
    shade(p, inEllipse(11, 11.5, 3.4, 3.2), c('#d12f3e'))
  },
  grapes: (p, c) => {
    for (const [x, y] of [[5, 6], [8.5, 6], [12, 6], [6.6, 9], [10.2, 9], [8.4, 12]] as const) shade(p, inEllipse(x, y + 0.5, 2.3, 2.3), c('#9a63d8'))
    stem(p, 8, 2, 3)
    leaf(p, 10.8, 2.4)
  },
  blueberries: (p, c) => {
    for (const [x, y] of [[5, 10], [11, 10], [8, 6]] as const) {
      shade(p, inEllipse(x, y, 3.3, 3.2), c('#5a74d6'))
      p.fill((xx, yy) => Math.abs(xx - x) < 1 && Math.abs(yy - (y - 2)) < 0.5, rgb('#2c3a7a'))
    }
  },
  strawberry: (p, c) => {
    const body = (x: number, y: number) => inEllipse(8, 8.4, 5.6, 4.6)(x, y) || (y > 8 && Math.abs(x - 8) < 5.4 - (y - 8) * 0.9)
    shade(p, body, c('#f0525f'))
    for (const [x, y] of [[6, 7], [10, 7], [8, 9], [5, 10], [11, 10], [8, 12], [7, 6]] as const) p.dot(x, y, rgb('#ffe08a'))
    p.fill(inEllipse(8, 4.4, 4, 1.4), rgb('#5fae4a'))
    p.dot(8, 2, rgb('#3f7f30'))
  },
  // The orchard's own: the main agent's golden apple, then one fruit per family.
  apple: (p, c) => {
    const body = (x: number, y: number) => inEllipse(5.8, 9.4, 4.4, 4.9)(x, y) || inEllipse(10.2, 9.4, 4.4, 4.9)(x, y)
    shade(p, body, c('#f2c02e'))
    p.fill((x, y) => body(x, y) && x > 10.5 && y > 9, c('#e09a1a'), 0.6)
    stem(p, 8, 2.5, 5)
    leaf(p, 10.6, 3.4)
  },
  plum: (p, c) => {
    const body = inEllipse(8, 9.4, 5.2, 5.8)
    shade(p, body, c('#6d4bb8'))
    p.fill((x, y) => body(x, y) && Math.abs(x - 8.6) < 0.4 && y < 12, c('#4c3388'), 0.7)
    p.fill((x, y) => body(x, y) && !body(x - 2, y - 2), rgb('#c9b8f0'), 0.35)
    stem(p, 8, 2.5, 4)
  },
  pomegranate: (p, c) => {
    const body = inEllipse(8, 9.6, 5.9, 5.5)
    shade(p, body, c('#c8323c'))
    p.fill((x, y) => x > 6 && x < 10 && y > 2.6 && y < 4.8 && (Math.abs(x - 6.6) < 0.6 || Math.abs(x - 8) < 0.6 || Math.abs(x - 9.4) < 0.6), c('#8f1f2a'))
    p.fill((x, y) => body(x, y) && !body(x - 1.2, y - 1.6), c('#f07a6a'), 0.6)
  },
  pear: (p, c) => {
    const body = (x: number, y: number) => inEllipse(8, 11, 5.2, 4)(x, y) || inEllipse(8, 6.6, 3, 3.4)(x, y)
    shade(p, body, c('#b5c94a'))
    stem(p, 8, 1.5, 3.5)
    leaf(p, 10.2, 2.6)
  },
}

/** The fruits an orchard hangs, beside the seats' own. */
export const ORCHARD_FRUITS = ['apple', 'cherry', 'plum', 'pomegranate', 'peach', 'pear'] as const

/**
 * A fruit: `kind` from FRUIT_ART, floating (water over its lower part) or hanging.
 * 16 x 16 design pixels times its scale.
 */
export const fruitSprite = (kind: string, isFloating: boolean, size: Size = 1, ripe: Ripe = 3): Img =>
  cached(`fruit:${kind}:${isFloating}:${size}:${ripe}`, () => {
    const p = pen(FRUIT_W, FRUIT_H, scaleOf(size))
    ;(FRUIT_ART[kind] ?? FRUIT_ART.yuzu!)(p, hex => ripen(rgb(hex), ripe))
    outline(p.im, rgb('#2a1a10'))
    const im = p.im
    if (isFloating) {
      const line = Math.round(FRUIT_WATERLINE * p.s)
      for (let y = line + 1; y < im.h; y++) {
        for (let x = 0; x < im.w; x++) {
          const i = (y * im.w + x) * 4
          if (im.px[i + 3] === 0) continue
          const c = mixRgb([im.px[i]!, im.px[i + 1]!, im.px[i + 2]!], WATER_RGB, 0.6)
          im.px[i] = c[0]; im.px[i + 1] = c[1]; im.px[i + 2] = c[2]
        }
      }
      for (let x = 1; x < im.w - 1; x++) blend(im, x, line + 1, RIPPLE, x < 3 || x > im.w - 4 ? 0.4 : 0.8)
    }
    return im
  })

/** A blossom, 0 (a bud) to 2 (open): what a new run grows from. 16 x 16. */
export const blossomSprite = (open: 0 | 1 | 2): Img =>
  cached(`blossom:${open}`, () => {
    const p = pen(FRUIT_W, FRUIT_H, 1)
    const petal = rgb('#f7c6d6')
    const r = [1.6, 2.6, 3.4][open]!
    if (open === 0) p.fill(inEllipse(8, 8, 2, 2.6), rgb('#e889a8'))
    else for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 - Math.PI / 2
      p.fill(inEllipse(8 + Math.cos(a) * r, 8 + Math.sin(a) * r, 2.1, 2.1), petal)
    }
    p.fill(inEllipse(8, 8, 1.4, 1.4), rgb('#f5d33d'))
    stem(p, 8, 2, 4)
    outline(p.im, rgb('#7a4a5a'))
    return p.im
  })

// ------------------------------------------------------------------ steam

export const STEAM_W = 16
export const STEAM_H = 16

/** A wisp of steam: soft puffs along a curl. `strength` 1 to 4, faint to full; `curl` 0 to 3 its shape. */
export const steamSprite = (strength: number, curl: number): Img =>
  cached(`steam:${strength}:${curl}`, () => {
    const im = blank(STEAM_W, STEAM_H)
    const white = rgb('#f2f7fa')
    const phase = curl * 1.7
    for (let y = 0; y < STEAM_H; y++) {
      const t = 1 - y / STEAM_H
      const cx = 8 + 1.8 * Math.sin(t * Math.PI * 1.2 + phase)
      const r = 2 + t * 2.2
      for (let x = 0; x < STEAM_W; x++) {
        const d = Math.abs(x + 0.5 - cx)
        if (d > r) continue
        const a = (1 - d / r) * (0.35 + 0.65 * Math.sin(t * Math.PI)) * (strength / 4) * 0.7
        blend(im, x, y, white, a)
      }
    }
    return im
  })

// ------------------------------------------------------------------ base64

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export const toBase64 = (a: Uint8Array): string => {
  let out = ''
  for (let i = 0; i < a.length; i += 3) {
    const n = (a[i]! << 16) | ((a[i + 1] ?? 0) << 8) | (a[i + 2] ?? 0)
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! +
      (i + 1 < a.length ? B64[(n >> 6) & 63]! : '=') + (i + 2 < a.length ? B64[n & 63]! : '=')
  }
  return out
}

// ------------------------------------------------------------------ icons

/** A capybara's face from the front, with its headwear: the key's and the lists' icon. 16 x 16. */
export const capyIcon = (hat: Hat, hatColor: string | undefined, ripe: Ripe = 3, hasGlasses = false): Img =>
  cached(`icon:${hat}:${hatColor ?? ''}:${ripe}:${hasGlasses ? 1 : 0}`, () => {
    const p = pen(16, 16, 1)
    const c = (hex: string) => ripen(rgb(hex), ripe)
    const fur = ripen(FUR, ripe)
    // A ruff takes the room under the chin, so that face sits a little higher.
    const dy = hat === 'ruff' ? -1.4 : 0
    const head = inBlock(8, 10.2 + dy, 6.2, 5, 2.4)
    p.fill(inEllipse(3.4, 5.8 + dy, 1.7, 1.6), ripen(FUR_DARK, ripe))
    p.fill(inEllipse(12.6, 5.8 + dy, 1.7, 1.6), ripen(FUR_DARK, ripe))
    p.fill(head, fur)
    p.fill((x, y) => head(x, y) && !head(x, y - 1.6), ripen(FUR_LIGHT, ripe))
    p.fill(inEllipse(8, 12.4 + dy, 3.6, 2.3), SNOUT)
    outline(p.im, LINE)
    const ey = Math.round(9 + dy)
    p.dot(5, ey, EYE)
    p.dot(10, ey, EYE)
    p.dot(7, ey + 2, EYE)
    p.dot(9, ey + 2, EYE)
    const fam = c(hatColor ?? '#d9d2c3')
    const light = mixRgb(fam, [255, 255, 255], 0.45)
    const dark = mixRgb(fam, [0, 0, 0], 0.35)
    const top = pen(16, 16, 1)
    if (hat === 'yuzu') {
      p.fill(inEllipse(8, 3, 3, 2.6), rgb('#f5d33d'))
      p.fill((x, y) => inEllipse(8, 3, 3, 2.6)(x, y) && y > 4, rgb('#d9a520'))
      p.dot(9, 0, rgb('#62b04a'))
    } else if (hat === 'towel') {
      p.fill(inBlock(8, 4.4, 5.6, 1.7, 4), fam)
      p.fill((x, y) => inBlock(8, 4.4, 5.6, 1.7, 4)(x, y) && y < 3.6, light)
    } else if (hat === 'blossom') {
      top.fill(inEllipse(4.4, 5, 2, 1), fam)
      top.fill(inEllipse(11.6, 4.8, 1.8, 1), fam)
      flower(top, 8, 4.2, 3.1, c(PETAL), c(HEART))
    } else if (hat === 'ruff') {
      const ruff = (x: number, y: number) => y > 12.4 && inEllipse(8, 13.6, 6.6, 2.6 + 0.5 * Math.cos(x * 2.6))(x, y)
      top.fill(ruff, mixRgb(fam, [255, 255, 255], 0.62))
      top.fill((x, y) => ruff(x, y) && Math.floor(x / 1.4) % 2 === 1, mixRgb(fam, [255, 255, 255], 0.2))
      top.fill(inCurve([12.4, 5.4], [13.4, 3], [13.8, 1.4], 1.1, 0.5), fam)
    } else if (hat === 'helmet') {
      const dome = (x: number, y: number) => inEllipse(8, 6, 5.4, 4.8)(x, y) && y < 6.2
      top.fill(inCurve([3.6, 4.8], [1.4, 4.2], [2, 1.4], 1.2, 0.5), c(HORN))
      top.fill(inCurve([12.4, 4.8], [14.6, 4.2], [14, 1.4], 1.2, 0.5), c(HORN))
      top.fill(dome, fam)
      top.fill((x, y) => dome(x, y) && y > 4.8, dark)
      top.fill((x, y) => dome(x, y) && y < 2.6, light)
    } else if (hat === 'wizard') {
      const cone = (x: number, y: number) => y >= 1 && y < 5.4 && Math.abs(x - 8) <= 0.3 + (y - 1) * 0.72
      top.fill(cone, fam)
      top.fill(inBlock(8, 5.4, 5.2, 0.8, 3), mixRgb(fam, [0, 0, 0], 0.12))
      top.dot(8, 3.4, c(GOLD))
    }
    if (hat !== 'yuzu' && hat !== 'towel' && hat !== 'none') {
      outline(top.im, LINE)
      stamp(p.im, top.im, 0, 0)
    }
    if (hasGlasses) {
      const frame = rgb('#2b2d38')
      for (const cx of [5.5, 10.5]) p.fill((x, y) => { const d = Math.hypot(x - cx, y - (9.5 + dy)); return d > 1.4 && d < 2.4 }, frame)
      p.fill((x, y) => x > 7 && x < 9 && y > 9 + dy && y < 10 + dy, frame)
    }
    return p.im
  })
