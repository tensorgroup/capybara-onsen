import { expect, mock, test } from 'claude-code/testing'

import { PANE, quietSession } from './fixtures'

const start = { cwd: '/work/project', surface: 'terminal', isInteractive: true } as const

test('the pane draws with no data', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/home/someone' })
  quietSession(on)
  await $.session.start(start)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /SESSION/ })) !== undefined).toBe(true)
    expect((await ui.find({ type: 'Text', text: /No run has finished yet/ })) !== undefined).toBe(true)
    await ui.unmount()
  }
})

test('/onsen demo draws made-up agents, seats and history', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/home/someone' })
  quietSession(on)
  await $.session.start(start)
  const ran = await $.command.run({ command: 'onsen', args: 'demo' } as never)
  expect(String((ran as { text?: string }).text)).toMatch(/Demo mode is on/)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /DEMO/ })) !== undefined).toBe(true)
    expect((await ui.find({ type: 'Text', text: /Find the slow query/ })) !== undefined).toBe(true)
    expect((await ui.find({ type: 'Text', text: /OTHER SEATS/ })) !== undefined).toBe(true)
    await ui.unmount()
  }
})

test('a stored demo flag from an earlier version is read as off', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  quietSession(on)
  on('state.get', (_, e, next) => (e.key === 'demo' ? { value: { value: true, version: 1 } } : next(e)))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /DEMO/ })) === undefined).toBe(true)
  await ui.unmount()
})

test('the orchard theme draws the same header, key and lists', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/home/someone' })
  quietSession(on)
  await $.session.start(start)
  await $.command.run({ command: 'onsen', args: 'theme orchard' } as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /IN THIS SESSION/ })) !== undefined).toBe(true)
  expect((await ui.find({ type: 'Text', text: /LIVE/ })) !== undefined).toBe(true)
  await ui.unmount()
})

test('the pane still draws when bw is not installed', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/home/someone' })
  quietSession(on)
  await $.session.start(start)
  await clock.advance(7_000)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /SESSION/ })) !== undefined).toBe(true)
  expect((await ui.find({ type: 'Text', text: /bw / })) === undefined).toBe(true)
  await ui.unmount()
})

const WIDTHS = [44, 60, 100] as const

for (const theme of ['onsen', 'orchard'] as const) {
  test(`with pictures on, the ${theme} draws sprites as Images at every width`, { options: { pictures: 'on', theme } }, async ($, on) => {
    const clock = mock.clock(on, { now: 1_000_000 })
    mock.env(on, { HOME: '/home/someone' })
    quietSession(on)
    await $.session.start(start)
    await $.command.run({ command: 'onsen', args: 'demo' } as never)
    await clock.advance(2_000)
    for (const bodyColumns of WIDTHS) {
      const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns }, surface: 'terminal' })
      expect((await ui.find({ type: 'Image' })) !== undefined).toBe(true)
      expect((await ui.find({ type: 'Text', text: /HISTORY/ })) !== undefined).toBe(true)
      await ui.unmount()
    }
  })
}

test('with pictures off, a narrow pane draws the key under the scene', { options: { pictures: 'off' } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/home/someone' })
  quietSession(on)
  await $.session.start(start)
  await $.command.run({ command: 'onsen', args: 'demo' } as never)
  await clock.advance(2_000)
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 44 }, surface: 'terminal' })
  expect((await ui.find({ type: 'Image' })) === undefined).toBe(true)
  expect((await ui.find({ type: 'Text', text: /^REVIEW +◎/ })) !== undefined).toBe(true)
  await ui.unmount()
})
