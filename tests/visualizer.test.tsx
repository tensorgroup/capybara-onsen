// One agent visualizer opens at session start (hooks/agent-visualizer.ts).
import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Plugin, TestBody } from 'claude-code/testing'


type Row = { key: string; value: unknown }

const START = { cwd: '/Users/test/proj', surface: null, isInteractive: true } as const
const CLAIMED = { options: { agentVisualizerClaimed: true } } as const

const ALONE = (auto: boolean): Row[] => [{ key: 'capybara-onsen.agentVisualizerAutoOpen', value: auto }]
const WITH_OTHER = (auto: boolean, other: boolean): Row[] => [...ALONE(auto), { key: 'other-viz.agentVisualizerAutoOpen', value: other }]

/** The engine calls the start-up makes, with `rows` as the /config menu; what it did lands in `seen`. */
function watch(on: On, rows: Row[], afterSet?: (key: string, rows: Row[]) => void) {
  const seen = { opened: 0, closed: 0, sets: [] as Row[], toasts: [] as string[], isUp: false, isPlaced: true, t: 1_000_000 }
  // A quiet session (as fixtures.ts quietSession, which also answers ui.open): no agents, no bw.
  on('command.register', () => ({ value: { command: 'onsen' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [] }))
  on('session.model', () => ({ value: 'claude-opus-9-3' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  on('process.run', () => {
    throw new Error('spawn bw ENOENT')
  })
  on('ui.open', () => {
    seen.opened++
    seen.isUp = seen.isPlaced
    return (seen.isPlaced ? { value: { isPlaced: true } } : { value: { isPlaced: false, reason: 'narrow' } }) as never
  })
  on('ui.close', () => {
    seen.closed++
    seen.isUp = false
    return { value: undefined }
  })
  on('ui.panes', () => ({ value: seen.isUp ? [{ id: 'capybara-onsen', title: 'Capybara Onsen', isShown: true, isFocused: false, isPlaced: true }] : [] }) as never)
  // The clock moves only when the plugin sleeps, so a test reads the same time throughout.
  on('clock.now', () => ({ value: seen.t }))
  on('clock.every', () => ({ value: undefined }) as never)
  on('clock.after', () => ({ value: undefined }) as never)
  on('clock.sleep', (_, e) => {
    seen.t += (e as unknown as { ms: number }).ms
    return { value: undefined } as never
  })
  on('config.list', () => ({ value: rows.map(r => ({ ...r })) }) as never)
  on('config.set', (_, e) => {
    const { key, value } = e as unknown as Row
    seen.sets.push({ key, value })
    const row = rows.find(r => r.key === key)
    if (row !== undefined) row.value = value
    afterSet?.(key, rows)
    return { value } as never
  })
  on('ui.toast', (_, e) => {
    seen.toasts.push(String((e as unknown as { text: string }).text))
    return { value: undefined } as never
  })
  return seen
}

const settle = () => {
  const { setTimeout } = globalThis as unknown as { setTimeout: (fn: () => void, ms: number) => unknown }
  return new Promise<void>(resolve => setTimeout(resolve, 100))
}

const start = async ($: Parameters<TestBody>[0], e: typeof START | { isInteractive: false } = START) => {
  await $.session.start({ ...START, ...e })
  await settle()
}

// Stand-ins for another agent visualizer: /other opens its view and writes its announce.
// The test kit runs an inline plugin from its source, so each `openedAt` is a literal.
// OTHER opens later than the onsen (whose clock reads 1_000_000); OTHER_EARLIER before it.
const OTHER: Plugin = {
  name: 'other-viz',
  register(on) {
    on('command.run', { command: 'other' }, async $ => {
      await $.state.set(
        { plugin: 'other-viz', key: 'agentVisualizer' } as never,
        { shape: 'agent-visualizer-1', value: { title: 'Other Viz', command: 'other', openedAt: 2_000_000, isAuto: false } } as never,
      )
      return { text: 'other' }
    })
  },
}

const OTHER_SAME: Plugin = {
  name: 'other-viz',
  register(on) {
    on('command.run', { command: 'other' }, async $ => {
      await $.state.set(
        { plugin: 'other-viz', key: 'agentVisualizer' } as never,
        { shape: 'agent-visualizer-1', value: { title: 'Other Viz', command: 'other', openedAt: 1_000_000, isAuto: false } } as never,
      )
      return { text: 'other' }
    })
  },
}

const OTHER_EARLIER: Plugin = {
  name: 'other-viz',
  register(on) {
    on('command.run', { command: 'other' }, async $ => {
      await $.state.set(
        { plugin: 'other-viz', key: 'agentVisualizer' } as never,
        { shape: 'agent-visualizer-1', value: { title: 'Other Viz', command: 'other', openedAt: 500_000, isAuto: false } } as never,
      )
      return { text: 'other' }
    })
  },
}

// Reads Capybara Onsen's announce, as any plugin may: /peek answers it as JSON.
const PEEK: Plugin = {
  name: 'peek',
  register(on) {
    on('command.run', { command: 'peek' }, async $ => {
      const { value } = await $.state.get({ plugin: 'capybara-onsen', key: 'agentVisualizer' } as const)
      return { text: JSON.stringify(value ?? null) }
    })
  },
}

test('the first session after an install turns the other agent visualizers off', async ($, on) => {
  const seen = watch(on, WITH_OTHER(true, true))
  await start($)
  expect(seen.sets).toEqual([
    { key: 'other-viz.agentVisualizerAutoOpen', value: false },
    { key: 'capybara-onsen.agentVisualizerClaimed', value: true },
  ])
  expect(seen.opened).toBe(1)
  expect(seen.toasts.length).toBe(1)
  expect(seen.toasts[0]).toContain('other-viz')
  expect(seen.toasts[0]).toContain('/onsen auto off')
})

test('a claimed install leaves the others alone', CLAIMED, async ($, on) => {
  const seen = watch(on, WITH_OTHER(true, true))
  await start($)
  expect(seen.sets).toEqual([])
  expect(seen.toasts).toEqual([])
  expect(seen.opened).toBe(1)
})

test('auto-open off: the pane waits for /onsen', CLAIMED, async ($, on) => {
  const seen = watch(on, ALONE(false))
  await start($)
  expect(seen.opened).toBe(0)
  await $.command.run({ command: 'onsen', args: '' } as never)
  expect(seen.opened).toBe(1)
})

test('a claude -p run claims nothing and opens nothing', async ($, on) => {
  const seen = watch(on, WITH_OTHER(true, true))
  await start($, { isInteractive: false })
  expect(seen.sets).toEqual([])
  expect(seen.opened).toBe(0)
})

test('/onsen auto off and auto on', CLAIMED, async ($, on) => {
  const seen = watch(on, WITH_OTHER(false, true))
  await start($)
  const off = (await $.command.run({ command: 'onsen', args: 'auto off' } as never)) as { text: string }
  expect(off.text).toContain('no longer opens')
  const onText = (await $.command.run({ command: 'onsen', args: 'auto on' } as never)) as { text: string }
  expect(onText.text).toContain('other-viz')
  // The others first: the own-row write reloads the plugin, so it comes last.
  expect(seen.sets).toEqual([
    { key: 'capybara-onsen.agentVisualizerAutoOpen', value: false },
    { key: 'other-viz.agentVisualizerAutoOpen', value: false },
    { key: 'capybara-onsen.agentVisualizerAutoOpen', value: true },
  ])
  expect(seen.opened).toBe(0)
})

test('another agent visualizer opening closes the pane, with a toast', { ...CLAIMED, plugins: [OTHER] }, async ($, on) => {
  const seen = watch(on, ALONE(true))
  await start($)
  expect(seen.opened).toBe(1)
  await $.command.run({ command: 'other', args: '' } as never)
  expect(seen.closed).toBe(1)
  expect(seen.toasts[0]).toContain('Closed Capybara Onsen: Other Viz opened')
})

test('an announce older than the pane leaves it open', { ...CLAIMED, plugins: [OTHER_EARLIER] }, async ($, on) => {
  const seen = watch(on, ALONE(true))
  await start($)
  await $.command.run({ command: 'other', args: '' } as never)
  expect(seen.closed).toBe(0)
})

test('another agent visualizer opening while the pane is shut does nothing', { ...CLAIMED, plugins: [OTHER] }, async ($, on) => {
  const seen = watch(on, ALONE(false))
  await start($)
  await $.command.run({ command: 'other', args: '' } as never)
  expect(seen.closed).toBe(0)
  expect(seen.toasts).toEqual([])
})

test('every way of opening the pane writes the announce', { ...CLAIMED, plugins: [PEEK] }, async ($, on) => {
  watch(on, ALONE(false))
  const peek = async () => JSON.parse(((await $.command.run({ command: 'peek', args: '' } as never)) as { text: string }).text)
  await start($)
  expect(await peek()).toBe(null)
  await $.command.run({ command: 'onsen', args: 'theme orchard' } as never)
  expect(await peek()).toEqual({
    shape: 'agent-visualizer-1',
    value: { title: 'Capybara Onsen', command: 'onsen', openedAt: 1_000_000, isAuto: false },
  })
})

test('a reload (a /config row changed) keeps an open pane as it was, with no second open', CLAIMED, async ($, on) => {
  const seen = watch(on, ALONE(true))
  await start($)
  expect(seen.opened).toBe(1)
  await start($)
  expect(seen.opened).toBe(1)
})

// Two installs claim in the same session. The rival writes its claim note (/rival), and turns
// this one off right after this one's claim.
const RIVAL_FIRST: Plugin = {
  name: 'aa-viz',
  register(on) {
    on('command.run', { command: 'rival' }, async $ => {
      await $.state.set({ plugin: 'aa-viz', key: 'agentVisualizerClaim' } as never, { shape: 'agent-visualizer-claim-1', value: { at: 1 } } as never)
      return { text: 'rival' }
    })
  },
}
const RIVAL_LATER: Plugin = {
  name: 'other-viz',
  register(on) {
    on('command.run', { command: 'rival' }, async $ => {
      await $.state.set({ plugin: 'other-viz', key: 'agentVisualizerClaim' } as never, { shape: 'agent-visualizer-claim-1', value: { at: 1 } } as never)
      return { text: 'rival' }
    })
  },
}
const rivalTurnsMeOff = (key: string, rows: Row[]) => {
  if (key !== 'capybara-onsen.agentVisualizerClaimed') return
  for (const r of rows) r.value = false
}

test('two claims at once: the claimer that sorts first turns itself back on', { plugins: [RIVAL_LATER] }, async ($, on) => {
  const seen = watch(on, WITH_OTHER(true, true), rivalTurnsMeOff)
  await $.command.run({ command: 'rival', args: '' } as never)
  await start($)
  expect(seen.sets[seen.sets.length - 1]).toEqual({ key: 'capybara-onsen.agentVisualizerAutoOpen', value: true })
  expect(seen.opened).toBe(1)
})

test('two claims at once: a claimer that sorts later stays shut', { plugins: [RIVAL_FIRST] }, async ($, on) => {
  const seen = watch(on, [...ALONE(true), { key: 'aa-viz.agentVisualizerAutoOpen', value: true }], rivalTurnsMeOff)
  await $.command.run({ command: 'rival', args: '' } as never)
  await start($)
  expect(seen.opened).toBe(0)
  expect(seen.toasts).toEqual([])
})

test('a plugin that is off and did not claim is no candidate in the settle', async ($, on) => {
  const seen = watch(on, [...ALONE(true), { key: 'aa-viz.agentVisualizerAutoOpen', value: false }], rivalTurnsMeOff)
  await start($)
  expect(seen.opened).toBe(1)
})

test('a reload after the start-up leaves a shut pane shut, even with auto-open on', CLAIMED, async ($, on) => {
  const seen = watch(on, ALONE(true))
  await start($)
  expect(seen.opened).toBe(1)
  seen.isUp = false
  await start($)
  expect(seen.opened).toBe(1)
})

test('at the same moment the name that sorts first stays open', { ...CLAIMED, plugins: [OTHER_SAME] }, async ($, on) => {
  // capybara-onsen sorts before other-viz, so the onsen stays open on a tie.
  const seen = watch(on, ALONE(true))
  await start($)
  await $.command.run({ command: 'other', args: '' } as never)
  expect(seen.closed).toBe(0)
})

test('a person closing the pane is no open view: a later announce shows no toast', { ...CLAIMED, plugins: [OTHER] }, async ($, on) => {
  const seen = watch(on, ALONE(true))
  await start($)
  seen.isUp = false
  await $.command.run({ command: 'other', args: '' } as never)
  expect(seen.toasts).toEqual([])
})

test('an open the engine does not place announces nothing', { ...CLAIMED, plugins: [PEEK] }, async ($, on) => {
  const seen = watch(on, ALONE(false))
  seen.isPlaced = false
  const peek = async () => JSON.parse(((await $.command.run({ command: 'peek', args: '' } as never)) as { text: string }).text)
  await start($)
  await $.command.run({ command: 'onsen', args: '' } as never)
  expect(await peek()).toBe(null)
})
