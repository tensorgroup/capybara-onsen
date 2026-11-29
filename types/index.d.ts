// The state contract of capybara-onsen: every value the plugin keeps in $.state.

/** Who an agent is in the pool. */
export type Kind = 'main' | 'agent' | 'review' | 'seat'

/** A model family, read from a model id. */
export type Family = 'haiku' | 'sonnet' | 'opus' | 'fable' | 'other'

/** The fruit an other-vendor seat floats as. */
export type Fruit = 'yuzu' | 'cherry' | 'grapes' | 'blueberries' | 'orange' | 'strawberry' | 'peach'

/** One agent as the latest poll saw it. */
export type Live = {
  id: string
  kind: Kind
  name: string
  /** A model id (`claude-sonnet-…`) or a label from the seats file. */
  model: string
  /** Context fill, 0 to 1; null when not known. */
  fill: number | null
  /** Context tokens, when the window is not known. */
  ctxTokens: number | null
  /** Epoch ms. */
  start: number
  isDone: boolean
  fruit?: Fruit
  /** A seat's own color, from the seats file. */
  color?: string
}

export type Phase = 'swim' | 'climb' | 'bench' | 'leave'

/**
 * A runner in the scene: a capybara or a floating fruit in the onsen, a hanging fruit in
 * the orchard. Positions are in cells, floats. In the orchard `swim` is hanging, `climb`
 * falling, `bench` lying in the basket.
 */
export type Swimmer = Live & {
  x: number
  y: number
  /** Where it paddles to next. */
  tx: number
  ty: number
  facing: 1 | -1
  phase: Phase
  /** The pool tick the phase began. */
  phaseAt: number
  /** The pool tick of its next blink. */
  blinkAt: number
  /** Its place on the bench, once it climbs out. */
  slot?: number
}

/** A wisp of steam. `age` and `life` in ticks; `x`, `y` in cells. */
export type Wisp = { x: number; y: number; age: number; life: number; drift: number }

export type Pool = {
  tick: number
  /** The random state, so a run of ticks can be replayed. */
  seed: number
  /** Cells the pool was laid out in at the last tick. */
  cols: number
  rows: number
  swimmers: Swimmer[]
  steam: Wisp[]
  /** The orchard: how far each branch tip sags now, in rows (eased toward its load). */
  sag?: number[]
}

/** One run of a subagent or a seat, kept after it ends. */
export type Run = {
  id: string
  kind: Exclude<Kind, 'main'>
  name: string
  model: string
  /** Epoch ms; `end` is null while it runs. */
  start: number
  end: number | null
  /** Highest context fill seen, 0 to 1. */
  peak: number
  tokens: number
  usd: number | null
  /** A few words of what it did. */
  label: string
  /** null: not known (or still running). */
  ok: boolean | null
  color: string
  fruit?: Fruit
  /** Where the run came from. */
  source: 'agent' | 'bash' | 'bw'
  /** A Bash seat run in the background, and its output file. */
  bg?: boolean
  outPath?: string
  /** The seats-file entry a Bash seat matched (its name). */
  seat?: string
  window?: number | null
  ctx?: number | null
}

/** One point of the charts, about every 10 seconds. */
export type Sample = {
  t: number
  /** Main context fill, 0 to 1. */
  ctx: number | null
  /** One color per agent at work since the last sample. */
  colors: string[]
  /** What fills the main context, as /context names it, with tokens; about once a minute. */
  parts?: Array<[string, number]>
}

export type Limit = { kind: string; pct: number }

export type Stats = {
  startedAt: number
  usd: number | null
  ctxTokens: number | null
  ctxWindow: number
  mainModel: string
  limits: Limit[]
  /** The last `bw live` read: when, and what it said. */
  bw: { at: number; note: string } | null
}

export type History = { runs: Run[]; samples: Sample[]; stats: Stats }

/** How the scene is drawn: capybaras in a hot spring, or fruit on a tree. */
export type Theme = 'onsen' | 'orchard'

/** One entry of the seats file. */
export type SeatConfig = {
  name: string
  /** A plain substring of the Bash command (its first 4 KB). */
  match: string
  model: string
  kind: 'seat' | 'review'
  fruit?: Fruit
  color?: string
  /** The seat CLI whose session files tell its context: `codex`, `claude`, `pi`, `kimi`. */
  runtime?: 'codex' | 'claude' | 'pi' | 'kimi'
  /** That CLI's home folder (where its session files are). */
  home?: string
  /** The seat model's context window in tokens, when the files do not say. */
  window?: number
}

/** What an agent visualizer writes when it opens its view (hooks/agent-visualizer.ts). */
export type Announce = { title: string; command: string; openedAt: number; isAuto: boolean }

/** The pane's last open: when, whether by itself, and whether it is still on its way. */
export type View = { isAuto: boolean; openedAt: number; isOpening: boolean; isYielded: boolean }

/** The session's start-up record (hooks/agent-visualizer.ts `Startup`). */
export type Startup = {
  phase: 'none' | 'claiming' | 'settling' | 'done'
  at: number
  off: string[]
  claimers: string[]
  open: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'capybara-onsen': {
      pool: Shaped<Pool>
      history: Shaped<History>
      demo: Shaped<boolean>
      seats: Shaped<SeatConfig[]>
      /** The theme chosen with `/onsen theme`; empty: the plugin option's. */
      theme: Shaped<Theme | ''>
      agentVisualizer: Shaped<Announce>
      view: Shaped<View>
      startup: Shaped<Startup>
      agentVisualizerClaim: Shaped<{ at: number }>
    }
  }
}
