// Renders the pane in demo mode to a PNG: the same lines the pane draws, painted the
// way a terminal that draws pictures shows them.
//   node --import ./scripts/lib/load.mjs scripts/screenshot.mjs [onsen|orchard] [out.png] [--text] [--top=N] [--cols=N]
import { writeFileSync } from 'node:fs'

import { DEMO_SEATS, demoHistory, demoLive } from '../hooks/demo.ts'
import { linesText, paneLines, sceneColsFor, sceneRowsFor } from '../hooks/layout.ts'
import { advanceOrchard } from '../hooks/orchard.ts'
import { advance, emptyPool } from '../hooks/pool.ts'
import { encodePng } from './lib/png.mjs'
import { paint } from './lib/raster.mjs'

const args = process.argv.slice(2)
const theme = args.find(a => a === 'onsen' || a === 'orchard') ?? 'onsen'
const out = args.find(a => a.endsWith('.png')) ?? (theme === 'onsen' ? 'docs/screenshot.png' : `docs/screenshot-${theme}.png`)
const text = args.includes('--text')
const top = Number(args.find(a => a.startsWith('--top='))?.slice(6) ?? 0)
const cols = Number(args.find(a => a.startsWith('--cols='))?.slice(7) ?? 100)
const bodyRows = 64
const now = Date.UTC(2026, 10, 27, 12, 0, 0)

// Run the scene for a while, as the pane would, so everyone is in the water (or on the tree)
// and one finished run is on its way out.
const live = demoLive(now)
const sceneCols = sceneColsFor(cols)
const sceneRows = sceneRowsFor(sceneCols, bodyRows)
const step = theme === 'orchard' ? advanceOrchard : advance
let pool = emptyPool(7)
const ticks = 260
for (let t = 0; t < ticks; t++) {
  const done = t > ticks - (theme === 'orchard' ? 30 : 110) ? live.map(l => (l.id === 'd-explore' ? { ...l, isDone: true } : l)) : live
  pool = step(pool, done, sceneCols, sceneRows)
}
const lines = paneLines({
  pool, history: demoHistory(now), seats: DEMO_SEATS, theme, now, cols, bodyRows, pics: !text, isDemo: true,
})
if (text) {
  console.log(linesText(lines))
} else {
  const { width, height, px } = paint(top > 0 ? lines.slice(0, top) : lines, { cols })
  writeFileSync(out, encodePng(width, height, px))
  console.log(`${out}: ${width} x ${height}`)
}
